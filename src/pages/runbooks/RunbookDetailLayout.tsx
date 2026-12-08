import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Input, Modal, Spin } from 'antd'
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom'
import PageContainer from 'components/PageContainer'
import type { ProjectDto } from 'pages/apis/project'
import { copyRunbook, deleteRunbook, getRunbook, getRunbookApiErrorDetails, type RunbookDto, type RunbookPublishedSnapshotDto } from 'pages/apis/runbook'
import RunbookPageShell, { PRIMARY_GREEN_CLASS, RunbookPermissionsNotice, type RunbookTab } from './RunbookPageShell'
import RunbookPublishAction from './RunbookPublishAction'
import { buildRunbookPath, buildRunbookProcessPath, buildRunbooksPath, hasPublishedRunbookVersion, isRunbookPermissionError, parsePositiveId, RUNBOOK_NAME_MAX_LENGTH } from './shared'
import { useProjectRunbookContext } from './useProjectRunbookContext'
import { useRunbookProcessState, type RunbookProcessState } from './useRunbookProcessState'
import { useRunbookAccess } from './useRunbookAccess'

export type RunbookDetailOutletContext = {
  runbook: RunbookDto
  project: ProjectDto
  setRunbook: (runbook: RunbookDto, snapshotIdAtSave?: number | null) => void
  reloadRunbook: () => Promise<void>
  canEdit: boolean
  canRun: boolean
  permissionsKnown: boolean
  processState: RunbookProcessState
  onEditDenied: (message: string) => void
  registerSettingsActions: (actions: RunbookSettingsActions | null) => void
}

function defaultCopyName(name: string) {
  const suffix = ' copy'
  return name.slice(0, RUNBOOK_NAME_MAX_LENGTH - suffix.length).trimEnd() + suffix
}

export type RunbookSettingsActions = {
  dirty: boolean
  saving: boolean
  save: () => Promise<void>
}

const TAB_PATHS: Record<RunbookTab, string> = {
  overview: '',
  runs: 'runs',
  process: 'process',
  settings: 'settings',
}

function resolveTab(section: string | undefined): RunbookTab {
  if (section === 'run' || section === 'runs') return 'runs'
  if (section === 'process') return 'process'
  if (section === 'settings') return 'settings'
  return 'overview'
}

export default function RunbookDetailLayout() {
  const { runbookId: routeRunbookId } = useParams<{ runbookId: string }>()
  const runbookId = parsePositiveId(routeRunbookId)
  const { spaceId, projectName, project, loading: projectLoading, error: projectError } = useProjectRunbookContext()
  if (projectLoading) {
    return <PageContainer><div className="flex min-h-[420px] items-center justify-center"><Spin /></div></PageContainer>
  }
  if (projectError || !project) {
    return <PageContainer><Alert type="error" showIcon message={projectError ?? 'Project not found.'} /></PageContainer>
  }
  if (!runbookId) {
    return <PageContainer><Alert type="error" showIcon message="Invalid Runbook identifier." /></PageContainer>
  }
  return <RunbookDetail key={`${project.spaceId}:${project.id}:${runbookId}`} {...{ spaceId, projectName, project, runbookId }} />
}

