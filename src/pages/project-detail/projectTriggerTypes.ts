import type { ComponentType } from 'react'
import { BranchesOutlined, ClockCircleOutlined, CloudServerOutlined } from '@ant-design/icons'
import GitRepositoryTriggerEditor, { gitRepositoryCreateRelease, GitRepositoryTriggerSummary } from './GitRepositoryTriggerEditor'
import ScheduledTriggerEditor, { ScheduledTriggerActionSummary, ScheduledTriggerSummary } from './ScheduledTriggerEditor'
import { scheduledActions } from './scheduledTrigger'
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
  availableTypes?: ProjectTriggerType[]
  projectLifecycleId?: number
  cancelPath: string
  onNotFound: () => void
  onSaved: (change: ProjectTriggerChange) => void
}

interface ProjectTriggerRegistration {
  triggerType: string
  actionTypes: readonly string[]
  id: string
  label: string
  description: string
  example: { when: string; then: string }
  Icon: typeof ClockCircleOutlined
  Editor: ComponentType<ProjectTriggerEditorProps>
  Summary?: ComponentType<{ configuration: Record<string, unknown> }>
  ActionSummary?: ComponentType<{ trigger: ProjectTriggerSummary }>
}

export const projectTriggerTypes: ProjectTriggerRegistration[] = [
  {
    ...gitRepositoryCreateRelease,
    triggerType: gitRepositoryCreateRelease.triggerType,
    actionTypes: [gitRepositoryCreateRelease.actionType],
    id: 'git-repository',
    label: 'Git Repository',
    description: 'Create a release when new commits in a Git repository match the configured path filters.',
    example: { when: 'A commit lands on main under src/.', then: 'Create a release from the configured channel.' },
    Icon: BranchesOutlined,
    Editor: GitRepositoryTriggerEditor,
    Summary: GitRepositoryTriggerSummary,
    ActionSummary: () => 'Create a release when new commits match the configured path filters.',
  },
  {
    triggerType: deploymentTargetAutoDeploy.triggerType,
    actionTypes: [deploymentTargetAutoDeploy.actionType],
    id: 'deployment-target-auto-deploy',
    label: deploymentTargetAutoDeployLabel,
    description: 'Deploy the latest successful full deployment in each matching environment when a target becomes available.',
    example: { when: 'A web server becomes healthy in TEST.', then: 'Deploy to that server.' },
    Icon: CloudServerOutlined,
    Editor: DeploymentTargetTriggerEditor,
    Summary: DeploymentTargetTriggerSummary,
    ActionSummary: DeploymentTargetTriggerActionSummary,
  },
  {
    id: 'scheduled',
    triggerType: 'Scheduled',
    actionTypes: scheduledActions.map((action) => action.actionType),
    label: 'Scheduled trigger',
    description: 'Deploy a release to an environment on a schedule.',
    example: { when: 'Every weekday at 09:00.', then: 'Deploy the latest release to TEST.' },
    Icon: ClockCircleOutlined,
    Editor: ScheduledTriggerEditor,
    Summary: ScheduledTriggerSummary,
    ActionSummary: ScheduledTriggerActionSummary,
  },
]

export function findProjectTriggerType(type: ProjectTriggerType) {
  return projectTriggerTypes.find(
    (item) => item.triggerType === type.triggerType && item.actionTypes.includes(type.actionType),
  )
}

export function projectTriggerTypeLabel(type: ProjectTriggerType) {
  return findProjectTriggerType(type)?.label ?? `${type.triggerType} / ${type.actionType}`
}
