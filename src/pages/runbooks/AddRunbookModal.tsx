import { useEffect, useState, type FormEvent } from 'react'
import { Alert, Modal } from 'antd'
import { createRunbook, getRunbookApiErrorDetails, type RunbookDto } from 'pages/apis/runbook'
import type { ProjectDto } from 'pages/apis/project'
import { RunbookMetadataFields, type RunbookFieldName, type RunbookMetadataValue } from './RunbookMetadataFields'
import { resolveRunbookValidationField, validateRunbookMetadata } from './shared'

const EMPTY_METADATA: RunbookMetadataValue = { name: '', description: '', tags: [] }

interface AddRunbookModalProps {
  open: boolean
  project: ProjectDto
  canEdit: boolean
  onClose: () => void
  onCreated: (runbook: RunbookDto) => void
}

export function AddRunbookModal({ open, project, canEdit, onClose, onCreated }: AddRunbookModalProps) {
  const [metadata, setMetadata] = useState<RunbookMetadataValue>(EMPTY_METADATA)
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<RunbookFieldName, string>>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [createDenied, setCreateDenied] = useState(false)
  const [saving, setSaving] = useState(false)
  const editable = canEdit && !createDenied

  useEffect(() => {
    if (!open) return
    setMetadata(EMPTY_METADATA)
    setFieldErrors({})
    setFormError(null)
    setCreateDenied(false)
  }, [open, project.id, project.spaceId])

  const submit = async (event?: FormEvent) => {
    event?.preventDefault()
    if (!editable || saving) return

    const validation = validateRunbookMetadata(metadata)
    if (validation) {
      setFieldErrors({ [validation.field]: validation.message })
      setFormError(validation.message)
      return
    }

    setSaving(true)
    setFieldErrors({})
    setFormError(null)
    try {
      const created = await createRunbook({
        projectId: project.id,
        spaceId: project.spaceId,
        name: metadata.name,
        description: metadata.description,
        tags: metadata.tags,
      })
      onCreated(created)
    } catch (caught) {
      const details = getRunbookApiErrorDetails(caught)
      if (details.status === 403) {
        setCreateDenied(true)
        setFormError(details.message)
        return
      }
      const errors: Partial<Record<RunbookFieldName, string>> = {}
      const field = resolveRunbookValidationField(details)
      if (field === 'name' || field === 'description' || field === 'tags') {
        errors[field] = details.message
      }
      for (const { field: path, message } of details.fieldErrors) {
        const mapped = resolveRunbookValidationField({ validationField: path, message })
        if (mapped === 'name' || mapped === 'description' || mapped === 'tags') {
          errors[mapped] = message
        }
      }
      setFieldErrors(errors)
      setFormError(details.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      title="Add New Runbook"
      footer={null}
      width={540}
      centered
      destroyOnHidden
      maskClosable={!saving}
      onCancel={() => { if (!saving) onClose() }}
    >
      <p className="mb-4 mt-0 text-[13px] text-[var(--sq-text-tertiary)]">
        Define a repeatable operational workflow for this project.
      </p>
      <form onSubmit={(event) => void submit(event)}>
        {formError ? <Alert className="mb-4" type="error" showIcon message={formError} /> : null}
        <RunbookMetadataFields
          value={metadata}
          disabled={saving || !editable}
          fieldErrors={fieldErrors}
          autoFocusName
          onChange={(next) => {
            setMetadata(next)
            setFieldErrors({})
            setFormError(null)
          }}
        />
        <div className="mt-6 flex items-center justify-end gap-2">
          <button type="button" className="sq-btn sq-btn-neutral" disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className={`sq-btn sq-btn-primary ${saving ? 'is-loading' : ''}`}
            aria-busy={saving}
            disabled={!editable || saving}
          >
            {saving ? <span className="sq-btn-spinner" aria-hidden="true" /> : null}
            {saving ? 'Creating…' : 'Create Runbook'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
