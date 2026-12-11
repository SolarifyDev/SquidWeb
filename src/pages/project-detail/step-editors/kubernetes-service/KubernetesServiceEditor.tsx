import React, { useState, useEffect, forwardRef, useImperativeHandle } from 'react'
import { message } from 'antd'
import { MoreOutlined } from '@ant-design/icons'
import { createDeploymentStep, updateDeploymentStep } from 'pages/apis/deploymentProcess'
import { useContainersEditorState, serializeToStep } from '../kubernetes-containers/useContainersEditorState'
import { StepNameSection } from '../kubernetes-containers/sections/StepNameSection'
import { TargetTagsSection } from '../kubernetes-containers/sections/TargetTagsSection'
import { ServiceSection } from '../kubernetes-containers/sections/ServiceSection'
import { ConditionsSection } from '../kubernetes-containers/sections/ConditionsSection'
import type { StepEditorHandle, StepEditorProps } from '../shared/StepEditorTypes'
import { StepFormBody } from '../shared/StepFormBody'
import { SectionGroup } from '../shared/SectionGroup'
import { StepIcon } from '../shared/StepIcon'
import { useRunbookProcessContext } from '../shared/RunbookProcessContext'
import { useStepValidation, type StepFieldIssue } from '../shared/StepValidation'

const ACTION_TYPE = 'Squid.KubernetesDeployService'

export const KubernetesServiceEditor = forwardRef<StepEditorHandle, StepEditorProps>(
  function KubernetesServiceEditor({ step, processId, projectId, spaceId, stepIndex, onSave, onStepNameChange }, ref) {
    const runbookContext = useRunbookProcessContext()
    const { state, updateField } = useContainersEditorState(step)
    const [saving, setSaving] = useState(false)
    const validation = useStepValidation()

    useEffect(() => {
      onStepNameChange?.(state.stepName)
      if (state.stepName.trim()) validation.clearField('step-name')
    }, [state.stepName])

    useEffect(() => {
      if (state.targetRoles.trim()) validation.clearField('target-tags')
    }, [state.targetRoles])

    useEffect(() => {
      if (state.serviceName.trim()) validation.clearSection('service')
    }, [state.serviceName, state.servicePorts])

    const handleSave = async (): Promise<boolean> => {
      const issues: StepFieldIssue[] = []
      if (!state.stepName.trim()) {
        issues.push({ sectionId: 'step-name', fieldId: 'step-name', label: 'Step Name', message: 'Enter a clear name for this step' })
      }
      if (!state.serviceName.trim()) {
        issues.push({ sectionId: 'service', fieldId: 'service-name', label: 'Service Name', message: 'Enter the Kubernetes Service name' })
      }
      const hasServicePorts = state.servicePorts.some((port) => port.port.trim())
      if (!hasServicePorts) {
        issues.push({ sectionId: 'service', fieldId: 'service-ports', label: 'Service Ports', message: 'Add at least one service port' })
      }
      if (issues.length > 0) {
        validation.reportIssues(issues)
        return false
      }
      validation.clearAll()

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
        return true
      } catch {
        message.error('Failed to save step')
        return false
      } finally {
        setSaving(false)
      }
    }

    useImperativeHandle(ref, () => ({ save: handleSave }), [state, processId, projectId, runbookContext?.runbookId, step])

    const displayName = state.stepName || 'Deploy Kubernetes Service'

    return (
      <div className="flex flex-col h-full">
        <div className="flex-shrink-0 flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-3 min-w-0">
            <StepIcon actionType={ACTION_TYPE} size={44} shape="circle" />
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase leading-tight tracking-[0.06em] text-slate-500">Deploy a standalone Service resource</div>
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

        <StepFormBody validation={validation.contextValue}>
          <SectionGroup title="Essentials" description="Name and cluster targeting">
            <StepNameSection state={state} updateField={updateField} />
            <TargetTagsSection state={state} updateField={updateField} />
          </SectionGroup>
          <div data-section-id="service">
            <ServiceSection state={state} updateField={updateField} showNamespaceSection />
          </div>
          <ConditionsSection state={state} updateField={updateField} projectId={projectId} />
        </StepFormBody>
      </div>
    )
  }
)
