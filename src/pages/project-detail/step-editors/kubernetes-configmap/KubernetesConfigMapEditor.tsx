import React, { useState, useEffect, forwardRef, useImperativeHandle } from 'react'
import { message } from 'antd'
import { MoreOutlined } from '@ant-design/icons'
import { createDeploymentStep, updateDeploymentStep } from 'pages/apis/deploymentProcess'
import { useContainersEditorState, serializeToStep } from '../kubernetes-containers/useContainersEditorState'
import { StepNameSection } from '../kubernetes-containers/sections/StepNameSection'
import { TargetTagsSection } from '../kubernetes-containers/sections/TargetTagsSection'
import { ConfigMapSection } from '../kubernetes-containers/sections/ConfigMapSection'
import { ConditionsSection } from '../kubernetes-containers/sections/ConditionsSection'
import type { StepEditorHandle, StepEditorProps } from '../shared/StepEditorTypes'
import { StepFormBody } from '../shared/StepFormBody'
import { StepIcon } from '../shared/StepIcon'
import { useRunbookProcessContext } from '../shared/RunbookProcessContext'

const ACTION_TYPE = 'Squid.KubernetesDeployConfigMap'

export const KubernetesConfigMapEditor = forwardRef<StepEditorHandle, StepEditorProps>(
  function KubernetesConfigMapEditor({ step, processId, projectId, spaceId, stepIndex, onSave, onStepNameChange }, ref) {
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

      if (!state.configMapName.trim()) {
        message.warning('ConfigMap name is required')
        return
      }

      const hasConfigMapItems = state.configMapValues.some((item) => item.key.trim())
      if (!hasConfigMapItems) {
        message.warning('At least one ConfigMap item is required')
        return
      }

      setSaving(true)
      try {
        const stepDto = serializeToStep(state, processId, step ?? undefined, ACTION_TYPE)

        let saved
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

    const displayName = state.stepName || 'Deploy Kubernetes ConfigMap'

    return (
      <div className="flex flex-col h-full">
        <div className="flex-shrink-0 flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-3 min-w-0">
            <StepIcon actionType={ACTION_TYPE} size={44} shape="circle" />
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase leading-tight tracking-[0.06em] text-slate-500">Deploy a standalone ConfigMap resource</div>
              <div className="flex items-center gap-1.5">
                {stepIndex != null && <span className="text-lg font-semibold text-slate-400 tabular-nums">{stepIndex + 1}.</span>}
                <span className="text-lg font-semibold text-slate-900 truncate">{displayName}</span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <button className="sq-btn sq-btn-secondary">
              Configure features
            </button>
            <button className="sq-btn sq-btn-icon" aria-label="More Step Actions">
              <MoreOutlined style={{ fontSize: 18 }} />
            </button>
          </div>
        </div>

        <StepFormBody>
          <StepNameSection state={state} updateField={updateField} />
          <TargetTagsSection state={state} updateField={updateField} />
          <ConfigMapSection state={state} updateField={updateField} showNamespaceSection />
          <ConditionsSection state={state} updateField={updateField} projectId={projectId} />
        </StepFormBody>
      </div>
    )
  }
)
