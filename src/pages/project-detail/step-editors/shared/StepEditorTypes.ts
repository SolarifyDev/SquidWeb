import type { DeploymentStepDto } from 'pages/apis/deploymentProcess'

export interface StepEditorHandle {
  save: () => Promise<boolean | void>
}

export interface StepEditorProps {
  step: DeploymentStepDto | null
  processId: number
  projectId?: number | null
  spaceId: string
  stepIndex: number | null
  onSave: (savedStep: DeploymentStepDto) => void
  onStepNameChange?: (name: string) => void
  onPermissionDenied?: (message: string) => void
  /** Used by the script editor to display a Runbook step to a viewer. */
  readOnly?: boolean
}
