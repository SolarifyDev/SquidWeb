import React, { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Input } from 'antd'
import { RightOutlined, SearchOutlined } from '@ant-design/icons'
import { type ProjectDto } from 'pages/apis/project'
import { getChannels, type ChannelDto } from 'pages/apis/channel'
import { getLifecycles, type LifecycleDto } from 'pages/apis/lifecycle'
import { CalmLoadingPlaceholder } from 'components/ui/SmoothLoading'
import { peekViewCache, writeViewCache } from 'utils/readCache'
import { resolveActiveProject, useProjectContext } from './ProjectContext'
import { ProjectPageHeader } from './ProjectPageHeader'

interface ChannelsSnapshot {
  project: ProjectDto | null
  channels: ChannelDto[]
  lifecycles: LifecycleDto[]
}

const Channels: React.FC = () => {
  const { spaceId, projectName } = useParams<{ spaceId: string; projectName: string }>()
  const { project: contextProject } = useProjectContext()
  const cacheKey = projectName ? `channels:${spaceId ?? 'Spaces-1'}:${projectName}` : ''
  const cached = cacheKey ? peekViewCache<ChannelsSnapshot>(cacheKey) : undefined
  const [loading, setLoading] = useState(() => !cached)
  const [project, setProject] = useState<ProjectDto | null>(() => cached?.project ?? contextProject ?? null)
  const [channels, setChannels] = useState<ChannelDto[]>(() => cached?.channels ?? [])
  const [lifecycles, setLifecycles] = useState<LifecycleDto[]>(() => cached?.lifecycles ?? [])
  const [filterText, setFilterText] = useState('')

  useEffect(() => {
    if (!projectName) return
    const warm = cacheKey ? peekViewCache<ChannelsSnapshot>(cacheKey) : undefined
    if (warm) {
      setProject(warm.project)
      setChannels(warm.channels)
      setLifecycles(warm.lifecycles)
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

        if (!foundProject) {
          setChannels([])
          setLifecycles([])
          return
        }

        const [channelRes, lifecycleRes] = await Promise.all([
          getChannels({ pageSize: 500, projectId: foundProject.id }, silent ? { silentLoading: true } : undefined),
          getLifecycles({ pageSize: 1000 }, silent ? { silentLoading: true } : undefined),
        ])
        if (cancelled) return

        const projectChannels = channelRes.channels.filter((ch) => ch.projectId === foundProject.id)
        projectChannels.sort((a, b) => {
          if (a.isDefault && !b.isDefault) return -1
          if (!a.isDefault && b.isDefault) return 1
          return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
        })

        setChannels(projectChannels)
        setLifecycles(lifecycleRes.lifecycles)
        if (cacheKey) {
          writeViewCache<ChannelsSnapshot>(cacheKey, {
            project: foundProject,
            channels: projectChannels,
            lifecycles: lifecycleRes.lifecycles,
          })
        }
      } catch {
        if (!cancelled && !warm) setChannels([])
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [projectName, cacheKey, contextProject?.id])

  const lifecycleNameById = useMemo(
    () => new Map(lifecycles.map((lifecycle) => [lifecycle.id, lifecycle.name])),
    [lifecycles],
  )

  const filteredChannels = useMemo(() => {
    const keyword = filterText.trim().toLowerCase()
    if (!keyword) return channels
    return channels.filter((channel) => channel.name.toLowerCase().includes(keyword))
  }, [channels, filterText])

  const getChannelLifecycleName = (channel: ChannelDto) => {
    const effectiveLifecycleId = channel.lifecycleId ?? project?.lifecycleId ?? null
    if (effectiveLifecycleId == null) return 'Default'
    return lifecycleNameById.get(effectiveLifecycleId) || `Lifecycle #${effectiveLifecycleId}`
  }

  const basePath = `/${spaceId}/projects/${projectName}/deployments/channels`

  return (
    <div className="flex min-h-full flex-col sq-page-enter">
      <ProjectPageHeader
        title="Channels"
        badge={
          !loading && channels.length > 0 ? (
            <span className="rounded-full bg-[var(--sq-bg-subtle)] px-2.5 py-0.5 text-[12px] font-medium tabular-nums text-[var(--sq-text-secondary)]">
              {channels.length}
            </span>
          ) : null
        }
      />

      <div className="flex flex-wrap items-center gap-3 border-b border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)]/40 px-6 py-3">
        <div className="w-full sm:w-[320px]">
          <Input
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter channels by name…"
            prefix={<SearchOutlined className="text-[var(--sq-text-quaternary)]" />}
            allowClear
          />
        </div>
      </div>

      {loading && channels.length === 0 ? (
        <div className="px-6 py-5">
          <CalmLoadingPlaceholder rows={2} minHeight={148} label="Loading channels" variant="list" />
        </div>
      ) : filteredChannels.length === 0 ? (
        <div className="sq-data-enter py-16 text-center text-[13.5px] text-[var(--sq-text-tertiary)]">
          {project ? 'No channels found.' : 'Project not found.'}
        </div>
      ) : (
        <ul className="sq-data-enter divide-y divide-[var(--sq-border-hairline)] m-0 p-0 list-none">
          {filteredChannels.map((channel) => (
            <li key={channel.id}>
              <Link
                to={`${basePath}/edit/${channel.id}`}
                className="group flex items-center justify-between gap-4 px-6 py-4 hover:bg-[var(--sq-bg-hover)] transition-colors no-underline"
                aria-label={channel.name}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="m-0 text-[15px] font-semibold text-[var(--sq-text-primary)] group-hover:text-[var(--sq-accent-text)] transition-colors">
                      {channel.name}
                    </h3>
                    {channel.isDefault && (
                      <span className="inline-flex items-center rounded-full border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--sq-text-secondary)]">
                        Default
                      </span>
                    )}
                  </div>
                  <div className="mt-1 text-[12.5px] text-[var(--sq-text-tertiary)]">
                    Lifecycle: <span className="font-medium text-[var(--sq-text-secondary)]">{getChannelLifecycleName(channel)}</span>
                  </div>
                </div>
                <RightOutlined className="text-[11px] text-[var(--sq-text-quaternary)] transition-all group-hover:translate-x-0.5 group-hover:text-[var(--sq-accent-text)]" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default Channels
