import type { ComponentType } from 'react'
import { BranchesOutlined, ClockCircleOutlined, CloudServerOutlined, ContainerOutlined } from '@ant-design/icons'
import GitRepositoryTriggerEditor, { gitRepositoryCreateRelease, GitRepositoryTriggerSummary } from './GitRepositoryTriggerEditor'
import ScheduledTriggerEditor, { ScheduledTriggerActionSummary, ScheduledTriggerSummary } from './ScheduledTriggerEditor'
import { scheduledActions } from './scheduledTrigger'
import DeploymentTargetTriggerEditor, {
  deploymentTargetAutoDeploy,
  deploymentTargetAutoDeployLabel,
  DeploymentTargetTriggerActionSummary,
  DeploymentTargetTriggerSummary,
} from './DeploymentTargetTriggerEditor'
import ExternalFeedTriggerEditor, { ExternalFeedTriggerActionSummary } from './ExternalFeedTriggerEditor'
import { externalFeedCreateRelease, externalFeedTriggerLabel } from './externalFeedTriggerModel'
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

export interface ProjectTriggerSummaryProps {
  configuration: Record<string, unknown>
  trigger?: ProjectTriggerSummary
  scope?: ProjectTriggerScope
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
  Summary?: ComponentType<ProjectTriggerSummaryProps>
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
    triggerType: externalFeedCreateRelease.triggerType,
    actionTypes: [externalFeedCreateRelease.actionType],
    id: 'external-feed',
    label: externalFeedTriggerLabel,
    description: 'Create a release when a monitored container image or Helm chart has a newer matching version.',
    example: { when: 'A monitored container image or Helm chart is pushed with a newer version.', then: 'Create a release that uses the new package version.' },
    Icon: ContainerOutlined,
    Editor: ExternalFeedTriggerEditor,
    ActionSummary: ExternalFeedTriggerActionSummary,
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
