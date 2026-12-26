import { useState } from 'react'
import { Alert } from 'antd'
import { useNavigate } from 'react-router-dom'
import PageContainer from 'components/PageContainer'
import { CalmLoadingPlaceholder } from 'components/ui/SmoothLoading'
import { ProjectPageHeader } from 'pages/project-detail/ProjectPageHeader'
import { createRunbook, getRunbookApiErrorDetails, type RunbookDto } from 'pages/apis/runbook'
import { RunbookMetadataFields, type RunbookFieldName, type RunbookMetadataValue } from './RunbookMetadataFields'
import { RunbookBackLink, RunbookPermissionsNotice } from './RunbookPageShell'
import {
  buildRunbookPath,
  buildRunbooksPath,
  resolveRunbookValidationField,
  validateRunbookMetadata,
} from './shared'
import { useProjectRunbookContext } from './useProjectRunbookContext'
import { useRunbookAccess } from './useRunbookAccess'

const emptyMetadata: RunbookMetadataValue = { name: '', description: '', tags: [] }

export default function RunbookCreatePage() {
  const navigate = useNavigate()
  const { spaceId, projectName, project, loading, error } = useProjectRunbookContext()
  const access = useRunbookAccess()
  const [deniedProjectId, setDeniedProjectId] = useState<number>()
  const createDenied = deniedProjectId != null && deniedProjectId === project?.id
  const canEdit = access.canEdit && !createDenied
  const [metadata, setMetadata] = useState<RunbookMetadataValue>(emptyMetadata)
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<RunbookFieldName, string>>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const listPath = buildRunbooksPath(spaceId, projectName ?? '')

  const save = async () => {
    if (!project || !canEdit || saving) return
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
      const created: RunbookDto = await createRunbook({
        projectId: project.id,
        spaceId: project.spaceId,
        name: metadata.name,
        description: metadata.description,
        tags: metadata.tags,
      })
      navigate(buildRunbookPath(spaceId, projectName ?? '', created.id))
    } catch (caught) {
      const details = getRunbookApiErrorDetails(caught)
      if (details.status === 403) {
        setDeniedProjectId(project.id)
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

  if (loading) {
    return <div className="px-6 py-6"><CalmLoadingPlaceholder rows={3} minHeight={200} label="Loading project" variant="detail" /></div>
  }

  if (error || !project) {
    return <PageContainer><Alert type="error" showIcon message={error ?? 'Project not found.'} /></PageContainer>
  }

  return (
    <form className="sq-page-enter min-h-full" onSubmit={(event) => { event.preventDefault(); void save() }}>
      <ProjectPageHeader
        breadcrumb={<RunbookBackLink to={listPath} />}
        title="Add New Runbook"
        actions={
          <>
            <button type="button" className="sq-btn sq-btn-neutral" onClick={() => navigate(listPath)} disabled={saving}>Cancel</button>
            <button type="submit" className={`sq-btn sq-btn-primary ${saving ? 'is-loading' : ''}`} aria-busy={saving} disabled={!canEdit || saving}>
              {saving ? <span className="sq-btn-spinner" aria-hidden="true" /> : null}
              Save
            </button>
          </>
        }
      />

      <div className="max-w-[680px] px-6 py-6">
        {formError ? <Alert className="mb-5" type="error" showIcon message={formError} /> : null}
        {!canEdit && !createDenied ? <div className="mb-5">
          {access.known ? <Alert type="warning" showIcon message="RunbookEdit is required to create a Runbook." />
            : <RunbookPermissionsNotice {...access} />}
        </div> : null}

        <RunbookMetadataFields
          value={metadata}
          disabled={saving || !canEdit}
          fieldErrors={fieldErrors}
          autoFocusName
          onChange={(next) => {
            setMetadata(next)
            setFieldErrors({})
            setFormError(null)
          }}
        />
      </div>
    </form>
  )
}
