import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import { Alert, Button, Popconfirm, Select, Spin } from 'antd'
import { Link, useNavigate, useOutletContext } from 'react-router-dom'
import type { RunbookDetailOutletContext } from './RunbookDetailLayout'
import { getRunbookApiErrorDetails, getRunbookEligibleEnvironments, runRunbook, type RunRunbookCommand } from 'pages/apis/runbook'
import { ExecutionOptionsCard, ExecutionOptionsHeader } from 'pages/project-detail/deployCreateLayout'
import { EnvironmentChip } from 'pages/project-detail/deployCreatePreview'
import { CollapsibleSection } from 'pages/project-detail/step-editors/shared/CollapsibleSection'
import { getAuthToken, getAuthUser } from 'utils/auth'
import { ApiError } from 'utils/request'
import { hasPublishedRunbookVersion } from './shared'

type PendingRun = {
  command: RunRunbookCommand & { expectedSnapshotId: number; idempotencyKey: string }
  snapshotVersion?: number
  environmentName: string
}

function getRunUserId() {
  const id = getAuthToken() ? getAuthUser()?.id : undefined
  return id && Number.isSafeInteger(id) && id > 0 ? id : null
}

function subscribeToSessionChanges(notify: () => void) {
  window.addEventListener('storage', notify)
  return () => window.removeEventListener('storage', notify)
}

function readPendingRuns(prefix: string, spaceId: number, projectId: number, runbookId: number): PendingRun[] | null {
  const pending: PendingRun[] = []
  try {
    const storage = window.sessionStorage
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index)
      if (!key?.startsWith(prefix)) continue
      const stored = storage.getItem(key)
      try {
        const record = JSON.parse(stored ?? 'null') as PendingRun | null
        const command = record?.command
        if (record && command && command.spaceId === spaceId && command.projectId === projectId && command.id === runbookId
          && Number.isSafeInteger(command.environmentId) && command.environmentId > 0
          && Number.isSafeInteger(command.expectedSnapshotId) && command.expectedSnapshotId > 0
          && typeof command.idempotencyKey === 'string' && key === prefix + command.idempotencyKey
          && typeof record.environmentName === 'string') {
          pending.push(record)
        }
      } catch {
        // Ignore malformed records.
      }
    }
  } catch {
    return null
  }
  return pending
}

function readFailedRunId(error: unknown): number | null {
  const raw = error instanceof ApiError
    ? error.raw
    : (error as { response?: { data?: unknown }; raw?: unknown } | null)?.response?.data
      ?? (error as { raw?: unknown } | null)?.raw
  if (!raw || typeof raw !== 'object') return null
  const data = (raw as { data?: unknown }).data
  if (!data || typeof data !== 'object') return null
  const id = (data as { id?: unknown }).id
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : null
}

function createRunKey() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

export function RunbookRunPage() {
  const userId = useSyncExternalStore(subscribeToSessionChanges, getRunUserId)
  const { runbook } = useOutletContext<RunbookDetailOutletContext>()
  const prefix = `squid:runbook-run:v3:${userId}:${runbook.spaceId}:${runbook.projectId}:${runbook.id}:`
  return <RunbookRunForm key={prefix} userId={userId} storagePrefix={prefix} />
}

