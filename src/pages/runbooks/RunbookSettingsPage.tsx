import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Alert, Button, Radio, Select } from 'antd'
import { DownOutlined } from '@ant-design/icons'
import { useOutletContext } from 'react-router-dom'
import {
  getAllRunbookEnvironments,
  getRunbookApiErrorDetails,
  updateRunbook,
} from 'pages/apis/runbook'
import type { EnvironmentDto } from 'pages/apis/environment'
import { RunbookMetadataFields, type RunbookFieldName, type RunbookMetadataValue } from './RunbookMetadataFields'
import type { RunbookDetailOutletContext } from './RunbookDetailLayout'
import { resolveRunbookValidationField, validateRunbookMetadata } from './shared'

type SettingsField = RunbookFieldName | 'scope'

function settingsFieldFor(path: string): SettingsField | undefined {
  const field = path.trim().toLowerCase().split('.').at(-1)?.split('[')[0]
  if (field === 'allowedenvironmentids') return 'scope'
  if (field === 'name' || field === 'description' || field === 'tags') return field
}

export default function RunbookSettingsPage() {
  const { runbook, setRunbook, canEdit, permissionsKnown, onEditDenied, registerSettingsActions } = useOutletContext<RunbookDetailOutletContext>()
  const [metadata, setMetadata] = useState<RunbookMetadataValue>({
    name: runbook.name,
    description: runbook.description ?? '',
    tags: runbook.tags ?? [],
  })
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<SettingsField, string>>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({})
  const [allowedIds, setAllowedIds] = useState(runbook.allowedEnvironmentIds ?? [])
  const [scope, setScope] = useState<'all' | 'specific'>(allowedIds.length ? 'specific' : 'all')
  const [environments, setEnvironments] = useState<EnvironmentDto[]>([])
  const [environmentError, setEnvironmentError] = useState('')
  const [environmentPermissionError, setEnvironmentPermissionError] = useState<string | null>(null)
  const [loadingEnvironments, setLoadingEnvironments] = useState(false)
  const [environmentLoadAttempt, setEnvironmentLoadAttempt] = useState(0)
  const environmentScopeOpen = Boolean(openSections.scope)
  const canEditEnvironments = canEdit && !environmentPermissionError
  const environmentIds = scope === 'specific' ? allowedIds : []
  const scopeDirty = canEditEnvironments && ((scope === 'specific' && allowedIds.length === 0)
    || [...environmentIds].sort().join(',') !== [...(runbook.allowedEnvironmentIds ?? [])].sort().join(','))
  const metadataDirty = metadata.name !== runbook.name
    || metadata.description !== (runbook.description ?? '')
    || metadata.tags.join('\u0000') !== (runbook.tags ?? []).join('\u0000')
  const dirty = metadataDirty || scopeDirty

  useEffect(() => {
    setMetadata({
      name: runbook.name,
      description: runbook.description ?? '',
      tags: runbook.tags ?? [],
    })
  }, [runbook])

  useEffect(() => {
    setAllowedIds(runbook.allowedEnvironmentIds ?? [])
    setScope(runbook.allowedEnvironmentIds?.length ? 'specific' : 'all')
  }, [runbook])

  useEffect(() => {
    if (!environmentScopeOpen) return
    const controller = new AbortController()
    setLoadingEnvironments(true)
    setEnvironmentError('')
    void getAllRunbookEnvironments(runbook.spaceId, controller.signal)
      .then((items) => { if (!controller.signal.aborted) setEnvironments(items) })
      .catch((caught) => { if (!controller.signal.aborted) setEnvironmentError(getRunbookApiErrorDetails(caught).message) })
      .finally(() => { if (!controller.signal.aborted) setLoadingEnvironments(false) })
    return () => controller.abort()
  }, [environmentScopeOpen, runbook.spaceId, environmentLoadAttempt])

  const resetMetadata = () => {
    setMetadata({ name: runbook.name, description: runbook.description ?? '', tags: runbook.tags ?? [] })
    setAllowedIds(runbook.allowedEnvironmentIds ?? [])
    setScope(runbook.allowedEnvironmentIds?.length ? 'specific' : 'all')
    setFieldErrors({})
    setFormError(null)
  }

  const save = useCallback(async () => {
    if (!canEdit || !dirty) return
    const pendingEnvironmentIds = scopeDirty ? (scope === 'specific' ? allowedIds : []) : undefined
    const validation = validateRunbookMetadata(metadata)
    if (validation) {
      setFieldErrors({ [validation.field]: validation.message })
      setOpenSections((current) => ({ ...current, [validation.field]: true }))
      setFormError(validation.message)
      return
    }
    if (scope === 'specific' && pendingEnvironmentIds?.length === 0) {
      setOpenSections((current) => ({ ...current, scope: true }))
      setFieldErrors({ scope: 'Select at least one allowed environment.' })
      setFormError(null)
      return
    }

    setSaving(true)
    setFieldErrors({})
    setFormError(null)
    try {
      const updated = await updateRunbook({
        id: runbook.id,
        projectId: runbook.projectId,
        spaceId: runbook.spaceId,
        name: metadata.name,
        description: metadata.description,
        tags: metadata.tags,
        allowedEnvironmentIds: pendingEnvironmentIds,
      })
      setRunbook(updated, runbook.publishedSnapshotId ?? runbook.publishedSnapshot?.id ?? null)
    } catch (caught) {
      const details = getRunbookApiErrorDetails(caught)
      if (details.status === 403) {
        if (pendingEnvironmentIds !== undefined) {
          // Both permission checks report RunbookEdit. A metadata-only save can be evaluated on its own.
          setEnvironmentPermissionError(details.message)
          setAllowedIds(runbook.allowedEnvironmentIds ?? [])
          setScope(runbook.allowedEnvironmentIds?.length ? 'specific' : 'all')
          setOpenSections((current) => ({ ...current, scope: true }))
        } else {
          onEditDenied(details.message)
        }
        return
      }
      const errors: Partial<Record<SettingsField, string>> = {}
      const field = details.validationField
        ? settingsFieldFor(details.validationField)
        : details.fieldErrors.length === 0 ? resolveRunbookValidationField(details) : undefined
      if (field) errors[field] = details.message
      for (const { field: path, message } of details.fieldErrors) {
        const settingsField = settingsFieldFor(path)
        if (settingsField) errors[settingsField] = message
      }
      setFieldErrors(errors)
      setOpenSections((current) => ({ ...current, ...Object.fromEntries(Object.keys(errors).map((key) => [key, true])) }))
      setFormError(field && details.fieldErrors.length === 0 ? null : details.message)
    } finally {
      setSaving(false)
    }
  }, [allowedIds, canEdit, dirty, metadata, onEditDenied, runbook, scope, scopeDirty, setRunbook])

  useEffect(() => {
    registerSettingsActions({
      dirty,
      saving,
      save,
    })
    return () => registerSettingsActions(null)
  }, [dirty, registerSettingsActions, save, saving])

  const toggleSection = (key: string) => {
    setOpenSections((current) => ({ ...current, [key]: !current[key] }))
  }

  const clearFieldError = (field: SettingsField) => {
    setFieldErrors((current) => current[field] ? { ...current, [field]: undefined } : current)
    setFormError(null)
  }

  const sectionKeys = ['name', 'description', 'tags', 'scope']
  const allExpanded = sectionKeys.every((key) => openSections[key])

  return (
    <div className="sq-data-enter">
      <div className="flex justify-end border-b border-[var(--sq-border-hairline)] bg-[var(--sq-bg-hover)] px-6 py-2">
        <button
          type="button"
          onClick={() => setOpenSections(allExpanded ? {} : Object.fromEntries(sectionKeys.map((key) => [key, true])))}
          className="sq-btn sq-btn-quiet sq-btn-sm"
        >
          {allExpanded ? 'Collapse all' : 'Expand all'}
        </button>
      </div>

      {formError ? <div className="px-6 py-3"><Alert type="error" showIcon message={formError} /></div> : null}
      {permissionsKnown && !canEdit ? <div className="px-6 py-3"><Alert type="warning" showIcon message="RunbookEdit is required to change settings." /></div> : null}

      <SettingsSection
        label="Name"
        summary={metadata.name || 'No name provided'}
        open={Boolean(openSections.name)}
        onToggle={() => toggleSection('name')}
      >
        <RunbookMetadataFields
          value={metadata}
          disabled={!canEdit || saving}
          fieldErrors={fieldErrors}
          fields={['name']}
          showFieldLabels={false}
          onChange={(next) => { setMetadata(next); clearFieldError('name') }}
        />
      </SettingsSection>

      <SettingsSection
        label="Description"
        summary={metadata.description || 'No description provided'}
        open={Boolean(openSections.description)}
        onToggle={() => toggleSection('description')}
      >
        <RunbookMetadataFields
          value={metadata}
          disabled={!canEdit || saving}
          fieldErrors={fieldErrors}
          fields={['description']}
          showFieldLabels={false}
          onChange={(next) => { setMetadata(next); clearFieldError('description') }}
        />
      </SettingsSection>

      <SettingsSection
        label="Tags"
        summary={metadata.tags.length ? metadata.tags.join(', ') : 'No tags'}
        open={Boolean(openSections.tags)}
        onToggle={() => toggleSection('tags')}
      >
        <RunbookMetadataFields
          value={metadata}
          disabled={!canEdit || saving}
          fieldErrors={fieldErrors}
          fields={['tags']}
          showFieldLabels={false}
          onChange={(next) => { setMetadata(next); clearFieldError('tags') }}
        />
      </SettingsSection>

      <SettingsSection label="Environments" open={environmentScopeOpen} onToggle={() => toggleSection('scope')}
        summary={scope === 'all' ? 'Run in any environment (default)' : `${allowedIds.length} selected environment(s)`}>
        <div className="grid max-w-lg gap-3">
          <Radio.Group className="grid gap-2" aria-label="Environments" disabled={!canEditEnvironments || saving} value={scope}
            options={[
              { value: 'all', label: 'Run in any environment (default)' },
              { value: 'specific', label: 'Run in specific environments' },
            ]}
            onChange={(event) => { setScope(event.target.value); clearFieldError('scope') }} />
          {scope === 'specific' && (
            <Select mode="multiple" aria-label="Allowed environments" placeholder="Select environments" value={allowedIds}
              options={environments.map(({ id, name }) => ({ label: name, value: id }))}
              optionFilterProp="label" loading={loadingEnvironments} disabled={!canEditEnvironments || saving || Boolean(environmentError)}
              status={fieldErrors.scope ? 'error' : undefined}
              onChange={(ids) => { setAllowedIds(ids); clearFieldError('scope') }} />
          )}
          {fieldErrors.scope ? <Alert type="error" showIcon message={fieldErrors.scope} /> : null}
          {environmentPermissionError ? <Alert type="warning" showIcon message="You do not have permission to change allowed environments."
            description={environmentPermissionError} /> : null}
          {environmentError && <Alert type="error" showIcon message={environmentError}
            action={<Button size="small" onClick={() => setEnvironmentLoadAttempt((value) => value + 1)}>Retry</Button>} />}
        </div>
      </SettingsSection>

      {dirty && canEdit ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--sq-border-hairline)] bg-[var(--sq-bg-hover)] px-6 py-2">
          <span className="text-[13px] text-[var(--sq-text-secondary)]">You have unsaved settings changes.</span>
          <button type="button" disabled={saving} onClick={resetMetadata} className="sq-btn sq-btn-quiet sq-btn-sm">
            Discard changes
          </button>
        </div>
      ) : null}
    </div>
  )
}

