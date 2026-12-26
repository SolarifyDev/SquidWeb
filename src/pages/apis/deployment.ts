import axios from 'axios'
import { ApiError, apiV2, axiosInstance, type RequestConfig } from 'utils/request'
import type { ServerTaskDetailsDto } from './serverTask'

export interface CreateDeploymentCommand {
  releaseId: number
  environmentId: number
  name: string
  comments?: string
  forcePackageDownload?: boolean
  forcePackageRedeployment?: boolean
  useGuidedFailure?: boolean
  queueTime?: string
  queueTimeExpiry?: string
  formValues?: Record<string, string>
  specificMachineIds?: string[]
  excludedMachineIds?: string[]
  skipActionIds?: number[]
}

export interface DeploymentRequestPayload {
  releaseId: number
  environmentId: number
  name?: string
  comments?: string
  forcePackageDownload?: boolean
  forcePackageRedeployment?: boolean
  useGuidedFailure?: boolean
  queueTime?: string
  queueTimeExpiry?: string
  formValues?: Record<string, string>
  specificMachineIds?: number[]
  excludedMachineIds?: number[]
  skipActionIds?: number[]
}

export interface PreviewDeploymentRequest {
  deploymentRequestPayload: DeploymentRequestPayload
}

export interface DeploymentPreviewTargetResult {
  machineId: number
  machineName: string
  roles: string[]
  /** Machine health at preview time (e.g. Healthy / Unavailable / Unhealthy). */
  healthStatus?: string
}

export interface DeploymentPreviewStepResult {
  stepId: number
  stepOrder: number
  stepName: string
  isDisabled: boolean
  isApplicable: boolean
  reason?: string
  runnableActionIds: number[]
  requiredRoles: string[]
  matchedTargets: DeploymentPreviewTargetResult[]
}

export interface DeploymentPreviewResult {
  canDeploy: boolean
  blockingReasons: string[]
  availableMachineCount: number
  lifecycleId?: number | null
  allowedEnvironmentIds: number[]
  candidateTargets: DeploymentPreviewTargetResult[]
  /** Targets matched by environment but excluded by the transient-target health policy (unavailable/unhealthy). */
  excludedTargets?: DeploymentPreviewTargetResult[]
  steps: DeploymentPreviewStepResult[]
  message: string
}

export interface CreateDeploymentResponseData {
  deployment: {
    id: number
    releaseId: number
    environmentId: number
    name: string
    created: string
  }
  taskId: number
}

export interface DeploymentDto {
  id: number
  name: string
  taskId: number | null
  spaceId: number
  channelId: number
  projectId: number
  releaseId: number
  machineId: number
  environmentId: number
  json: string
  deployedBy: number
  deployedToMachineIds: string | null
  processSnapshotId: number | null
  variableSnapshotId: number | null
  created: string
}

export interface GetDeploymentResponseData {
  deployment: DeploymentDto
  taskDetails: ServerTaskDetailsDto | null
}

export interface GetDeploymentRequest {
  verbose?: boolean
  tail?: number
}

export function createDeployment(command: CreateDeploymentCommand, config?: RequestConfig<CreateDeploymentCommand>) {
  return apiV2.post<CreateDeploymentResponseData, CreateDeploymentCommand>('/v2/deployments', command, config)
}

export function getDeployment(id: number, params?: GetDeploymentRequest, config?: RequestConfig) {
  return apiV2.get<GetDeploymentResponseData>(`/v2/deployments/${id}`, { ...config, params })
}

/** The payload as the canonical preview's query string: arrays as repeated keys, form values as `formValues[name]=value`. */
export function previewQueryString(payload: object) {
  const query = new URLSearchParams()

  for (const [key, value] of Object.entries(payload)) {
    if (value == null) continue
    if (Array.isArray(value)) value.forEach((item) => query.append(key, String(item)))
    else if (typeof value === 'object') Object.entries(value as Record<string, string>).forEach(([name, formValue]) => query.append(`${key}[${name}]`, String(formValue ?? '')))
    else query.append(key, String(value))
  }

  return query.toString()
}

/** A refused preview (400/403/404) still carries the `{ code, msg }` envelope: the same ApiError the legacy route's HTTP 200 + code gave. */
function previewErrorOf(error: unknown) {
  if (!axios.isAxiosError(error) || !error.response) return error

  const body = error.response.data as any

  if (!body || typeof body !== 'object' || !('code' in body)) return error

  return new ApiError(body.msg || 'Request failed', Number(body.code) || error.response.status, error.response.status, body)
}

/** The canonical preview is a GET (the payload in the query); a successful answer is the bare preview result, not an envelope. */
export function previewDeployment(request: PreviewDeploymentRequest, config?: RequestConfig) {
  return axiosInstance
    .get('/v2/deployments/preview', { ...config, params: request.deploymentRequestPayload, paramsSerializer: previewQueryString })
    .catch((error) => { throw previewErrorOf(error) })
    .then((res) => {
      const body = res.data as any

      // Standard wrapped contract: { code, msg, data }
      if (body && typeof body === 'object' && 'code' in body && 'msg' in body && 'data' in body) {
        if (body.code !== 200) {
          throw new ApiError(body.msg || 'Request failed', Number(body.code) || 400, res.status, body)
        }
        return body.data as DeploymentPreviewResult
      }

      // GlobalExceptionFilter fallback shape: { code, msg }
      if (body && typeof body === 'object' && 'code' in body && 'msg' in body && !('data' in body)) {
        throw new ApiError(body.msg || 'Request failed', Number(body.code) || 400, res.status, body)
      }

      // Raw model shape: { canDeploy, blockingReasons, ... }
      if (body && typeof body === 'object' && 'canDeploy' in body) {
        return body as DeploymentPreviewResult
      }

      throw new Error('Unexpected deployment preview response format.')
    })
}
