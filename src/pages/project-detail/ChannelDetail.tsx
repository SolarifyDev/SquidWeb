import React, { useEffect, useMemo, useState } from 'react'
import { Checkbox, Input, Select, message } from 'antd'
import { CopyOutlined, EditOutlined } from '@ant-design/icons'
import { Link, useParams } from 'react-router-dom'
import { SettingsDetailPanel } from 'pages/settings/components/DetailFormTemplate'
import { useSaveShortcut, useUnsavedLeaveWarning } from 'components/ui/useSaveShortcut'
import { CalmLoadingPlaceholder } from 'components/ui/SmoothLoading'
import { type ProjectDto } from 'pages/apis/project'
import { getChannels, updateChannel, type ChannelDto } from 'pages/apis/channel'
import { getLifecycles, type LifecycleDto } from 'pages/apis/lifecycle'
import { resolveActiveProject, useProjectContext } from './ProjectContext'

type SectionKey = 'name' | 'description' | 'lifecycle' | 'default'

interface ChannelFormState {
  name: string
  slug: string
  description: string
  lifecycleId: number | null
  isDefault: boolean
}

function toFormState(channel: ChannelDto): ChannelFormState {
  return {
    name: channel.name ?? '',
    slug: channel.slug ?? '',
    description: channel.description ?? '',
    lifecycleId: channel.lifecycleId ?? null,
    isDefault: !!channel.isDefault,
  }
}

