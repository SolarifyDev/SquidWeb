import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Select, Spin } from 'antd'
import { BookOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons'
import { Link, useNavigate } from 'react-router-dom'
import PageContainer from 'components/PageContainer'
import { EmptyState, ListPage, ListRows, ListSearch, ListSkeleton, ResourceRow, RowMenu, StatusChip } from 'components/listPage/ListPage'
import { usePermissions } from 'contexts/PermissionContext'
import type { ProjectDto } from 'pages/apis/project'
import { getRunbookApiErrorDetails, getRunbooks, type RunbookDto } from 'pages/apis/runbook'
import { buildRunbookPath, buildRunbooksPath, hasPublishedRunbookVersion } from './shared'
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
  const access = useRunbookAccess(projectId, projectSpaceId)
  const { hasPermission } = usePermissions()
  const canRun = access.permissionsKnown && hasPermission('RunbookRun')
  const [runbooks, setRunbooks] = useState<RunbookDto[]>([])
  const [count, setCount] = useState(0)
  const [keyword, setKeyword] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const basePath = buildRunbooksPath(spaceId, projectName)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const response = await getRunbooks({
        projectId,
        spaceId: projectSpaceId,
        pageIndex: 1,
        pageSize: 500,
      })
      setRunbooks(response.runbooks ?? [])
      setCount(response.count ?? 0)
    } catch (caught) {
      setRunbooks([])
      setCount(0)
      setLoadError(getRunbookApiErrorDetails(caught).message)
    } finally {
      setLoading(false)
    }
  }, [projectId, projectSpaceId])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (access.permissionsLoading || access.probeLoading) return
    if (access.canView || access.permissionsKnown) return
    void access.probeViewAccess()
  }, [access])

  const filter = keyword.trim().toLowerCase()
  const tagOptions = [...new Set(runbooks.flatMap((runbook) => runbook.tags ?? []))]
    .sort((a, b) => a.localeCompare(b)).map((tag) => ({ label: tag, value: tag }))
  const visibleRunbooks = runbooks.filter((runbook) =>
    (!filter || runbook.name.toLowerCase().includes(filter)
      || runbook.description?.toLowerCase().includes(filter)
      || runbook.tags?.some((tag) => tag.toLowerCase().includes(filter)))
    && tags.every((tag) => runbook.tags?.includes(tag)),
  )

  const accessDenied = access.probeDenied && !access.probeLoading && !access.permissionsLoading
  const accessUnavailable = !access.canView && !access.probeLoading && !access.permissionsLoading
  const createRunbook = () => navigate(`${basePath}/create`)
  const hasRunbooks = count > 0

  const addRunbook = (
    <button type="button" className="sq-btn sq-btn-primary" disabled={!access.canEdit} onClick={createRunbook}>
      <PlusOutlined /> Add Runbook
    </button>
  )
  const listReady = !accessDenied && !accessUnavailable && !loadError
    && !loading && !access.probeLoading && !access.permissionsLoading

  const toolbar = listReady && hasRunbooks ? (
    <>
      <ListSearch value={keyword} onChange={setKeyword} placeholder="Search runbooks…" label="Search Runbooks" />
      {tagOptions.length ? (
        <Select
          mode="multiple"
          allowClear
          aria-label="Filter Runbooks by tags"
          placeholder="Filter by tags…"
          value={tags}
          onChange={setTags}
          options={tagOptions}
          className="w-full sm:max-w-[320px]"
        />
      ) : null}
    </>
  ) : undefined

  const renderBody = () => {
    if (accessDenied || accessUnavailable) {
      return (
        <div className="p-4">
          <Alert
            type={accessDenied ? 'warning' : 'error'}
            showIcon
            message={accessDenied
              ? access.probeError ?? 'RunbookView is required to view Runbooks in this project.'
              : 'Unable to verify access to Runbooks.'}
            description={accessDenied ? undefined : access.probeError}
            action={<Button size="small" onClick={() => void access.probeViewAccess()}>Retry</Button>}
          />
        </div>
      )
    }

    if (loadError) {
      return (
        <div className="p-4">
          <Alert
            type="error"
            showIcon
            message="Failed to load Runbooks."
            description={loadError}
            action={<Button size="small" onClick={() => void load()}>Retry</Button>}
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
          description="Runbooks automate recurring operations like database backups and maintenance."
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
            <button type="button" className="sq-btn sq-btn-secondary" onClick={() => { setKeyword(''); setTags([]) }}>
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
          return (
            <ResourceRow
              key={runbook.id}
              icon={<BookOutlined />}
              title={<Link to={path} className="hover:underline">{runbook.name}</Link>}
              description={runbook.description}
              badges={runbook.tags?.map((tag) => <StatusChip key={tag} tone="neutral" dot={false}>{tag}</StatusChip>)}
              actions={
                <>
                  {canRun && hasPublishedRunbookVersion(runbook) ? (
                    <button type="button" className="sq-btn sq-btn-secondary sq-btn-sm" onClick={() => navigate(`${path}/run`)}>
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
    <ListPage
      title="Runbooks"
      description="Automate routine operations in this project."
      actions={listReady && hasRunbooks ? addRunbook : undefined}
      toolbar={toolbar}
    >
      {access.permissionsError ? (
        <div className="p-4">
          <Alert type="warning" showIcon message="Unable to confirm Runbook permissions." description={access.permissionsError} />
        </div>
      ) : null}
      {renderBody()}
    </ListPage>
  )
}
