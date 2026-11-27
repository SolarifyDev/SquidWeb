import type { ComponentType } from 'react'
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
  ActionSummary?: ComponentType<{ trigger: ProjectTriggerSummary }>
}

export const projectTriggerTypes: ProjectTriggerRegistration[] = []

export function findProjectTriggerType(type: ProjectTriggerType) {
  return projectTriggerTypes.find(
    (item) => item.triggerType === type.triggerType && item.actionType === type.actionType,
  )
}

export function projectTriggerTypeLabel(type: ProjectTriggerType) {
  return findProjectTriggerType(type)?.label ?? `${type.triggerType} / ${type.actionType}`
}
