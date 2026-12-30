import { apiV2, getPage, type PagedResult, type RequestConfig } from 'utils/request'

export interface PlanRiskReason {
  code: string
  environmentId?: number | null
  environmentName?: string | null
}

export interface PlanFieldChange {
  path: string
  current?: unknown
  requested?: unknown
  isSecret: boolean
}

export interface PlanTargetPlacement {
  projectId?: number | null
  projectGroupId?: number | null
  environmentId?: number | null
}

export interface PlanTargetSummary {
  /** The server's `ResourceKind` enum: sent as a number by REST endpoints (e.g. 3=Environment, 4=Release) or a string in SSE events. */
  kind: number | string
  id?: number | string | null
  name?: string | null
  path?: string | null
  found?: boolean
  spaceId?: number | null
  placements?: PlanTargetPlacement[] | null
}

export interface PlanOperationSummary {
  ref: string
  operationId: string
  summary: string
  /** The server sends `ChangeRisk` as a number (1 Low, 2 Medium, 3 High). */
  risk?: number | string | null
  riskReasons?: PlanRiskReason[] | null
  details?: string[] | null
  targets?: PlanTargetSummary[] | null
  diff?: { available: boolean; unavailableReason?: string | null; changes?: PlanFieldChange[] | null } | null
}

/** What a person confirms: built by the server, never by the client. */
export interface PlanConfirmation {
  planId: string
  risk: number | string
  expiresAt: string
  operations: PlanOperationSummary[]
}

/** Where a plan waiting for approval came from. `label` is an API key's name or "Squid assistant"; null for a person. */
export interface PlanRequester {
  /** The server's `CallerOrigin`, sent as a number: 0 a person, 1 an AI agent key, 2 MCP, 3 the Squid assistant. */
  origin: number | string
  label?: string | null
}

export interface PlanApproval {
  planId: string
  spaceId: number
  status: number | string
  expiresAt: string
  createdDate: string
  confirmation: PlanConfirmation
  requester?: PlanRequester | null
  /** The assistant run that asked for it, when one did. */
  runId?: string | null
  /** The conversation of that run, when the approval came from an assistant run. */
  conversationId?: string | null
}

export function listPendingPlanApprovals(spaceId: number, take = 50, config?: RequestConfig): Promise<PagedResult<PlanApproval>> {
  return getPage<PlanApproval>('/v2/plans/approvals/pending', { skip: 0, take }, { spaceId }, { noCache: true, ...config })
}

export function approvePlan(planId: string) {
  return apiV2.post<PlanApproval, { planId: string }>(`/v2/plans/${encodeURIComponent(planId)}/approve`, { planId })
}

export function rejectPlan(planId: string) {
  return apiV2.post<PlanApproval, { planId: string }>(`/v2/plans/${encodeURIComponent(planId)}/reject`, { planId })
}
