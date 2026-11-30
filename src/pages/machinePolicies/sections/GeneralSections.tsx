import React from 'react'
import { Input } from 'antd'
import { Empty, Val } from 'pages/project-detail/step-editors/shared/Summary'
import { FieldError, PolicySection, type PolicySectionProps } from './sectionKit'

// Name + description.
export function GeneralSections({ draft, setDraft, errors }: PolicySectionProps) {
  const description = draft.description?.trim()

  return (
    <>
      <PolicySection title="Name" subtitle="A short, memorable, unique name for this policy." summary={draft.name.trim() ? <Val>{draft.name}</Val> : <Empty>No name yet</Empty>}>
        <Input value={draft.name} status={errors.name ? 'error' : undefined} placeholder="e.g. Transient cloud targets" aria-label="Name" aria-invalid={Boolean(errors.name)} onChange={(event) => setDraft((policy) => ({ ...policy, name: event.target.value }))} />
        <FieldError message={errors.name} />
      </PolicySection>

      <PolicySection title="Description" subtitle="Shown on the machine policies list." summary={description ? <span className="line-clamp-1">{description}</span> : <Empty>No description</Empty>}>
        <Input.TextArea autoSize={{ minRows: 2, maxRows: 12 }} value={draft.description ?? ''} aria-label="Description" placeholder="When to use this policy" onChange={(event) => setDraft((policy) => ({ ...policy, description: event.target.value }))} />
      </PolicySection>
    </>
  )
}