function RunbookDetail({ spaceId, projectName, project, runbookId }: {
  spaceId: string; projectName?: string; project: ProjectDto; runbookId: number
}) {
  const location = useLocation()
  const navigate = useNavigate()
  const access = useRunbookAccess()
  const { canPublish, canRun, known: permissionsKnown } = access
  const [runbook, setRunbookState] = useState<RunbookDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [viewDenied, setViewDenied] = useState(false)
  const [editDenied, setEditDenied] = useState(false)
  const [operationError, setOperationError] = useState<string | null>(null)
  const canEdit = access.canEdit && !editDenied
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteConfirmation, setDeleteConfirmation] = useState('')
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [copyOpen, setCopyOpen] = useState(false)
  const [copyName, setCopyName] = useState('')
  const [copyError, setCopyError] = useState<string | null>(null)
  const [copying, setCopying] = useState(false)
  const [settingsActions, setSettingsActions] = useState<RunbookSettingsActions | null>(null)
  const published = runbook != null && hasPublishedRunbookVersion(runbook)
  const [, section, subPage] = location.pathname.match(/\/operations\/runbooks\/\d+(?:\/([^/]+))?(?:\/([^/]+))?/) ?? []
  const activeTab = resolveTab(section)
  const isWorkflowPage = section === 'run' || section === 'audit' || (section === 'runs' && Boolean(subPage))
  const usesTaskLayout = section === 'run' || section === 'runs' && subPage != null
  const historyMode = !isWorkflowPage && (activeTab === 'overview' || activeTab === 'runs') ? activeTab : null
  const historyPage = parsePositiveId(new URLSearchParams(location.search).get('page') ?? undefined) ?? 1
  const processState = useRunbookProcessState(project.id, runbook, historyMode, historyPage)

  useEffect(() => {
    if (!canEdit || !runbook || !(location.state as { openCopy?: boolean } | null)?.openCopy) return
    setCopyName(defaultCopyName(runbook.name))
    setCopyError(null)
    setCopyOpen(true)
    navigate(location.pathname, { replace: true, state: null })
  }, [canEdit, location.pathname, location.state, navigate, runbook])

  const reloadRunbook = useCallback(async () => {
    const loaded = await getRunbook(runbookId, project.id, project.spaceId)
    if (loaded.id !== runbookId || loaded.projectId !== project.id || loaded.spaceId !== project.spaceId) {
      throw new Error('This Runbook is not available in the current project.')
    }
    setRunbookState(loaded)
  }, [project.id, project.spaceId, runbookId])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    setViewDenied(false)
    try {
      await reloadRunbook()
    } catch (caught) {
      setRunbookState(null)
      const details = getRunbookApiErrorDetails(caught)
      setViewDenied(isRunbookPermissionError(details))
      setError(details.message)
    } finally {
      setLoading(false)
    }
  }, [reloadRunbook])

  useEffect(() => {
    void load()
  }, [load])

  const setRunbook = useCallback((next: RunbookDto, snapshotIdAtSave?: number | null) => {
    setRunbookState((current) => {
      if (current?.id !== next.id) return current

      const currentSnapshotId = current.publishedSnapshotId ?? current.publishedSnapshot?.id ?? null
      const responseSnapshotId = next.publishedSnapshotId !== undefined
        ? next.publishedSnapshotId
        : next.publishedSnapshot?.id ?? currentSnapshotId
      // A publication can finish after the settings request starts but before its response arrives.
      const snapshotChangedWhileSaving = snapshotIdAtSave !== undefined && currentSnapshotId !== snapshotIdAtSave
      const responseHasStaleSnapshot = snapshotChangedWhileSaving && (responseSnapshotId === snapshotIdAtSave
        || (currentSnapshotId !== null && currentSnapshotId > (responseSnapshotId ?? 0)))
      const publishedSnapshotId = responseHasStaleSnapshot ? currentSnapshotId : responseSnapshotId
      const publishedSnapshot = next.publishedSnapshot?.id === publishedSnapshotId
        ? next.publishedSnapshot
        : current.publishedSnapshot?.id === publishedSnapshotId
          ? current.publishedSnapshot
          : publishedSnapshotId === null ? null : undefined

      return { ...next, publishedSnapshotId, publishedSnapshot }
    })
    setError(null)
  }, [])

  const recordPublication = useCallback((snapshot: RunbookPublishedSnapshotDto) => {
    setRunbookState((current) => current?.id === snapshot.runbookId
      ? { ...current, publishedSnapshotId: snapshot.id, publishedSnapshot: snapshot }
      : current)
  }, [])

  const registerSettingsActions = useCallback((actions: RunbookSettingsActions | null) => {
    setSettingsActions(actions)
  }, [])

  const onEditDenied = useCallback((message: string) => {
    setEditDenied(true)
    setOperationError(message)
  }, [])

  useEffect(() => {
    if (activeTab !== 'settings') setSettingsActions(null)
  }, [activeTab])

  const confirmDelete = async () => {
    if (!canEdit || !runbook || published || deleting || deleteConfirmation !== runbook.name) return
    setDeleting(true)
    setDeleteError(null)
    try {
      await deleteRunbook({ id: runbook.id, projectId: project.id, spaceId: project.spaceId })
      navigate(buildRunbooksPath(spaceId, projectName ?? ''), { replace: true })
    } catch (caught) {
      const details = getRunbookApiErrorDetails(caught)
      if (details.status === 403) {
        onEditDenied(details.message)
        setDeleteOpen(false)
      } else {
        setDeleteError(details.message)
      }
    } finally {
      setDeleting(false)
    }
  }

  const confirmCopy = async () => {
    if (!canEdit || !project || !runbook || copying || !copyName.trim()) return
    setCopying(true)
    setCopyError(null)
    try {
      const copied = await copyRunbook({
        sourceRunbookId: runbook.id,
        projectId: project.id,
        spaceId: project.spaceId,
        name: copyName,
      })
      setCopyOpen(false)
      navigate(buildRunbookPath(spaceId, projectName ?? '', copied.id))
    } catch (caught) {
      const details = getRunbookApiErrorDetails(caught)
      if (details.status === 403) {
        onEditDenied(details.message)
        setCopyOpen(false)
      } else {
        setCopyError(details.message)
      }
    } finally {
      setCopying(false)
    }
  }

  const outletContext: RunbookDetailOutletContext | null = runbook
    ? { runbook, project, setRunbook, reloadRunbook, canEdit, canRun, permissionsKnown, processState, onEditDenied, registerSettingsActions }
    : null

  if (loading) {
    return <PageContainer><div className="flex min-h-[420px] items-center justify-center"><Spin /></div></PageContainer>
  }

  if (viewDenied) {
    return <PageContainer><Alert type="warning" showIcon message="RunbookView is required to view this Runbook." /></PageContainer>
  }

  if (error || !runbook) {
    return (
      <PageContainer>
        <Alert
          type="error"
          showIcon
          message="Failed to load Runbook."
          description={error}
          action={<Button size="small" onClick={() => void load()}>Retry</Button>}
        />
      </PageContainer>
    )
  }

  const content = <>
    {operationError ? <div className="p-4"><Alert type="warning" showIcon
      message="You do not have permission to edit this Runbook." description={operationError} /></div> : null}
    {!permissionsKnown ? <div className="p-4"><RunbookPermissionsNotice {...access} /></div> : null}
    {activeTab === 'process' && permissionsKnown && !canEdit ? (
      <div className="p-4"><Alert type="warning" showIcon message="RunbookEdit is required to change process steps." /></div>
    ) : null}
    <Outlet key={runbook.id} context={outletContext} />
  </>
  if (usesTaskLayout) return <PageContainer className="h-full min-h-0 overflow-y-auto">{content}</PageContainer>

  const basePath = buildRunbookPath(spaceId, projectName ?? '', runbook.id)
  const processPath = buildRunbookProcessPath(spaceId, projectName ?? '', runbook.id)
  const showWorkflowActions = !isWorkflowPage && !subPage && activeTab !== 'settings'
  const publishAction = showWorkflowActions && (!permissionsKnown || canPublish)
    ? <RunbookPublishAction key={runbook.id} runbook={runbook} disabled={!canPublish} onPublished={recordPublication} />
    : null
  const runAction = showWorkflowActions && (!permissionsKnown || canRun) && hasPublishedRunbookVersion(runbook)
    ? (canRun ? <Link to={`${basePath}/run`} className={PRIMARY_GREEN_CLASS}>Run Now</Link>
      : <button type="button" className={PRIMARY_GREEN_CLASS} disabled>Run Now</button>) : null
  const primaryActions = activeTab === 'settings' && (!permissionsKnown || canEdit) ? (
    <button
      type="button"
      className={PRIMARY_GREEN_CLASS}
      disabled={!canEdit || !settingsActions?.dirty || settingsActions.saving}
      aria-busy={settingsActions?.saving}
      onClick={() => void settingsActions?.save()}
    >
      {settingsActions?.saving ? <span className="sq-btn-spinner" aria-hidden="true" /> : null}
      Save
    </button>
  ) : showWorkflowActions && activeTab !== 'process' && (!permissionsKnown || canEdit) && !runAction
    && !processState.hasProcess && !processState.processLoading && !processState.processUnavailable ? (
    canEdit ? <Link to={processPath} className={PRIMARY_GREEN_CLASS}>Define your Runbook Process</Link>
      : <button type="button" className={PRIMARY_GREEN_CLASS} disabled>Define your Runbook Process</button>
  ) : undefined

  return (
    <PageContainer className="!flex !h-full !min-h-0 !max-w-[1680px] !flex-col !py-4">
      <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-card">
        <RunbookPageShell
          runbook={runbook}
          spaceId={spaceId}
          projectName={projectName ?? ''}
          activeTab={activeTab}
          defaultAction={null}
          renderShell={false}
          actions={<>{publishAction}{primaryActions}{runAction}</>}
          menuItems={!permissionsKnown || canEdit ? [
            { key: 'clone', label: 'Clone', disabled: !canEdit },
            { key: 'audit', label: 'Audit Trail' },
            { type: 'divider' },
            { key: 'delete', label: published ? 'Delete unavailable (published Runbook)' : 'Delete Runbook', danger: true, disabled: !canEdit || published },
          ] : [
            { key: 'audit', label: 'Audit Trail' },
          ]}
          onMenuClick={(key) => {
            if (key === 'clone') {
              if (!canEdit) return
              setCopyName(defaultCopyName(runbook.name))
              setCopyError(null)
              setCopyOpen(true)
              return
            }
            if (key === 'audit') {
              navigate(`${basePath}/audit`)
              return
            }
            if (key === 'delete') {
              if (!canEdit || published) return
              setDeleteConfirmation('')
              setDeleteError(null)
              setDeleteOpen(true)
            }
          }}
        >
          {content}
        </RunbookPageShell>
      </div>

      <Modal
        open={deleteOpen}
        title={`Delete ${runbook.name}?`}
        okText="Delete"
        okButtonProps={{ danger: true, disabled: !canEdit || published || deleteConfirmation !== runbook.name, loading: deleting }}
        onOk={() => void confirmDelete()}
        onCancel={() => !deleting && setDeleteOpen(false)}
        centered
      >
        <Alert
          className="mb-4"
          type="error"
          showIcon
          message="This is a destructive action"
          description="The Runbook and its owned draft process will be permanently deleted."
        />
        <label className="mb-2 block text-sm text-slate-700">
          Type <strong>{runbook.name}</strong> to confirm.
        </label>
        <Input aria-label="Confirm Runbook name" value={deleteConfirmation} onChange={(event) => setDeleteConfirmation(event.target.value)} autoFocus />
        {deleteError ? <Alert className="mt-3" type="error" showIcon message={deleteError} /> : null}
      </Modal>

      <Modal
        open={copyOpen}
        title="Copy Runbook"
        okText="Copy"
        confirmLoading={copying}
        okButtonProps={{ 'aria-label': 'Copy', disabled: !canEdit || !copyName.trim() }}
        onOk={() => void confirmCopy()}
        onCancel={() => !copying && setCopyOpen(false)}
        centered
      >
        <label className="mb-2 block text-sm font-medium text-slate-700">Name</label>
        <Input aria-label="Runbook copy name" value={copyName} maxLength={RUNBOOK_NAME_MAX_LENGTH}
          onChange={(event) => { setCopyName(event.target.value); setCopyError(null) }} autoFocus />
        {copyError ? <Alert className="mt-3" type="error" showIcon message={copyError} /> : null}
      </Modal>
    </PageContainer>
  )
}

export { TAB_PATHS }
