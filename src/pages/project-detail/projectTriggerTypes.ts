import type { ComponentType } from 'react'
import GitRepositoryTriggerEditor, { gitRepositoryCreateRelease, GitRepositoryTriggerSummary } from './GitRepositoryTriggerEditor'
import DeploymentTargetTriggerEditor, {
  deploymentTargetAutoDeploy,
  deploymentTargetAutoDeployLabel,
  DeploymentTargetTriggerActionSummary,
  DeploymentTargetTriggerSummary,
} from './DeploymentTargetTriggerEditor'
import type {
  ProjectTriggerChange,
  ProjectTriggerDetail,
  ProjectTriggerScope,
  ProjectTriggerSummary,
  ProjectTriggerType,
} from 'pages/apis/projectTrigger'

export interface ProjectTriggerEditorProps {
  scope: ProjectTriggerScope
  trigger?: ProjectTriggerDetail
  cancelPath: string
  onSaved: (change: ProjectTriggerChange) => void
}

interface ProjectTriggerRegistration extends ProjectTriggerType {
  id: string
  label: string
  description: string
  Editor: ComponentType<ProjectTriggerEditorProps>
  Summary?: ComponentType<{ configuration: Record<string, unknown> }>
  ActionSummary?: ComponentType<{ trigger: ProjectTriggerSummary }>
}

export const projectTriggerTypes: ProjectTriggerRegistration[] = [
  {
    ...gitRepositoryCreateRelease,
    id: 'git-repository',
    label: 'Git Repository',
    description: 'Create a release when new commits in a Git repository match the configured path filters.',
    Editor: GitRepositoryTriggerEditor,
    Summary: GitRepositoryTriggerSummary,
  },
  {
    ...deploymentTargetAutoDeploy,
    id: 'deployment-target-auto-deploy',
    label: deploymentTargetAutoDeployLabel,
    description: 'Deploy the latest successful full deployment in each matching environment when a target becomes available.',
    Editor: DeploymentTargetTriggerEditor,
    Summary: DeploymentTargetTriggerSummary,
    ActionSummary: DeploymentTargetTriggerActionSummary,
  },
]

export function findProjectTriggerType(type: ProjectTriggerType) {
  return projectTriggerTypes.find(
    (item) => item.triggerType === type.triggerType && item.actionType === type.actionType,
  )
}

export function projectTriggerTypeLabel(type: ProjectTriggerType) {
  return findProjectTriggerType(type)?.label ?? `${type.triggerType} / ${type.actionType}`
}
