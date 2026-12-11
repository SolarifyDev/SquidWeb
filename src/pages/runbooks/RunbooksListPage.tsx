import { useEffect, useState } from 'react'
import { Alert, Button, Select, Spin } from 'antd'
import { BookOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons'
import { Link, useNavigate } from 'react-router-dom'
import PageContainer from 'components/PageContainer'
import { EmptyState, ListPagination, ListRows, ListSearch, ListSkeleton, ResourceRow, RowMenu, StatusChip } from 'components/listPage/ListPage'
import { DEFAULT_PAGE_SIZE, clampPage, matchesQuery, pageSlice } from 'components/listPage/listModel'
import { ProjectPageHeader } from 'pages/project-detail/ProjectPageHeader'
import type { ProjectDto } from 'pages/apis/project'
import { getAllRunbooks, getRunbookApiErrorDetails, type RunbookApiErrorDetails, type RunbookDto } from 'pages/apis/runbook'
import { RunbookPermissionsNotice } from './RunbookPageShell'
import { buildRunbookPath, buildRunbooksPath, hasPublishedRunbookVersion, isRunbookPermissionError } from './shared'
import { useProjectRunbookContext } from './useProjectRunbookContext'
import { useRunbookAccess } from './useRunbookAccess'

export default function RunbooksListPage() {
  const { spaceId, projectName, project, loading: projectLoading, error: projectError } = useProjectRunbookContext()
  if (projectLoading) {
    return <PageContainer><div className="flex min-h-[320px] items-center justify-center"><Spin /></div></PageContainer>
  }
  if (projectError || !project) {
    return <PageContainer><Alert type="error" showIcon message={projectError ?? 'Project not found.'} /></PageContainer>
  }
  return <ProjectRunbooksList key={`${project.spaceId}:${project.id}`} spaceId={spaceId} projectName={projectName ?? ''} project={project} />
}

function ProjectRunbooksList({ spaceId, projectName, project }: { spaceId: string; projectName: string; project: ProjectDto }) {
  const navigate = useNavigate()
  const { id: projectId, spaceId: projectSpaceId } = project
  const access = useRunbookAccess()
  const [result, setResult] = useState<{ runbooks: RunbookDto[] } | { error: RunbookApiErrorDetails }>()
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [keyword, setKeyword] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [page, setPage] = useState(1)
  const basePath = buildRunbooksPath(spaceId, projectName)
  const mayLoad = !access.loading && (!access.known || access.canView)

  useEffect(() => {
    setResult(undefined)
    if (!mayLoad) return

    // The scoped list request also verifies read access if the permission lookup failed.
    const controller = new AbortController()
    void getAllRunbooks(projectId, projectSpaceId, controller.signal)
      .then((runbooks) => { if (!controller.signal.aborted) setResult({ runbooks }) })
      .catch((caught) => { if (!controller.signal.aborted) setResult({ error: getRunbookApiErrorDetails(caught) }) })
    return () => controller.abort()
  }, [loadAttempt, mayLoad, projectId, projectSpaceId])

  const runbooks = mayLoad && result && 'runbooks' in result ? result.runbooks : []
  const loadError = mayLoad && result && 'error' in result ? result.error : undefined
  const accessDenied = (access.known && !access.canView) || (loadError && isRunbookPermissionError(loadError))
  const listReady = mayLoad && result != null && !loadError
  const hasRunbooks = runbooks.length > 0
  const tagOptions = [...new Set(runbooks.flatMap((runbook) => runbook.tags ?? []))]
    .sort((a, b) => a.localeCompare(b)).map((tag) => ({ label: tag, value: tag }))
  const filteredRunbooks = runbooks.filter((runbook) =>
    matchesQuery(keyword, runbook.name, runbook.description, ...(runbook.tags ?? []))
    && tags.every((tag) => runbook.tags?.includes(tag)),
  )
  const currentPage = clampPage(page, filteredRunbooks.length, DEFAULT_PAGE_SIZE)
  const visibleRunbooks = pageSlice(filteredRunbooks, currentPage, DEFAULT_PAGE_SIZE)

  const addRunbook = (
    <button type="button" className="sq-btn sq-btn-primary" disabled={!listReady || !access.canEdit}
      onClick={() => navigate(`${basePath}/create`)}>
      <PlusOutlined aria-hidden /> Add Runbook
    </button>
  )

  const toolbar = listReady && hasRunbooks ? (
    <>
      <ListSearch value={keyword} onChange={(value) => { setKeyword(value); setPage(1) }} placeholder="Search runbooks…" label="Search Runbooks" />
      {tagOptions.length ? (
        <Select
          mode="multiple"
          allowClear
          aria-label="Filter Runbooks by tags"
          placeholder="Filter by tags…"
          value={tags}
          onChange={(value) => { setTags(value); setPage(1) }}
          options={tagOptions}
          className="w-full sm:max-w-[260px]"
        />
      ) : null}
    </>
  ) : undefined

  const renderBody = () => {
    if (accessDenied) {
      return (
        <div className="px-6 py-4">
          <Alert
            type="warning"
            showIcon
            message="RunbookView is required to view Runbooks in this project."
          />
        </div>
      )
    }

    if (loadError) {
      return (
        <div className="px-6 py-4">
          <Alert
            type="error"
            showIcon
            message="Failed to load Runbooks."
            description={loadError.message}
            action={<Button size="small" onClick={() => setLoadAttempt((value) => value + 1)}>Retry</Button>}
          />
        </div>
      )
    }

    if (!listReady) return <ListSkeleton />
    if (!hasRunbooks) {
      return (
        <EmptyState
          icon={<BookOutlined />}
          title="No Runbooks yet"
          description="Create a Runbook to define the steps for a recurring operation."
          action={addRunbook}
        />
      )
    }

    if (!visibleRunbooks.length) {
      return (
        <EmptyState
          icon={<SearchOutlined />}
          title="No Runbooks match these filters"
          action={
            <button type="button" className="sq-btn sq-btn-secondary" onClick={() => { setKeyword(''); setTags([]); setPage(1) }}>
              Clear filters
            </button>
          }
        />
      )
    }

    return (
      <ListRows>
        {visibleRunbooks.map((runbook) => {
          const path = buildRunbookPath(spaceId, projectName, runbook.id)
          const published = hasPublishedRunbookVersion(runbook)
          return (
            <ResourceRow
              key={runbook.id}
              icon={<BookOutlined />}
              title={<Link to={path} className="hover:underline">{runbook.name}</Link>}
              description={runbook.description}
              badges={runbook.tags?.map((tag) => <StatusChip key={tag} tone="neutral" dot={false}>{tag}</StatusChip>)}
              meta={<StatusChip tone={published ? 'success' : 'neutral'}>{published ? 'Published' : 'Unpublished'}</StatusChip>}
              actions={
                <>
                  {(!access.known || access.canRun) && published ? (
                    <button type="button" className="sq-btn sq-btn-secondary sq-btn-sm" disabled={!access.canRun} onClick={() => navigate(`${path}/run`)}>
                      Run Now
                    </button>
                  ) : null}
                  <RowMenu label={`Actions for ${runbook.name}`} items={[
                    { key: 'clone', label: 'Clone', disabled: !access.canEdit, onClick: () => navigate(path, { state: { openCopy: true } }) },
                    { key: 'audit', label: 'Audit Trail', onClick: () => navigate(`${path}/audit`) },
                  ]} />
                </>
              }
            />
          )
        })}
      </ListRows>
    )
  }

  return (
    <div className="sq-page-enter min-h-full">
      <ProjectPageHeader
        title="Runbooks"
        description="Automate routine operations in this project."
        actions={!accessDenied && (!listReady || hasRunbooks) ? addRunbook : undefined}
      />
      {!access.known ? (
        <div className="px-6 py-3">
          <RunbookPermissionsNotice {...access} />
        </div>
      ) : null}
      {toolbar ? <div className="flex flex-wrap items-center gap-3 border-b border-[var(--sq-border-hairline)] bg-[var(--sq-bg-hover)] px-6 py-3">{toolbar}</div> : null}
      {renderBody()}
      {listReady && <ListPagination page={currentPage} pageSize={DEFAULT_PAGE_SIZE} total={filteredRunbooks.length} onChange={setPage} />}
    </div>
  )
}
