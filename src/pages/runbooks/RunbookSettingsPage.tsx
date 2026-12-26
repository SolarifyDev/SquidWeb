import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Button, Modal, Radio, Select } from 'antd'
import { useBlocker, useOutletContext } from 'react-router-dom'
import { useSaveShortcut, useUnsavedLeaveWarning } from 'components/ui/useSaveShortcut'
import {
  getAllRunbookEnvironments,
  getRunbookApiErrorDetails,
  updateRunbook,
} from 'pages/apis/runbook'
import type { EnvironmentDto } from 'pages/apis/environment'
import {
  CollapsibleSection,
  ExpandAllContext,
  SectionDepthContext,
  type ExpandAllSignal,
} from 'pages/project-detail/step-editors/shared/CollapsibleSection'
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
  const savingRef = useRef(false)
  const [allExpanded, setAllExpanded] = useState(false)
  const [expandSignal, setExpandSignal] = useState<ExpandAllSignal | null>(null)
  const [environmentsRequested, setEnvironmentsRequested] = useState(false)
  const [allowedIds, setAllowedIds] = useState(runbook.allowedEnvironmentIds ?? [])
  const [scope, setScope] = useState<'all' | 'specific'>(allowedIds.length ? 'specific' : 'all')
  const [environments, setEnvironments] = useState<EnvironmentDto[]>([])
  const [environmentError, setEnvironmentError] = useState('')
  const [environmentPermissionError, setEnvironmentPermissionError] = useState<string | null>(null)
  const [loadingEnvironments, setLoadingEnvironments] = useState(false)
  const [environmentLoadAttempt, setEnvironmentLoadAttempt] = useState(0)
  const canEditEnvironments = canEdit && !environmentPermissionError
  const environmentIds = scope === 'specific' ? allowedIds : []
  const scopeDirty = canEditEnvironments && ((scope === 'specific' && allowedIds.length === 0)
    || [...environmentIds].sort().join(',') !== [...(runbook.allowedEnvironmentIds ?? [])].sort().join(','))
  const metadataDirty = metadata.name !== runbook.name
    || metadata.description !== (runbook.description ?? '')
    || metadata.tags.join('\u0000') !== (runbook.tags ?? []).join('\u0000')
  const dirty = metadataDirty || scopeDirty
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null)
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    dirty && !saving && currentLocation.pathname !== nextLocation.pathname)
  const confirming = blocker.state === 'blocked' || pendingAction != null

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
    if (!environmentsRequested) return
    const controller = new AbortController()
    setLoadingEnvironments(true)
    setEnvironmentError('')
    void getAllRunbookEnvironments(runbook.spaceId, controller.signal)
      .then((items) => { if (!controller.signal.aborted) setEnvironments(items) })
      .catch((caught) => { if (!controller.signal.aborted) setEnvironmentError(getRunbookApiErrorDetails(caught).message) })
      .finally(() => { if (!controller.signal.aborted) setLoadingEnvironments(false) })
    return () => controller.abort()
  }, [environmentsRequested, runbook.spaceId, environmentLoadAttempt])

  const resetMetadata = () => {
    setMetadata({ name: runbook.name, description: runbook.description ?? '', tags: runbook.tags ?? [] })
    setAllowedIds(runbook.allowedEnvironmentIds ?? [])
    setScope(runbook.allowedEnvironmentIds?.length ? 'specific' : 'all')
    setFieldErrors({})
    setFormError(null)
  }

  const toggleAllSections = useCallback(() => {
    setAllExpanded((current) => {
      const next = !current
      if (next) setEnvironmentsRequested(true)
      setExpandSignal((previous) => ({ open: next, version: (previous?.version ?? 0) + 1 }))
      return next
    })
  }, [])

  const save = useCallback(async () => {
    if (!canEdit || !dirty || savingRef.current) return
    const pendingEnvironmentIds = scopeDirty ? (scope === 'specific' ? allowedIds : []) : undefined
    const validation = validateRunbookMetadata(metadata)
    if (validation) {
      setFieldErrors({ [validation.field]: validation.message })
      setFormError(validation.message)
      return
    }
    if (scope === 'specific' && pendingEnvironmentIds?.length === 0) {
      setFieldErrors({ scope: 'Select at least one allowed environment.' })
      setFormError(null)
      return
    }

    savingRef.current = true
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
        } else {
          onEditDenied(details.message)
        }
        return
      }
      const errors: Partial<Record<SettingsField, string>> = {}
      const field = details.validationField
        ? settingsFieldFor(details.validationField)
        : details.fieldErrors.length === 0 ? (resolveRunbookValidationField(details) ?? undefined) : undefined
      if (field) errors[field] = details.message
      for (const { field: path, message } of details.fieldErrors) {
        const settingsField = settingsFieldFor(path)
        if (settingsField) errors[settingsField] = message
      }
      setFieldErrors(errors)
      setFormError(field && details.fieldErrors.length === 0 ? null : details.message)
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }, [allowedIds, canEdit, dirty, metadata, onEditDenied, runbook, scope, scopeDirty, setRunbook])

  useSaveShortcut(canEdit && dirty && !saving && !confirming ? save : undefined)
  useUnsavedLeaveWarning(dirty)

  const stay = () => {
    setPendingAction(null)
    blocker.reset?.()
  }

  const discardAndContinue = () => {
    setPendingAction(null)
    if (blocker.state === 'blocked') {
      blocker.proceed()
    } else if (pendingAction) {
      resetMetadata()
      pendingAction()
    }
  }

  useEffect(() => {
    registerSettingsActions({
      dirty,
      saving,
      confirmDiscard: (action) => setPendingAction(() => action),
      save,
      allExpanded,
      toggleAllSections,
    })
    return () => registerSettingsActions(null)
  }, [allExpanded, dirty, registerSettingsActions, save, saving, toggleAllSections])

  const clearFieldError = (field: SettingsField) => {
    setFieldErrors((current) => current[field] ? { ...current, [field]: undefined } : current)
    setFormError(null)
  }

  return (
    <div className="sq-data-enter">
      <Modal
        open={confirming}
        centered
        title="Discard unsaved changes?"
        okText="Discard changes"
        okButtonProps={{ danger: true }}
        cancelText="Stay"
        onCancel={stay}
        onOk={discardAndContinue}
      >
        {blocker.state === 'blocked'
          ? 'You have unsaved changes. Are you sure you want to leave this page?'
          : 'Discard your unsaved Runbook settings before continuing?'}
      </Modal>
      {formError ? <div className="px-6 pt-4"><Alert type="error" showIcon message={formError} /></div> : null}
      {permissionsKnown && !canEdit ? <div className="px-6 pt-4"><Alert type="warning" showIcon message="RunbookEdit is required to change settings." /></div> : null}

      <ExpandAllContext.Provider value={expandSignal}>
        <SectionDepthContext.Provider value={1}>
          <div className="sq-row-list">
            <CollapsibleSection
              title="Name"
              subtitle="A short, unique name for this Runbook."
              summary={metadata.name || 'No name provided'}
              required
              error={fieldErrors.name ?? null}
              errorLabel={metadata.name.trim() ? 'Invalid' : 'Required'}
            >
              <RunbookMetadataFields
                value={metadata}
                disabled={!canEdit || saving}
                fieldErrors={fieldErrors}
                fields={['name']}
                showFieldLabels={false}
                onChange={(next) => { setMetadata(next); clearFieldError('name') }}
              />
            </CollapsibleSection>

            <CollapsibleSection
              title="Description"
              subtitle="Describe what this Runbook automates and when operators should run it."
              summary={metadata.description || 'No description provided'}
              error={fieldErrors.description ?? null}
              errorLabel="Invalid"
            >
              <RunbookMetadataFields
                value={metadata}
                disabled={!canEdit || saving}
                fieldErrors={fieldErrors}
                fields={['description']}
                showFieldLabels={false}
                onChange={(next) => { setMetadata(next); clearFieldError('description') }}
              />
            </CollapsibleSection>

            <CollapsibleSection
              title="Tags"
              subtitle="Categorize and filter this Runbook in the project list."
              summary={metadata.tags.length ? metadata.tags.join(', ') : 'No tags'}
              error={fieldErrors.tags ?? null}
              errorLabel="Invalid"
            >
              <RunbookMetadataFields
                value={metadata}
                disabled={!canEdit || saving}
                fieldErrors={fieldErrors}
                fields={['tags']}
                showFieldLabels={false}
                onChange={(next) => { setMetadata(next); clearFieldError('tags') }}
              />
            </CollapsibleSection>

            <div onClickCapture={() => setEnvironmentsRequested(true)}>
              <CollapsibleSection
                title="Environments"
                subtitle="Restrict which environments this Runbook is allowed to run in."
                summary={scope === 'all' ? 'Run in any environment (default)' : `${allowedIds.length} selected environment(s)`}
                error={fieldErrors.scope ?? null}
                errorLabel={scope === 'specific' && !allowedIds.length ? 'Required' : 'Invalid'}
              >
                <div className="grid max-w-lg gap-3">
                  <Radio.Group
                    className="grid gap-2"
                    aria-label="Environments"
                    disabled={!canEditEnvironments || saving}
                    value={scope}
                    options={[
                      { value: 'all', label: 'Run in any environment (default)' },
                      { value: 'specific', label: 'Run in specific environments' },
                    ]}
                    onChange={(event) => { setScope(event.target.value); clearFieldError('scope') }}
                  />
                  {scope === 'specific' ? (
                    <Select
                      mode="multiple"
                      aria-label="Allowed environments"
                      placeholder="Select environments"
                      value={allowedIds}
                      options={environments.map(({ id, name }) => ({ label: name, value: id }))}
                      optionFilterProp="label"
                      loading={loadingEnvironments}
                      disabled={!canEditEnvironments || saving || Boolean(environmentError)}
                      status={fieldErrors.scope ? 'error' : undefined}
                      onChange={(ids) => { setAllowedIds(ids); clearFieldError('scope') }}
                    />
                  ) : null}
                  {fieldErrors.scope ? <Alert type="error" showIcon message={fieldErrors.scope} /> : null}
                  {environmentPermissionError ? (
                    <Alert
                      type="warning"
                      showIcon
                      message="You do not have permission to change allowed environments."
                      description={environmentPermissionError}
                    />
                  ) : null}
                  {environmentError ? (
                    <Alert
                      type="error"
                      showIcon
                      message={environmentError}
                      action={<Button size="small" onClick={() => setEnvironmentLoadAttempt((value) => value + 1)}>Retry</Button>}
                    />
                  ) : null}
                </div>
              </CollapsibleSection>
            </div>
          </div>
        </SectionDepthContext.Provider>
      </ExpandAllContext.Provider>

      {dirty && canEdit ? (
        <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] px-6 py-2.5">
          <span className="text-[13px] text-[var(--sq-text-secondary)]">You have unsaved settings changes.</span>
          <button type="button" disabled={saving} onClick={resetMetadata} className="sq-btn sq-btn-neutral sq-btn-sm">
            Discard changes
          </button>
        </div>
      ) : null}
    </div>
  )
}