const ChannelDetail: React.FC = () => {
  const { spaceId, projectName, channelId } = useParams<{ spaceId: string; projectName: string; channelId: string }>()
  const { project: contextProject } = useProjectContext()

  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [project, setProject] = useState<ProjectDto | null>(() => contextProject ?? null)
  const [channel, setChannel] = useState<ChannelDto | null>(null)
  const [lifecycles, setLifecycles] = useState<LifecycleDto[]>([])

  const [form, setForm] = useState<ChannelFormState>({
    name: '',
    slug: '',
    description: '',
    lifecycleId: null,
    isDefault: false,
  })
  const [initialForm, setInitialForm] = useState<ChannelFormState | null>(null)
  const [slugEditable, setSlugEditable] = useState(false)

  const [expanded, setExpanded] = useState<Record<SectionKey, boolean>>({
    name: true,
    description: false,
    lifecycle: true,
    default: true,
  })

  useEffect(() => {
    if (!projectName || !channelId) return

    const channelNumericId = Number(channelId)
    if (!Number.isFinite(channelNumericId) || channelNumericId <= 0) {
      setProject(null)
      setChannel(null)
      return
    }

    setLoading(true)

    ;(async () => {
      try {
        const foundProject = await resolveActiveProject(projectName, contextProject)
        setProject(foundProject)

        if (!foundProject) {
          setChannel(null)
          setLifecycles([])
          return
        }

        const [channelRes, lifecycleRes] = await Promise.all([
          getChannels({ projectId: foundProject.id, pageSize: 1000 }),
          getLifecycles({ pageSize: 1000 }),
        ])

        const foundChannel = channelRes.channels.find((item) => item.id === channelNumericId) ?? null
        setChannel(foundChannel)
        setLifecycles(lifecycleRes.lifecycles ?? [])

        if (!foundChannel) return

        const nextForm = toFormState(foundChannel)
        setForm(nextForm)
        setInitialForm(nextForm)
        setSlugEditable(false)
        setExpanded({
          name: true,
          description: nextForm.description.trim().length > 0,
          lifecycle: true,
          default: true,
        })
      } catch (error) {
        console.error('Failed to load channel detail', error)
        setChannel(null)
        setLifecycles([])
      } finally {
        setLoading(false)
      }
    })()
  }, [projectName, channelId])

  const channelsPath = `/${spaceId}/projects/${projectName}/deployments/channels`
  const lifecyclePath = `/${spaceId}/lifecycles`

  const isDirty = useMemo(() => {
    if (!initialForm) return false
    return (
      initialForm.name !== form.name
      || initialForm.slug !== form.slug
      || initialForm.description !== form.description
      || initialForm.lifecycleId !== form.lifecycleId
      || initialForm.isDefault !== form.isDefault
    )
  }, [form, initialForm])

  const handleSave = async () => {
    if (!channel || !project) return

    const nextName = form.name.trim()
    const nextSlug = form.slug.trim()

    if (!nextName) {
      message.warning('Channel name is required')
      return
    }

    if (!nextSlug) {
      message.warning('Channel slug is required')
      return
    }

    setSaving(true)
    try {
      const payload: ChannelDto = {
        ...channel,
        name: nextName,
        slug: nextSlug,
        description: form.description,
        lifecycleId: form.lifecycleId,
        isDefault: form.isDefault,
      }

      const updated = await updateChannel({
        id: channel.id,
        channel: payload,
      })

      const normalized = updated && typeof updated === 'object' ? updated : payload
      const nextForm = toFormState(normalized)
      setChannel(normalized)
      setForm(nextForm)
      setInitialForm(nextForm)
      setSlugEditable(false)
      message.success('Channel saved')
    } catch (error) {
      console.error('Failed to save channel', error)
      message.error('Failed to save channel')
    } finally {
      setSaving(false)
    }
  }

  useSaveShortcut(isDirty && !saving ? handleSave : undefined)
  useUnsavedLeaveWarning(isDirty)

  const handleCopySlug = async () => {
    const value = form.slug.trim()
    if (!value) return

    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(value)
      }
      message.success('Slug copied')
    } catch {
      message.warning('Unable to copy slug')
    }
  }

  if (loading) {
    return (
      <div className="min-h-full bg-[var(--sq-bg-surface)]">
        <CalmLoadingPlaceholder rows={3} minHeight={260} label="Loading channel" variant="detail" />
      </div>
    )
  }

  if (!project || !channel) {
    return (
      <div className="px-6 py-16 text-center text-[13.5px] text-[var(--sq-text-tertiary)]">
        Channel not found.
      </div>
    )
  }

  return (
    <div className="flex min-h-full flex-col sq-page-enter">
      <div className="border-b border-black/[0.07] px-6 pb-4 pt-4">
        <nav className="mb-1.5" aria-label="Breadcrumb">
          <ol className="m-0 flex list-none items-center gap-1 p-0 text-[13px]">
            <li>
              <Link to={channelsPath} className="text-squid-blue hover:underline">
                Channels
              </Link>
            </li>
          </ol>
        </nav>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <h1 className="m-0 truncate text-[22px] font-semibold tracking-[-0.02em] text-[#18181b]">
              {form.name || channel.name || 'Channel'}
            </h1>
            {isDirty ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200/90 bg-amber-50 px-2.5 py-0.5 text-[11.5px] font-medium text-amber-700 animate-fade-in">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                Unsaved
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-black/[0.08] bg-[#fafaf9] p-0.5 mr-1">
              <button
                type="button"
                className="rounded-[6px] border-0 bg-transparent px-2.5 py-1 text-[11.5px] font-medium text-[#52525b] hover:bg-white hover:text-[#18181b] cursor-pointer"
                onClick={() => setExpanded({ name: true, description: true, lifecycle: true, default: true })}
              >
                Expand all
              </button>
              <span className="h-3 w-px bg-black/[0.08]" aria-hidden />
              <button
                type="button"
                className="rounded-[6px] border-0 bg-transparent px-2.5 py-1 text-[11.5px] font-medium text-[#52525b] hover:bg-white hover:text-[#18181b] cursor-pointer"
                onClick={() => setExpanded({ name: false, description: false, lifecycle: false, default: false })}
              >
                Collapse all
              </button>
            </div>
            <button
              type="button"
              title="Save (⌘S)"
              className="sq-btn sq-btn-primary min-w-[76px]"
              disabled={!isDirty || saving}
              aria-busy={saving}
              onClick={handleSave}
            >
              {saving ? <><span className="sq-btn-spinner" aria-hidden />Saving…</> : 'Save'}
            </button>
          </div>
        </div>
      </div>

      <SettingsDetailPanel
        title="Name"
        subtitle="Enter a name and unique slug for this channel."
        isOpen={expanded.name}
        onToggle={() => setExpanded((prev) => ({ ...prev, name: !prev.name }))}
      >
        <div className="max-w-[640px] space-y-3">
          <Input
            value={form.name}
            onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
            placeholder="Channel name"
          />

          <div className="text-[12.5px] text-[#71717a]">
            A short, memorable name for this channel. Example: <em>1.x Stable, 2.x Beta</em>
          </div>

          <div className="grid grid-cols-[1fr_auto] gap-2 items-center">
            <Input
              value={form.slug}
              onChange={(e) => setForm((prev) => ({ ...prev, slug: e.target.value }))}
              placeholder="Channel slug"
              disabled={!slugEditable}
            />
            <div className="flex items-center gap-1">
              <button
                type="button"
                className="sq-btn sq-btn-icon"
                title="Change slug"
                aria-label="Change slug"
                onClick={() => setSlugEditable((prev) => !prev)}
              >
                <EditOutlined />
              </button>
              <button
                type="button"
                className="sq-btn sq-btn-icon"
                title="Copy slug"
                aria-label="Copy slug"
                onClick={handleCopySlug}
              >
                <CopyOutlined />
              </button>
            </div>
          </div>
        </div>
      </SettingsDetailPanel>

      <SettingsDetailPanel
        title="Description"
        subtitle={form.description.trim() ? form.description : 'No channel description provided'}
        isOpen={expanded.description}
        onToggle={() => setExpanded((prev) => ({ ...prev, description: !prev.description }))}
      >
        <Input.TextArea
          className="max-w-[640px]"
          value={form.description}
          onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
          placeholder="Channel description"
          autoSize={{ minRows: 2, maxRows: 6 }}
        />
      </SettingsDetailPanel>

      <SettingsDetailPanel
        title="Lifecycle"
        subtitle="Choose how releases in this channel progress through environments."
        isOpen={expanded.lifecycle}
        onToggle={() => setExpanded((prev) => ({ ...prev, lifecycle: !prev.lifecycle }))}
      >
        <div className="max-w-[420px] space-y-2.5">
          <Select
            className="w-full"
            value={form.lifecycleId ?? -1}
            onChange={(value) => setForm((prev) => ({ ...prev, lifecycleId: value === -1 ? null : value }))}
            options={[
              { value: -1, label: 'Use project default lifecycle' },
              ...lifecycles.map((lifecycle) => ({ value: lifecycle.id, label: lifecycle.name })),
            ]}
          />

          <div className="text-[12.5px] text-[#71717a] leading-relaxed">
            Lifecycles define promotion phases across environments. Manage them in{' '}
            <Link to={lifecyclePath} className="text-squid-blue hover:underline font-medium">Lifecycles</Link>.
          </div>
        </div>
      </SettingsDetailPanel>

      <SettingsDetailPanel
        title="Default Channel"
        subtitle="Automatically selected when creating new releases."
        isOpen={expanded.default}
        onToggle={() => setExpanded((prev) => ({ ...prev, default: !prev.default }))}
        hasBorder={false}
      >
        <Checkbox
          checked={form.isDefault}
          onChange={(e) => setForm((prev) => ({ ...prev, isDefault: e.target.checked }))}
        >
          <span className="text-[13.5px] text-[#18181b]">Use as default channel</span>
        </Checkbox>
      </SettingsDetailPanel>
    </div>
  )
}

export default ChannelDetail
