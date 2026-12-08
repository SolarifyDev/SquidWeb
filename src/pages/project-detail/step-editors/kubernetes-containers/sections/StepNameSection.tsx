import React from 'react'
import { Input } from 'antd'
import { CollapsibleSection } from '../../shared/CollapsibleSection'
import { StepField, useStepValidationContext } from '../../shared/StepValidation'
import { Empty, Val } from '../../shared/Summary'
import type { ContainersEditorState } from '../types'

interface StepNameSectionProps {
  state: ContainersEditorState
  updateField: <K extends keyof ContainersEditorState>(field: K, value: ContainersEditorState[K]) => void
}

export function StepNameSection({ state, updateField }: StepNameSectionProps) {
  const validation = useStepValidationContext()
  const error = validation.fieldError('step-name')

  return (
    <CollapsibleSection
      sectionId="step-name"
      required
      title="Step Name"
      subtitle="A short, memorable, unique name for this step."
      summary={state.stepName.trim() ? <Val>{state.stepName}</Val> : <Empty>No step name has been provided</Empty>}
      defaultOpen
    >
      <StepField label="Display name" required fieldId="step-name" error={error}>
        <Input
          value={state.stepName}
          status={error ? 'error' : undefined}
          onChange={(e) => updateField('stepName', e.target.value)}
          placeholder="e.g. Deploy Kubernetes Containers"
        />
      </StepField>
    </CollapsibleSection>
  )
}
