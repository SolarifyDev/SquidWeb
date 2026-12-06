import { apiV2 } from 'utils/request'

export type UnavailableDeploymentTargetBehavior = 'SkipAndContinue' | 'FailDeployment'
export type UnhealthyDeploymentTargetBehavior = 'Exclude' | 'DoNotExclude'

export interface TransientDeploymentTargetsDto {
  unavailableDeploymentTargets: UnavailableDeploymentTargetBehavior
  unhealthyDeploymentTargets: UnhealthyDeploymentTargetBehavior
}

export interface DeploymentSettingsDto {
  transientDeploymentTargets: TransientDeploymentTargetsDto
}

export function getDeploymentSettings(projectId: number) {
  return apiV2.get<DeploymentSettingsDto>(`/v2/projects/${projectId}/deployment-settings`)
}

export function saveDeploymentSettings(projectId: number, deploymentSettings: DeploymentSettingsDto) {
  return apiV2.put<DeploymentSettingsDto>(`/v2/projects/${projectId}/deployment-settings`, { projectId, deploymentSettings })
}