function SettingsSection({
  label,
  summary,
  open,
  onToggle,
  children,
}: {
  label: string
  summary: string
  open: boolean
  onToggle: () => void
  children?: ReactNode
}) {
  return (
    <section className="border-b border-[var(--sq-border-hairline)] last:border-b-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="grid w-full grid-cols-[minmax(0,1fr)_20px] items-center gap-x-3 px-6 py-3.5 text-left transition-colors hover:bg-[var(--sq-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--sq-accent-ring)] sm:grid-cols-[160px_minmax(0,1fr)_20px] sm:gap-x-4"
      >
        <span className="text-sm font-semibold leading-5 text-[var(--sq-text-primary)]">{label}</span>
        <span className="col-start-1 row-start-2 mt-0.5 line-clamp-2 min-w-0 break-words text-[13.5px] leading-5 text-[var(--sq-text-secondary)] sm:col-start-2 sm:row-start-1 sm:mt-0">
          {summary}
        </span>
        <DownOutlined aria-hidden="true" className={`col-start-2 row-span-2 row-start-1 justify-self-end text-[11px] text-[var(--sq-text-tertiary)] transition-transform sm:col-start-3 sm:row-span-1 ${open ? 'rotate-180' : ''}`} />
      </button>
      {open ? (
        <div className="px-6 pb-5 pt-1 sm:pl-[200px]">
          <div className="max-w-[560px]">{children}</div>
        </div>
      ) : null}
    </section>
  )
}
