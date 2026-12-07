import React, { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Input, Select } from 'antd'
import { PlusOutlined, SearchOutlined } from '@ant-design/icons'
import { type ProjectDto } from 'pages/apis/project'
import { getChannels, type ChannelDto } from 'pages/apis/channel'
import { getReleases, type ReleaseDto } from 'pages/apis/release'
import { CalmLoadingPlaceholder } from 'components/ui/SmoothLoading'
import { peekViewCache, writeViewCache } from 'utils/readCache'
import { resolveActiveProject, useProjectContext } from './ProjectContext'
import { ProjectPageHeader } from './ProjectPageHeader'

interface ReleasesSnapshot {
  project: ProjectDto | null
  channels: ChannelDto[]
  releases: ReleaseDto[]
  currentDeployedReleaseIds: number[]
  totalCount: number
}

const PAGE_SIZE_OPTIONS = [30, 50, 100]

const formatAssembled = (value: string) => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value

  try {
    return date.toLocaleString(undefined, {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZoneName: 'shortOffset',
    })
  } catch {
    return date.toLocaleString()
  }
}

const Releases: React.FC = () => {
  const navigate = useNavigate()
  const { spaceId, projectName } = useParams<{ spaceId: string; projectName: string }>()
  const { project: contextProject } = useProjectContext()
  const cacheKey = projectName ? `releases:${spaceId ?? 'Spaces-1'}:${projectName}` : ''
  const cached = cacheKey ? peekViewCache<ReleasesSnapshot>(cacheKey) : undefined

  const [loading, setLoading] = useState(() => !cached)
  const [loadingMore, setLoadingMore] = useState(false)
  const [project, setProject] = useState<ProjectDto | null>(() => cached?.project ?? contextProject ?? null)
  const [channels, setChannels] = useState<ChannelDto[]>(() => cached?.channels ?? [])
  const [releases, setReleases] = useState<ReleaseDto[]>(() => cached?.releases ?? [])
  const [currentDeployedReleaseIds, setCurrentDeployedReleaseIds] = useState<number[]>(() => cached?.currentDeployedReleaseIds ?? [])
  const [totalCount, setTotalCount] = useState(() => cached?.totalCount ?? 0)
  const [selectedChannelId, setSelectedChannelId] = useState<number | 'all'>('all')
  const [searchVersion, setSearchVersion] = useState('')
  const [pageSize, setPageSize] = useState(30)
  const [pageIndex, setPageIndex] = useState(1)

  useEffect(() => {
    if (!projectName) return
    const warm = cacheKey ? peekViewCache<ReleasesSnapshot>(cacheKey) : undefined
    if (warm) {
      setProject(warm.project)
      setChannels(warm.channels)
      setReleases(warm.releases)
      setCurrentDeployedReleaseIds(warm.currentDeployedReleaseIds)
      setTotalCount(warm.totalCount)
      setLoading(false)
    } else {
      setLoading(true)
    }

    let cancelled = false
    const silent = Boolean(warm)

    ;(async () => {
      try {
        const foundProject = await resolveActiveProject(projectName, contextProject, { silentLoading: silent })
        if (cancelled) return

        setProject(foundProject)
        setSelectedChannelId('all')
        setPageIndex(1)
        if (!warm) {
          setReleases([])
          setCurrentDeployedReleaseIds([])
          setTotalCount(0)
        }

        if (!foundProject) {
          setChannels([])
          setLoading(false)
          return
        }

        try {
          const channelRes = await getChannels(
            { projectId: foundProject.id, pageSize: 1000 },
            silent ? { silentLoading: true } : undefined,
          )
          if (cancelled) return
          const projectChannels = channelRes.channels.sort((a, b) => {
            if (a.isDefault && !b.isDefault) return -1
            if (!a.isDefault && b.isDefault) return 1
            return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
          })
          setChannels(projectChannels)
        } catch {
          if (!cancelled && !warm) setChannels([])
        }
      } finally {
        if (!cancelled && !project?.id && !contextProject?.id) setLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [projectName, cacheKey, contextProject?.id])

  useEffect(() => {
    if (!project?.id) return
    const isFirstPage = pageIndex === 1
    const hasWarmList = isFirstPage && selectedChannelId === 'all' && releases.length > 0

    if (isFirstPage) {
      if (!hasWarmList) setLoading(true)
    } else {
      setLoadingMore(true)
    }

    let cancelled = false

    ;(async () => {
      try {
        const query = {
          pageIndex,
          pageSize,
          projectId: project.id,
          ...(selectedChannelId !== 'all' ? { channelId: selectedChannelId } : {}),
        }

        let response = await getReleases(query)
        let fetched = (response.releases ?? []).filter((r) => r.projectId === project.id)

        if (selectedChannelId !== 'all') {
          fetched = fetched.filter((r) => r.channelId === selectedChannelId)
        }

        // Compatibility fallback for backends that require explicit channelId filtering.
        if (selectedChannelId === 'all' && fetched.length === 0 && channels.length > 0) {
          const responses = await Promise.all(
            channels.map((channel) =>
              getReleases({
                pageIndex,
                pageSize,
                projectId: project.id,
                channelId: channel.id,
              }).catch(() => null),
            ),
          )

          const merged: ReleaseDto[] = []
          const uniqueIds = new Set<number>()
          const deployedIds = new Set<number>()
          let mergedCount = 0

          for (const item of responses) {
            if (!item) continue
            mergedCount += item.count ?? 0
            for (const id of item.currentDeployedReleaseIds ?? []) {
              deployedIds.add(id)
            }
            for (const release of item.releases ?? []) {
              if (release.projectId !== project.id) continue
              if (uniqueIds.has(release.id)) continue
              uniqueIds.add(release.id)
              merged.push(release)
            }
          }

          response = {
            count: mergedCount || merged.length,
            releases: merged,
            currentDeployedReleaseIds: Array.from(deployedIds),
          }
          fetched = merged
        }

        if (cancelled) return

        fetched.sort((a, b) => new Date(b.assembled).getTime() - new Date(a.assembled).getTime())

        const nextTotal = response.count ?? fetched.length
        setTotalCount(nextTotal)
        setCurrentDeployedReleaseIds((prev) =>
          isFirstPage
            ? (response.currentDeployedReleaseIds ?? [])
            : Array.from(new Set([...prev, ...(response.currentDeployedReleaseIds ?? [])])),
        )
        setReleases((prev) => {
          if (isFirstPage) return fetched
          const map = new Map(prev.map((r) => [r.id, r]))
          for (const release of fetched) {
            map.set(release.id, release)
          }
          return Array.from(map.values()).sort(
            (a, b) => new Date(b.assembled).getTime() - new Date(a.assembled).getTime(),
          )
        })

        if (isFirstPage && selectedChannelId === 'all' && cacheKey) {
          writeViewCache<ReleasesSnapshot>(cacheKey, {
            project,
            channels,
            releases: fetched,
            currentDeployedReleaseIds: response.currentDeployedReleaseIds ?? [],
            totalCount: nextTotal,
          })
        }
      } catch {
        if (!cancelled && isFirstPage && !hasWarmList) {
          setReleases([])
          setCurrentDeployedReleaseIds([])
          setTotalCount(0)
        }
      } finally {
        if (!cancelled) {
          if (isFirstPage) {
            setLoading(false)
          } else {
            setLoadingMore(false)
          }
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [project?.id, selectedChannelId, pageSize, pageIndex, channels, cacheKey])

  const channelNameById = useMemo(
    () => new Map(channels.map((channel) => [channel.id, channel.name])),
    [channels],
  )

  const filteredReleases = useMemo(() => {
    const keyword = searchVersion.trim().toLowerCase()
    if (!keyword) return releases
    return releases.filter((release) => release.version.toLowerCase().includes(keyword))
  }, [releases, searchVersion])

  const hasMore = releases.length < totalCount

  const releaseBasePath = `/${spaceId}/projects/${projectName}/releases`

  return (
    <div className="flex min-h-full flex-col sq-page-enter">
      <ProjectPageHeader
        title="Releases"
        badge={
          !loading && totalCount > 0 ? (
            <span className="rounded-full bg-[var(--sq-bg-subtle)] px-2.5 py-0.5 text-[12px] font-medium tabular-nums text-[var(--sq-text-secondary)]">
              {totalCount}
            </span>
          ) : null
        }
        actions={
          <button
            type="button"
            className="sq-btn sq-btn-primary"
            onClick={() => navigate(`${releaseBasePath}/create`)}
          >
            <PlusOutlined />
            <span>Create Release</span>
          </button>
        }
      />

      <div className="flex flex-wrap items-center gap-3 border-b border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)]/40 px-6 py-3">
        <div className="w-full sm:w-[300px]">
          <Input
            value={searchVersion}
            onChange={(e) => setSearchVersion(e.target.value)}
            placeholder="Search versions…"
            prefix={<SearchOutlined className="text-[var(--sq-text-quaternary)]" />}
            allowClear
          />
        </div>

        <Select
          aria-label="Filter by channel"
          className="w-full sm:w-[220px]"
          value={selectedChannelId === 'all' ? 'all' : String(selectedChannelId)}
          onChange={(val) => {
            const nextValue = val === 'all' ? 'all' : Number(val)
            setSelectedChannelId(nextValue)
            setPageIndex(1)
          }}
          options={[
            { value: 'all', label: 'All channels' },
            ...channels.map((channel) => ({ value: String(channel.id), label: channel.name })),
          ]}
        />

        <Select
          aria-label="Page size"
          className="w-[124px] sm:ml-auto"
          value={String(pageSize)}
          onChange={(val) => {
            setPageSize(Number(val))
            setPageIndex(1)
          }}
          options={PAGE_SIZE_OPTIONS.map((size) => ({ value: String(size), label: `${size} / page` }))}
        />
      </div>

      {loading && releases.length === 0 ? (
        <div className="px-6 py-5">
          <CalmLoadingPlaceholder rows={3} minHeight={176} label="Loading releases" variant="grid" />
        </div>
      ) : filteredReleases.length === 0 ? (
        <div className="sq-data-enter px-6 py-16 text-center">
          <div className="text-[14.5px] font-semibold text-[var(--sq-text-primary)]">
            {searchVersion ? 'No matching releases' : project ? 'No releases yet' : 'Project not found'}
          </div>
          <p className="m-0 mt-1 text-[13px] text-[var(--sq-text-tertiary)]">
            {searchVersion
              ? 'Try clearing your search or selecting another channel.'
              : 'Create a release to snapshot your process and variables for deployment.'}
          </p>
          {!searchVersion && project ? (
            <button
              type="button"
              className="sq-btn sq-btn-primary mt-4"
              onClick={() => navigate(`${releaseBasePath}/create`)}
            >
              <PlusOutlined />
              <span>Create Release</span>
            </button>
          ) : null}
        </div>
      ) : (
        <div className="sq-data-enter">
          <div className="overflow-x-auto">
            <table className="min-w-full border-collapse table-fixed">
              <colgroup>
                <col style={{ width: '38%' }} />
                <col style={{ width: '18%' }} />
                <col style={{ width: '44%' }} />
              </colgroup>
              <thead>
                <tr className="border-b border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)]/40">
                  <th className="text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--sq-text-tertiary)] pl-6 pr-2 py-2.5">Release</th>
                  <th className="text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--sq-text-tertiary)] px-3 py-2.5">Channel</th>
                  <th className="text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--sq-text-tertiary)] px-6 py-2.5">Release Notes</th>
                </tr>
              </thead>
              <tbody>
                {filteredReleases.map((release) => {
                  const releaseNote = release.releaseNote ?? ''

                  return (
                    <tr key={release.id} className="border-b border-[var(--sq-border-hairline)] last:border-b-0 transition-colors hover:bg-[var(--sq-bg-hover)]">
                      <td className="align-top pl-6 pr-2 py-3.5">
                        <Link
                          to={`/${spaceId}/projects/${projectName}/releases/${encodeURIComponent(
                            release.version,
                          )}?releaseId=${release.id}`}
                          className="group no-underline"
                        >
                          <h3 className="m-0 text-[15px] font-semibold text-[var(--sq-text-primary)] group-hover:text-[var(--sq-accent-text)] transition-colors break-all inline-flex items-center gap-2 tabular-nums">
                            <span>{release.version}</span>
                          </h3>
                          <div className="mt-1 text-[12px] text-[var(--sq-text-tertiary)]">{formatAssembled(release.assembled)}</div>
                        </Link>
                      </td>
                      <td className="align-top px-3 py-3.5">
                        <span className="inline-flex items-center rounded-full border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-2.5 py-0.5 text-[12px] font-medium text-[var(--sq-text-secondary)]">
                          {channelNameById.get(release.channelId) || `Channel #${release.channelId}`}
                        </span>
                      </td>
                      <td className="align-top px-6 py-3.5">
                        <div className="text-[13px] text-[var(--sq-text-secondary)] whitespace-pre-wrap break-words">
                          {releaseNote || <span className="text-[var(--sq-text-quaternary)]">—</span>}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {hasMore && (
            <div className="px-6 py-4 border-t border-[var(--sq-border-hairline)] flex justify-center">
              <div className="flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  className="sq-btn sq-btn-secondary"
                  onClick={() => setPageIndex((prev) => prev + 1)}
                  disabled={loadingMore}
                >
                  {loadingMore ? 'Loading…' : 'Load more'}
                </button>
                <div className="text-[12px] text-[var(--sq-text-quaternary)]">Or filter above to narrow results</div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default Releases
