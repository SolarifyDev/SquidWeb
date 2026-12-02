import type { ComponentType } from 'react'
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
  cancelPath: string
  onSaved: (change: ProjectTriggerChange) => void
  variant?: ProjectTriggerVariant
}

export interface ProjectTriggerSummaryProps {
  configuration: Record<string, unknown>
  trigger?: ProjectTriggerSummary
  scope?: ProjectTriggerScope
}

interface ProjectTriggerRegistration extends ProjectTriggerType {
  id: string
  label: string
  description: string
  Editor: ComponentType<ProjectTriggerEditorProps>
  Summary?: ComponentType<ProjectTriggerSummaryProps>
  ActionSummary?: ComponentType<{ trigger: ProjectTriggerSummary }>
  /** Optional creation entries that share one server capability pair. */
  variants?: ProjectTriggerVariant[]
}

export const projectTriggerTypes: ProjectTriggerRegistration[] = [
  {
    ...deploymentTargetAutoDeploy,
    id: 'deployment-target-auto-deploy',
    label: deploymentTargetAutoDeployLabel,
    description: 'Deploy the latest successful full deployment in each matching environment when a target becomes available.',
    Editor: DeploymentTargetTriggerEditor,
    Summary: DeploymentTargetTriggerSummary,
    ActionSummary: DeploymentTargetTriggerActionSummary,
  },
  {
    ...externalFeedCreateRelease,
    id: 'external-feed',
    label: externalFeedTriggerLabel,
    description: 'Create a release when a monitored container image or Helm chart has a newer matching version.',
    Editor: ExternalFeedTriggerEditor,
    Summary: ExternalFeedTriggerSummary,
    ActionSummary: ExternalFeedTriggerActionSummary,
    variants: externalFeedVariants,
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
