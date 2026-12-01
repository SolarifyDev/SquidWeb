import React, { useState, useEffect, forwardRef, useImperativeHandle } from 'react'
import { message } from 'antd'
import { MoreOutlined } from '@ant-design/icons'
import type { DeploymentStepDto } from 'pages/apis/deploymentProcess'
import { createDeploymentStep, updateDeploymentStep } from 'pages/apis/deploymentProcess'
import { useRunbookProcessContext } from '../shared/RunbookProcessContext'
import { useContainersEditorState, serializeToStep } from './useContainersEditorState'
import { StepNameSection } from './sections/StepNameSection'
import { TargetTagsSection } from './sections/TargetTagsSection'
import { DeploymentSection } from './sections/DeploymentSection'
import { ServiceSection } from './sections/ServiceSection'
import { IngressSection } from './sections/IngressSection'
import { ConfigMapSection } from './sections/ConfigMapSection'
import { SecretSection } from './sections/SecretSection'
import { ConditionsSection } from './sections/ConditionsSection'
import { StepFormBody } from '../shared/StepFormBody'
import { StepIcon } from '../shared/StepIcon'


export interface KubernetesContainersEditorHandle {
  save: () => Promise<void>
}

interface KubernetesContainersEditorProps {
  step: DeploymentStepDto | null
  processId: number
  projectId?: number | null
  spaceId: string
  stepIndex: number | null
  onSave: (savedStep: DeploymentStepDto) => void
  onStepNameChange?: (name: string) => void
}

export const KubernetesContainersEditor = forwardRef<KubernetesContainersEditorHandle, KubernetesContainersEditorProps>(
  function KubernetesContainersEditor({ step, processId, projectId, spaceId, stepIndex, onSave, onStepNameChange }, ref) {
    const runbookContext = useRunbookProcessContext()
    const { state, updateField } = useContainersEditorState(step)
    const [saving, setSaving] = useState(false)

    useEffect(() => {
      onStepNameChange?.(state.stepName)
    }, [state.stepName])

    const handleSave = async () => {
      if (!state.stepName.trim()) {
        message.warning('Step name is required')
        return
      }

      setSaving(true)
      try {
        const stepDto = serializeToStep(state, processId, step ?? undefined)

        let saved: DeploymentStepDto
        if (step) {
          saved = await updateDeploymentStep({ id: step.id, projectId, runbookId: runbookContext?.runbookId, step: stepDto })
        } else {
          saved = await createDeploymentStep({ processId, projectId, runbookId: runbookContext?.runbookId, step: stepDto })
        }

        message.success(step ? 'Step updated' : 'Step created')
        onSave(saved)
      } catch {
        message.error('Failed to save step')
      } finally {
        setSaving(false)
      }
    }

    useImperativeHandle(ref, () => ({ save: handleSave }), [state, processId, projectId, runbookContext?.runbookId, step])

    const displayName = state.stepName || 'Configure and apply Kubernetes resources'

    return (
      <div className="flex flex-col h-full">
        {/* Octopus-style step header */}
        <div className="flex-shrink-0 flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-3 min-w-0">
            <StepIcon actionType={'Squid.KubernetesDeployContainers'} size={44} shape="circle" />
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase leading-tight tracking-[0.06em] text-slate-500">Configure and apply Kubernetes resources</div>
              <div className="flex items-center gap-1.5">
                {stepIndex != null && (
                  <span className="text-lg font-semibold text-slate-400 tabular-nums">{stepIndex + 1}.</span>
                )}
                <span className="text-lg font-semibold text-slate-900 truncate">{displayName}</span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <button className="sq-btn sq-btn-secondary">
              Configure features
            </button>
            <button
              className="sq-btn sq-btn-icon"
              aria-label="More Step Actions"
            >
              <MoreOutlined style={{ fontSize: 18 }} />
            </button>
          </div>
        </div>

        {/* Scrollable body */}
        <StepFormBody>
          <StepNameSection state={state} updateField={updateField} />
          <TargetTagsSection state={state} updateField={updateField} />
          <DeploymentSection state={state} updateField={updateField} />
          <ServiceSection state={state} updateField={updateField} />
          <IngressSection state={state} updateField={updateField} />
          <ConfigMapSection state={state} updateField={updateField} />
          <SecretSection state={state} updateField={updateField} />
          <ConditionsSection state={state} updateField={updateField} projectId={projectId} />
        </StepFormBody>
      </div>
    )
  }
)
