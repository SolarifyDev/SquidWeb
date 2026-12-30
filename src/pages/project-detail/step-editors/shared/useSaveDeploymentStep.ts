import { useCallback } from 'react'
import { message } from 'antd'
import {
  createDeploymentStep,
  updateDeploymentStep,
  type DeploymentStepDto,
} from 'pages/apis/deploymentProcess'
import { getRunbookApiErrorDetails } from 'pages/apis/runbook'
import { useRunbookProcessContext } from './RunbookProcessContext'

export interface UseSaveDeploymentStepOptions {
  processId: number
  projectId?: number | null
  step?: DeploymentStepDto | null
  onSave: (savedStep: DeploymentStepDto) => void
  onPermissionDenied?: (errorMessage: string) => void
}

/**
 * Shared persistence hook for process step editors.
 * Automatically attaches `runbookId` from `RunbookProcessContext` when editing a Runbook process.
 */
export function useSaveDeploymentStep({
  processId,
  projectId,
  step,
  onSave,
  onPermissionDenied,
}: UseSaveDeploymentStepOptions) {
  const runbookContext = useRunbookProcessContext()
  const runbookId = runbookContext?.runbookId
  const runbookSpaceId = runbookContext?.spaceId

  return useCallback(async (nextStep: DeploymentStepDto): Promise<boolean> => {
    try {
      const spaceScope = runbookSpaceId != null ? { spaceId: runbookSpaceId } : {}
      const saved = step
        ? await updateDeploymentStep({ id: step.id, projectId, runbookId, ...spaceScope, step: nextStep })
        : await createDeploymentStep({ processId, projectId, runbookId, ...spaceScope, step: nextStep })
      message.success(step ? 'Step updated' : 'Step created')
      onSave(saved)
      return true
    } catch (caught) {
      if (onPermissionDenied) {
        const details = getRunbookApiErrorDetails(caught)
        if (details.status === 403) {
          onPermissionDenied(details.message)
          return false
        }
      }
      message.error('Failed to save step')
      return false
    }
  }, [onPermissionDenied, onSave, processId, projectId, runbookId, runbookSpaceId, step])
}