function RunbookRunForm({ userId, storagePrefix }: { userId: number | null; storagePrefix: string }) {
  const { runbook, canRun, reloadRunbook, permissionsKnown, processState } = useOutletContext<RunbookDetailOutletContext>()
  const navigate = useNavigate()
  const [environments, setEnvironments] = useState<Array<{ id: number; name: string }>>([])
  const [environmentsLoading, setEnvironmentsLoading] = useState(true)
  const [environmentError, setEnvironmentError] = useState('')
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState<number>()
  const [deniedEnvironments, setDeniedEnvironments] = useState<number[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const inFlight = useRef(false)
  const [storedRuns, setStoredRuns] = useState(() => userId == null
    ? [] : readPendingRuns(storagePrefix, runbook.spaceId, runbook.projectId, runbook.id))
  const [storageWriteFailed, setStorageWriteFailed] = useState(false)
  const [blockedSnapshotId, setBlockedSnapshotId] = useState<number>()
  const [refreshingVersion, setRefreshingVersion] = useState(false)
  const mounted = useRef(false)
  const snapshotId = runbook.publishedSnapshotId ?? runbook.publishedSnapshot?.id
  const hasPublishedVersion = hasPublishedRunbookVersion(runbook)
  const selectedEnvironment = environments.find(({ id }) => id === selectedEnvironmentId)
  const pendingRuns = storedRuns ?? []
  const hasPendingRuns = pendingRuns.length > 0
  const storageUnavailable = storedRuns == null || storageWriteFailed
  const snapshotChanged = blockedSnapshotId != null && blockedSnapshotId === snapshotId

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    if (userId == null || !canRun || !snapshotId) return
    let active = true
    setEnvironmentsLoading(true)
    setEnvironmentError('')
    setDeniedEnvironments([])
    setSelectedEnvironmentId(undefined)
    void getRunbookEligibleEnvironments(runbook.id, runbook.projectId, runbook.spaceId)
      .then((response) => {
        if (!active) return
        setEnvironments(response.environments ?? [])
      })
      .catch((caught) => {
        if (active) setEnvironmentError(getRunbookApiErrorDetails(caught).message)
      })
      .finally(() => {
        if (active) setEnvironmentsLoading(false)
      })

    return () => { active = false }
  }, [canRun, snapshotId, runbook.id, runbook.projectId, runbook.spaceId, loadAttempt, userId])

  const canSubmit = userId != null && canRun && hasPublishedVersion && !storageUnavailable && !snapshotChanged && !refreshingVersion
    && !environmentsLoading && !environmentError && selectedEnvironment != null && !deniedEnvironments.includes(selectedEnvironment.id)

  const remember = (record: PendingRun) => {
    const key = storagePrefix + record.command.idempotencyKey
    const serialized = JSON.stringify(record)
    try {
      const storage = window.sessionStorage
      storage.setItem(key, serialized)
      if (storage.getItem(key) !== serialized) return false
    } catch {
      return false
    }
    setStoredRuns((current) => [...(current ?? []), record])
    return true
  }

  const forget = (key: string) => {
    if (mounted.current) setStoredRuns((current) => current?.filter(({ command }) => command.idempotencyKey !== key) ?? null)
    try {
      sessionStorage.removeItem(storagePrefix + key)
    } catch {
      // Any record left in storage still has its original idempotency key.
    }
  }

  const submit = async (record: PendingRun, retry: boolean) => {
    if (!canRun || inFlight.current || userId == null || getRunUserId() !== userId) return

    inFlight.current = true
    setSubmitting(true)
    setError('')
    const { command, environmentName } = record
    try {
      if (!retry && !remember(record)) {
        setStorageWriteFailed(true)
        return
      }
      const acceptedRun = await runRunbook(command)
      forget(command.idempotencyKey)
      if (!mounted.current || getRunUserId() !== userId) return
      processState.reload()
      navigate(`../runs/by-id/${acceptedRun.id}`, {
        replace: true,
        state: { runId: acceptedRun.id, environmentId: command.environmentId, environmentName },
      })
    } catch (caught) {
      const details = getRunbookApiErrorDetails(caught)
      const httpStatus = caught instanceof ApiError
        ? (caught.status ?? caught.code)
        : (caught as { response?: { status?: number } } | null)?.response?.status
      const failedRunId = (httpStatus === 503 || details.status === 503) ? readFailedRunId(caught) : null
      if (failedRunId != null) {
        forget(command.idempotencyKey)
        if (!mounted.current || getRunUserId() !== userId) return
        processState.reload()
        navigate(`../runs/by-id/${failedRunId}`, {
          replace: true,
          state: { runId: failedRunId, environmentId: command.environmentId, environmentName },
        })
        return
      }
      const conflict = details.validationCode === 'runbook.snapshot_changed'
      const status = caught instanceof ApiError
        ? caught.code
        : (caught as { response?: { status?: number } } | null)?.response?.status
      // A rejected retry may have failed authorization before the server checked the original key.
      if (conflict || (!retry && status != null && status >= 400 && status < 500 && status !== 408)) {
        forget(command.idempotencyKey)
      }
      if (mounted.current && getRunUserId() === userId) {
        if (conflict && command.expectedSnapshotId === snapshotId) setBlockedSnapshotId(snapshotId)
        if (details.status === 403) {
          setDeniedEnvironments((ids) => ids.includes(command.environmentId) ? ids : [...ids, command.environmentId])
        }
        setError(details.message)
      }
    } finally {
      inFlight.current = false
      if (mounted.current) setSubmitting(false)
    }
  }

  const startRun = () => {
    if (!canSubmit || !selectedEnvironment || !snapshotId || inFlight.current) return
    try {
      void submit({
        command: {
          id: runbook.id,
          projectId: runbook.projectId,
          spaceId: runbook.spaceId,
          environmentId: selectedEnvironment.id,
          expectedSnapshotId: snapshotId,
          idempotencyKey: createRunKey(),
        },
        snapshotVersion: runbook.publishedSnapshot?.id === snapshotId ? runbook.publishedSnapshot.version : undefined,
        environmentName: selectedEnvironment.name,
      }, false)
    } catch (caught) {
      setError(getRunbookApiErrorDetails(caught).message)
    }
  }

  const run = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!hasPendingRuns) startRun()
  }

  const refreshVersion = async () => {
    setRefreshingVersion(true)
    setSelectedEnvironmentId(undefined)
    try {
      await reloadRunbook()
    } catch (caught) {
      if (mounted.current) setError(getRunbookApiErrorDetails(caught).message)
      return
    } finally {
      if (mounted.current) setRefreshingVersion(false)
    }
    if (mounted.current) setError('')
  }

  return (
    <form onSubmit={run} className="sq-page-enter mx-auto max-w-[960px] space-y-4 px-6 py-5">
      <ExecutionOptionsHeader title={`Run ${runbook.name}`}
        breadcrumb={<nav aria-label="Breadcrumb" className="mb-2 flex items-center gap-1.5 text-[13px]">
          <Link to="../runs" className="text-[var(--sq-accent-text)] hover:underline">Runs</Link>
          {runbook.publishedSnapshot && <><span className="text-[var(--sq-text-quaternary)]">/</span><span className="text-[var(--sq-text-tertiary)]">Version {runbook.publishedSnapshot.version}</span></>}
        </nav>}
        actions={<>
          <Link to="../runs" className="sq-btn sq-btn-neutral">Cancel</Link>
          <Popconfirm disabled={!canSubmit || !hasPendingRuns || submitting} title="Start a new run?"
            description="An earlier request may already have started a run."
            okText="Start new run" onConfirm={startRun}>
            <button type={hasPendingRuns ? 'button' : 'submit'} className="sq-btn sq-btn-primary min-w-[96px]"
              disabled={!canSubmit || submitting} aria-busy={submitting || undefined}>
              {submitting && <span className="sq-btn-spinner" aria-hidden />}
              {submitting ? 'Running…' : 'Run Now'}
            </button>
          </Popconfirm>
        </>} />
      {userId == null ? (
        <Alert type="warning" showIcon message="Sign in again to run this Runbook." />
      ) : !hasPublishedVersion ? (
        <Alert type="warning" showIcon message="Publish this Runbook before it can be run." />
      ) : !canRun ? (
        permissionsKnown ? <Alert type="warning" showIcon message="RunbookRun permission is required to run this Runbook." /> : null
      ) : (
        <>
          {storageUnavailable ? <Alert type="warning" showIcon
            message="New runs are disabled because browser session storage is unavailable."
            description="Check run history for earlier submissions. Restore session storage and reload this page to start a new run."
            action={<Link to="../runs">View run history</Link>} /> : null}
          {snapshotChanged ? (
            <Alert type="warning" showIcon message="Refresh the published version before running again." description={error}
              action={<Button size="small" htmlType="button" loading={refreshingVersion} onClick={() => void refreshVersion()}>Refresh published version</Button>} />
          ) : error ? <Alert type="error" showIcon message={error} /> : null}
          {!submitting && pendingRuns.map((record) => (
            <Alert key={record.command.idempotencyKey} type="warning" showIcon
              message="A previous run request may already have been accepted."
              description={`${record.snapshotVersion == null ? `Snapshot #${record.command.expectedSnapshotId}` : `Version ${record.snapshotVersion}`} · ${record.environmentName}`}
              action={<Button size="small" htmlType="button"
                onClick={() => void submit(record, true)}>Retry submission</Button>} />
          ))}
          <ExecutionOptionsCard>
            <CollapsibleSection title="Environment" subtitle="Select an environment to run this Runbook in"
              summary={selectedEnvironment ? <EnvironmentChip name={selectedEnvironment.name} /> : 'No environment selected'} defaultOpen>
              {environmentsLoading ? <Spin size="small" /> : environmentError ? (
                <Alert type="error" showIcon message={environmentError}
                  action={<Button size="small" onClick={() => setLoadAttempt((value) => value + 1)}>Retry</Button>} />
              ) : environments.length ? (
                <Select className="w-full" showSearch allowClear optionFilterProp="label"
                  aria-label="Environment" placeholder="Select an eligible environment"
                  options={environments.map(({ id, name }) => ({ value: id, label: name, disabled: deniedEnvironments.includes(id) }))}
                  value={selectedEnvironmentId} disabled={submitting || snapshotChanged || refreshingVersion}
                  onChange={(id) => { setSelectedEnvironmentId(id); setError('') }} />
              ) : <p className="m-0 text-[var(--sq-text-tertiary)]">No eligible environments are available for the published version.</p>}
            </CollapsibleSection>
          </ExecutionOptionsCard>
        </>
      )}
    </form>
  )
}
