import type { ComponentType } from 'react'
import { ClockCircleOutlined, CloudServerOutlined, ContainerOutlined } from '@ant-design/icons'
import ScheduledTriggerEditor, { ScheduledTriggerActionSummary, ScheduledTriggerSummary } from './ScheduledTriggerEditor'
import { scheduledActions } from './scheduledTrigger'
import DeploymentTargetTriggerEditor, {
  deploymentTargetAutoDeploy,
  deploymentTargetAutoDeployLabel,
  DeploymentTargetTriggerActionSummary,
  DeploymentTargetTriggerSummary,
} from './DeploymentTargetTriggerEditor'
import ExternalFeedTriggerEditor, {
  externalFeedVariants,
  ExternalFeedTriggerActionSummary,
  ExternalFeedTriggerSummary,
} from './ExternalFeedTriggerEditor'
import { externalFeedCreateRelease, externalFeedTriggerLabel } from './externalFeedTriggerModel'
import type {
  ProjectTriggerChange,
  ProjectTriggerDetail,
  ProjectTriggerScope,
  ProjectTriggerSummary,
  ProjectTriggerType,
} from 'pages/apis/projectTrigger'

export interface ProjectTriggerVariant {
  id: string
  label: string
  description: string
  /** Guides the editor's presentation; both variants submit the same ExternalFeed/CreateRelease capability. */
  feedKind?: 'container' | 'helm'
}

export interface ProjectTriggerEditorProps {
  scope: ProjectTriggerScope
  trigger?: ProjectTriggerDetail
  availableTypes?: ProjectTriggerType[]
  projectLifecycleId?: number
  cancelPath: string
  onNotFound: () => void
  onSaved: (change: ProjectTriggerChange) => void
  variant?: ProjectTriggerVariant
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
  /** Optional creation entries that share one server capability pair. */
  variants?: ProjectTriggerVariant[]
}

export const projectTriggerTypes: ProjectTriggerRegistration[] = [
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
    Summary: ExternalFeedTriggerSummary,
    ActionSummary: ExternalFeedTriggerActionSummary,
    variants: externalFeedVariants,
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
