import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Alert, Button, Input, Select, Spin } from 'antd'
import { ArrowLeftOutlined } from '@ant-design/icons'
import { Link, useNavigate, useOutletContext } from 'react-router-dom'
import type { RunbookDetailOutletContext } from './RunbookDetailLayout'
import { getRunbookApiErrorDetails, getRunbookEligibleEnvironments, runRunbook } from 'pages/apis/runbook'
import { ExecutionOptionsCard, ExecutionOptionsHeader } from 'pages/project-detail/deployCreateLayout'
import { EnvironmentChip } from 'pages/project-detail/deployCreatePreview'
import { CollapsibleSection } from 'pages/project-detail/step-editors/shared/CollapsibleSection'
import { OUTLINE_BLUE_CLASS, PRIMARY_GREEN_CLASS } from './RunbookPageShell'
import { hasPublishedRunbookVersion } from './shared'

export function WorkflowHeader({ title, backTo, backLabel, actions }: {
  title: string
  backTo: string
  backLabel: string
  actions?: ReactNode
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:px-7">
      <div>
        <Link to={backTo} className="inline-flex items-center gap-2 text-sm text-squid-blue hover:underline">
          <ArrowLeftOutlined aria-hidden="true" /> {backLabel}
        </Link>
        <h2 className="mb-0 mt-2 text-lg font-semibold text-slate-900">{title}</h2>
      </div>
      {actions}
    </header>
  )
}

function WorkflowSection({ title, children }: {
  title: string
  children: ReactNode
}) {
  return (
    <section className="grid gap-3 border-b border-slate-200 px-5 py-4 sm:grid-cols-[185px_minmax(0,1fr)] sm:gap-8 sm:px-7">
      <h3 className="m-0 text-sm font-semibold text-slate-900">{title}</h3>
      <div className="max-w-2xl space-y-3 text-sm text-slate-700">{children}</div>
    </section>
  )
}

function WorkflowActions({ backTo, action, disabled, loading }: { backTo: string; action: string; disabled: boolean; loading?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <Link className={OUTLINE_BLUE_CLASS} to={backTo}>Cancel</Link>
      <button type="submit" className={PRIMARY_GREEN_CLASS} disabled={disabled || loading} aria-busy={loading}>
        {loading ? <span className="sq-btn-spinner" aria-hidden="true" /> : null}
        {action}
      </button>
    </div>
  )
}

function ProcessGate() {
  const { processState, canEdit } = useOutletContext<RunbookDetailOutletContext>()
  if (!canEdit) {
    return <Alert className="m-5" type="warning" showIcon message="RunbookEdit is required to publish a preview snapshot." />
  }
  if (processState.processLoading) return <div className="flex min-h-[160px] items-center justify-center"><Spin /></div>
  if (processState.processUnavailable) {
    return (
      <Alert className="m-5" type="error" showIcon message="Unable to load the Runbook process."
        action={<Button size="small" onClick={processState.reload}>Retry</Button>} />
    )
  }
  if (!processState.hasProcess) {
    return (
      <Alert className="m-5" type="info" showIcon message="Add at least one step before using this Runbook."
        action={<Link to="../process" className={OUTLINE_BLUE_CLASS}>Go to Process</Link>} />
    )
  }
  return null
}

export function RunbookPublishPage() {
  const { processState, preview, setPreview, canEdit } = useOutletContext<RunbookDetailOutletContext>()
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const canPublish = canEdit && processState.hasProcess && !processState.processLoading

  const publish = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canPublish) return
    const snapshotName = name.trim()
    if (!snapshotName) {
      setError('Enter a snapshot name.')
      return
    }
    const snapshot = { name: snapshotName, publishedAt: new Date().toISOString(), steps: processState.steps }
    setPreview({ ...preview, snapshot, publishedSnapshots: [snapshot, ...preview.publishedSnapshots] })
    navigate('../process', { replace: true })
  }

  return (
    <form onSubmit={publish}>
      <WorkflowHeader title="Publish Runbook" backTo="../process" backLabel="Process"
        actions={<WorkflowActions backTo="../process" action="Publish" disabled={!canPublish} />} />
      {!canPublish ? <ProcessGate /> : (
        <>
          <Alert className="mx-5 my-4 sm:mx-7" type="info" showIcon message="Publishing here saves a preview snapshot in this tab." />
          {error ? <Alert className="mx-5 my-4 sm:mx-7" type="error" showIcon message={error} /> : null}
          <WorkflowSection title="Snapshot">
            <label htmlFor="runbook-snapshot-name" className="block font-medium">Snapshot name</label>
            <Input id="runbook-snapshot-name" value={name} maxLength={100} placeholder="e.g. Backup database v1"
              onChange={(event) => { setName(event.target.value); setError('') }} />
            {preview.snapshot ? (
              <p className="text-slate-500">Replaces the current preview snapshot <strong>{preview.snapshot.name}</strong>.</p>
            ) : null}
          </WorkflowSection>
          <WorkflowSection title="Process">
            <p className="m-0">{processState.stepCount} {processState.stepCount === 1 ? 'step' : 'steps'} from the current draft</p>
            <ol className="mb-0 list-decimal space-y-1 pl-5">
              {processState.steps.map((step, index) => <li key={`${step}-${index}`}>{step}</li>)}
            </ol>
          </WorkflowSection>
        </>
      )}
    </form>
  )
}

