import React from 'react'
import { CollapsibleSection } from '../../shared/CollapsibleSection'
import { Empty, Val } from '../../shared/Summary'
import { TargetTagSelect } from '../../shared/TargetTagSelect'
import type { ContainersEditorState } from '../types'

interface TargetTagsSectionProps {
  state: ContainersEditorState
  updateField: <K extends keyof ContainersEditorState>(field: K, value: ContainersEditorState[K]) => void
}

function summarizeTargetTags(tags: string[]): React.ReactNode {
  if (tags.length === 0) return <Empty>No target tags</Empty>
  const more = tags.length - 3
  return <><Val>{tags.slice(0, 3).join(', ')}</Val>{more > 0 ? ` and ${more} more` : ''}</>
}

export function TargetTagsSection({ state, updateField }: TargetTagsSectionProps) {
  const tags = state.targetRoles
    ? state.targetRoles.split(',').map((s) => s.trim()).filter(Boolean)
    : []

  return (
    <CollapsibleSection title="Target Tags" subtitle="Targets that this step will run on." summary={summarizeTargetTags(tags)} defaultOpen>
      <TargetTagSelect
        value={tags}
        onChange={(values) => updateField('targetRoles', values.join(', '))}
      />
    </CollapsibleSection>
  )
}
