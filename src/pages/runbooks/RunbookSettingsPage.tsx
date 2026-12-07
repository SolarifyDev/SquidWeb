import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Alert, Radio, Select } from 'antd'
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

export default function RunbookSettingsPage() {
  const { runbook, setRunbook, canEdit, permissionsKnown, onEditDenied, registerSettingsActions } = useOutletContext<RunbookDetailOutletContext>()
  const [metadata, setMetadata] = useState<RunbookMetadataValue>({
    name: runbook.name,
    description: runbook.description ?? '',
    tags: runbook.tags ?? [],
  })
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<RunbookFieldName, string>>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({})
  const [allowedIds, setAllowedIds] = useState(runbook.allowedEnvironmentIds ?? [])
  const [scope, setScope] = useState<'all' | 'specific'>(allowedIds.length ? 'specific' : 'all')
  const [environments, setEnvironments] = useState<EnvironmentDto[]>([])
  const [environmentError, setEnvironmentError] = useState('')
  const [loadingEnvironments, setLoadingEnvironments] = useState(false)
  const [environmentLoadAttempt, setEnvironmentLoadAttempt] = useState(0)
  const environmentScopeOpen = Boolean(openSections.scope)
  const environmentIds = scope === 'specific' ? allowedIds : []
  const scopeDirty = (scope === 'specific' && allowedIds.length === 0)
    || [...environmentIds].sort().join(',') !== [...(runbook.allowedEnvironmentIds ?? [])].sort().join(',')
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
    const validation = validateRunbookMetadata(metadata)
    if (validation) {
      setFieldErrors({ [validation.field]: validation.message })
      setOpenSections((current) => ({ ...current, [validation.field]: true }))
      setFormError(validation.message)
      return
    }
    if (scope === 'specific' && !allowedIds.length) {
      setOpenSections((current) => ({ ...current, scope: true }))
      setFormError('Select at least one allowed environment.')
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
        allowedEnvironmentIds: scopeDirty ? (scope === 'specific' ? allowedIds : []) : undefined,
      })
      setRunbook(updated)
    } catch (caught) {
      const details = getRunbookApiErrorDetails(caught)
      if (details.status === 403) {
        onEditDenied(details.message)
        return
      }
      const field = resolveRunbookValidationField(details)
      setFieldErrors(field ? { [field]: details.message } : {})
      if (field) setOpenSections((current) => ({ ...current, [field]: true }))
      setFormError(details.message)
    } finally {
      setSaving(false)
    }
  }, [allowedIds, canEdit, dirty, metadata, onEditDenied, runbook.id, runbook.projectId, runbook.spaceId, scope, scopeDirty, setRunbook])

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

  const sectionKeys = ['name', 'description', 'tags', 'scope']
  const allExpanded = sectionKeys.every((key) => openSections[key])

  return (
    <div className="min-h-full bg-white">
      <div className="flex justify-end border-b border-slate-200 px-4 py-1.5 sm:px-5">
        <button
          type="button"
          onClick={() => setOpenSections(allExpanded ? {} : Object.fromEntries(sectionKeys.map((key) => [key, true])))}
          className="border-0 bg-transparent px-1 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-600 hover:text-squid-blue"
        >
          {allExpanded ? 'Collapse all' : 'Expand all'}
        </button>
      </div>

      {formError ? <div className="px-4 py-2.5 sm:px-5"><Alert type="error" showIcon message={formError} /></div> : null}
      {permissionsKnown && !canEdit ? <div className="px-4 py-2.5 sm:px-5"><Alert type="warning" showIcon message="RunbookEdit is required to change settings." /></div> : null}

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
          onChange={(next) => { setMetadata(next); setFormError(null) }}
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
          onChange={(next) => { setMetadata(next); setFormError(null) }}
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
          onChange={(next) => { setMetadata(next); setFormError(null) }}
        />
      </SettingsSection>

      <SettingsSection label="Environments" open={environmentScopeOpen} onToggle={() => toggleSection('scope')}
        summary={scope === 'all' ? 'Run in any environment (default)' : `${allowedIds.length} selected environment(s)`}>
        <div className="grid max-w-lg gap-3">
          <Radio.Group aria-label="Environments" disabled={!canEdit || saving} value={scope}
            options={[
              { value: 'all', label: 'Run in any environment (default)' },
              { value: 'specific', label: 'Run in specific environments' },
            ]}
            onChange={(event) => { setScope(event.target.value); setFormError(null) }} />
          {scope === 'specific' && (
            <Select mode="multiple" aria-label="Allowed environments" placeholder="Select environments" value={allowedIds}
              options={environments.map(({ id, name }) => ({ label: name, value: id }))}
              optionFilterProp="label" loading={loadingEnvironments} disabled={!canEdit || saving || Boolean(environmentError)}
              onChange={(ids) => { setAllowedIds(ids); setFormError(null) }} />
          )}
          {environmentError && <Alert type="error" showIcon message={environmentError}
            action={<button type="button" onClick={() => setEnvironmentLoadAttempt((value) => value + 1)}>Retry</button>} />}
        </div>
      </SettingsSection>

      {dirty && canEdit ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-2.5 sm:px-5">
          <span className="text-xs text-slate-500">You have unsaved settings changes.</span>
          <button type="button" disabled={saving} onClick={resetMetadata} className="border-0 bg-transparent text-sm font-medium text-squid-blue hover:underline">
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
  open = false,
  onToggle,
  compact = false,
  children,
}: {
  label: string
  summary: string
  open?: boolean
  onToggle?: () => void
  compact?: boolean
  children?: ReactNode
}) {
  return (
    <section className="border-b border-slate-200 last:border-b-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={Boolean(open)}
        disabled={!onToggle}
        className="grid min-h-[46px] w-full grid-cols-[minmax(0,1fr)_20px] items-center gap-x-3 px-4 py-2 text-left transition-colors enabled:hover:bg-slate-50 sm:grid-cols-[minmax(180px,240px)_minmax(0,1fr)_20px] sm:gap-x-5 sm:px-5"
      >
        <span className="min-w-0 break-words text-sm font-semibold leading-5 text-slate-900">{label}</span>
        <span className="col-start-1 row-start-2 mt-0.5 min-w-0 break-words text-sm leading-5 text-slate-600 sm:col-start-2 sm:row-start-1 sm:mt-0">
          {summary}
        </span>
        <DownOutlined className={`col-start-2 row-span-2 row-start-1 justify-self-end text-xs text-slate-500 transition-transform sm:col-start-3 sm:row-span-1 ${open ? 'rotate-180' : ''}`} />
      </button>
      {open ? (
        <div className={`border-t border-slate-100 bg-slate-50/50 px-4 py-4 sm:px-5 ${compact ? '' : 'sm:pl-[calc(1.25rem+240px+1.25rem)]'}`}>
          {children}
        </div>
      ) : null}
    </section>
  )
}