export function RunbookRunPage() {
  const { runbook, canRun } = useOutletContext<RunbookDetailOutletContext>()
  const navigate = useNavigate()
  const [environments, setEnvironments] = useState<Array<{ id: number; name: string }>>([])
  const [environmentsLoading, setEnvironmentsLoading] = useState(true)
  const [environmentError, setEnvironmentError] = useState('')
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState<number>()
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const inFlight = useRef(false)
  const attempt = useRef<{ scope: string; key: string }>()
  const mounted = useRef(false)
  const snapshotId = runbook.publishedSnapshotId ?? runbook.publishedSnapshot?.id
  const hasPublishedVersion = hasPublishedRunbookVersion(runbook)
  const selectedEnvironment = environments.find(({ id }) => id === selectedEnvironmentId)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    if (!canRun || !snapshotId) return
    let active = true
    setEnvironmentsLoading(true)
    setEnvironmentError('')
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
  }, [canRun, snapshotId, runbook.id, runbook.projectId, runbook.spaceId, loadAttempt])

  const canSubmit = canRun && hasPublishedVersion && !environmentsLoading && !environmentError && Boolean(selectedEnvironment)

  const run = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSubmit || !selectedEnvironment || !snapshotId || inFlight.current) return

    inFlight.current = true
    setSubmitting(true)
    setError('')
    try {
      const scope = `squid:runbook-run:${runbook.id}:${snapshotId}:${selectedEnvironment.id}`
      if (attempt.current?.scope !== scope) {
        const key = sessionStorage.getItem(scope) ?? crypto.randomUUID()
        attempt.current = { scope, key }
        sessionStorage.setItem(scope, key)
      }
      const acceptedRun = await runRunbook({
        id: runbook.id,
        projectId: runbook.projectId,
        spaceId: runbook.spaceId,
        environmentId: selectedEnvironment.id,
        expectedSnapshotId: snapshotId,
        idempotencyKey: attempt.current.key,
      })
      sessionStorage.removeItem(scope)
      attempt.current = undefined
      if (!mounted.current) return
      navigate(`../runs/by-id/${acceptedRun.id}`, {
        replace: true,
        state: { runId: acceptedRun.id, environmentId: selectedEnvironment.id, environmentName: selectedEnvironment.name },
      })
    } catch (caught) {
      if (mounted.current) setError(getRunbookApiErrorDetails(caught).message)
    } finally {
      inFlight.current = false
      if (mounted.current) setSubmitting(false)
    }
  }

  return (
    <form onSubmit={run} className="space-y-4">
      <ExecutionOptionsHeader title={`Run ${runbook.name}`}
        breadcrumb={<nav aria-label="Breadcrumb" className="mb-2 flex items-center gap-1.5 text-[13px]">
          <Link to="../runs" className="text-squid-blue hover:underline">Runs</Link>
          {runbook.publishedSnapshot && <><span className="text-slate-300">/</span><span>Version {runbook.publishedSnapshot.version}</span></>}
        </nav>}
        actions={<>
          <Link to="../runs" className="sq-btn sq-btn-secondary">Cancel</Link>
          <button type="submit" className="sq-btn sq-btn-primary min-w-[96px]" disabled={!canSubmit || submitting} aria-busy={submitting || undefined}>
            {submitting && <span className="sq-btn-spinner" aria-hidden />}
            {submitting ? 'Running…' : 'Run Now'}
          </button>
        </>} />
      {!hasPublishedVersion ? (
        <Alert className="m-5 sm:m-7" type="warning" showIcon message="Publish this Runbook before it can be run." />
      ) : !canRun ? (
        <Alert className="m-5 sm:m-7" type="warning" showIcon message="RunbookRun permission is required to run this Runbook." />
      ) : (
        <>
          {error ? <Alert type="error" showIcon message={error} /> : null}
          <ExecutionOptionsCard>
            <CollapsibleSection title="Environment" subtitle="Select an environment to run this Runbook in"
              summary={selectedEnvironment ? <EnvironmentChip name={selectedEnvironment.name} /> : 'No environment selected'} defaultOpen>
              {environmentsLoading ? <Spin size="small" /> : environmentError ? (
                <Alert type="error" showIcon message={environmentError}
                  action={<Button size="small" onClick={() => setLoadAttempt((value) => value + 1)}>Retry</Button>} />
              ) : environments.length ? (
                <Select className="w-full" showSearch allowClear optionFilterProp="label"
                  aria-label="Environment" placeholder="Select an eligible environment"
                  options={environments.map(({ id, name }) => ({ value: id, label: name }))}
                  value={selectedEnvironmentId} disabled={submitting}
                  onChange={(id) => { setSelectedEnvironmentId(id); setError('') }} />
              ) : <p className="m-0 text-slate-500">No eligible environments are available for the published version.</p>}
            </CollapsibleSection>
          </ExecutionOptionsCard>
        </>
      )}
    </form>
  )
}
