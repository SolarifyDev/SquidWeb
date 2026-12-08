import React, { useEffect, useMemo, useState } from 'react'
import { Button, Dropdown, Input, Modal, Radio, Select, message } from 'antd'
import type { MenuProps } from 'antd'
import {
  AimOutlined,
  ApartmentOutlined,
  MehOutlined,
  CalendarOutlined,
  CodeOutlined,
  CoffeeOutlined,
  CommentOutlined,
  CopyOutlined,
  CreditCardOutlined,
  DashboardOutlined,
  EditOutlined,
  EnvironmentOutlined,
  EyeOutlined,
  FundOutlined,
  GiftOutlined,
  GlobalOutlined,
  RocketOutlined,
  SafetyOutlined,
  SearchOutlined,
  ShoppingOutlined,
  ToolOutlined,
  ReloadOutlined,
  WarningOutlined,
  BarChartOutlined,
  ApiOutlined,
  ExperimentOutlined,
  DeploymentUnitOutlined,
  MoreOutlined,
  UploadOutlined,
} from '@ant-design/icons'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { SettingsDetailPanel } from 'pages/settings/components/DetailFormTemplate'
import { useSaveShortcut, useUnsavedLeaveWarning } from 'components/ui/useSaveShortcut'
import { CalmLoadingPlaceholder } from 'components/ui/SmoothLoading'
import { useSpace } from 'contexts/SpaceContext'
import { deleteProjects, getProject, updateProject, type ProjectDto } from 'pages/apis/project'
import { getProjectGroups, type ProjectGroupDto } from 'pages/apis/projectGroup'
import { getLifecycles, type LifecycleDto } from 'pages/apis/lifecycle'
import { peekViewCache, writeViewCache } from 'utils/readCache'
import { resolveActiveProject, useProjectContext } from './ProjectContext'
import { ProjectPageHeader } from './ProjectPageHeader'

type SectionKey =
  | 'name'
  | 'enabled'
  | 'logo'
  | 'description'
  | 'projectGroup'
  | 'lifecycle'
  | 'discreteChannels'
  | 'ignoreChannelRules'

interface DetailPanelProps {
  title: string
  subtitle?: React.ReactNode
  subtitlePlaceholder?: boolean
  isOpen: boolean
  onToggle: () => void
  children?: React.ReactNode
  hasBorder?: boolean
}

interface ProjectSettingsFormState {
  name: string
  slug: string
  enabled: boolean
  description: string
  projectGroupId: number | null
  lifecycleId: number | null
  discreteChannelRelease: boolean
  allowIgnoreChannelRules: boolean
  iconSearch: string
  iconCategory: string
  iconColor: string
  selectedIcon: string
  customImageUrl: string
}

interface IconOption {
  key: string
  label: string
  category: string
  icon: React.ReactNode
}

const DEFAULT_EXPANDED: Record<SectionKey, boolean> = {
  name: true,
  enabled: false,
  logo: false,
  description: false,
  projectGroup: false,
  lifecycle: false,
  discreteChannels: false,
  ignoreChannelRules: false,
}

const ICON_CHOICES: IconOption[] = [
  { key: 'bar', label: 'Bar Chart', category: 'analytics', icon: <BarChartOutlined /> },
  { key: 'switch', label: 'Deployment Unit', category: 'devops', icon: <DeploymentUnitOutlined /> },
  { key: 'code', label: 'Code', category: 'devops', icon: <CodeOutlined /> },
  { key: 'rocket', label: 'Rocket', category: 'devops', icon: <RocketOutlined /> },
  { key: 'eye', label: 'Eye', category: 'general', icon: <EyeOutlined /> },
  { key: 'coffee', label: 'Coffee', category: 'general', icon: <CoffeeOutlined /> },
  { key: 'anchor', label: 'Anchor', category: 'general', icon: <ApartmentOutlined /> },
  { key: 'dashboard', label: 'Dashboard', category: 'analytics', icon: <DashboardOutlined /> },
  { key: 'ski', label: 'Experiment', category: 'general', icon: <ExperimentOutlined /> },
  { key: 'tools', label: 'Tools', category: 'devops', icon: <ToolOutlined /> },
  { key: 'warning', label: 'Warning', category: 'general', icon: <WarningOutlined /> },
  { key: 'globe', label: 'Global', category: 'general', icon: <GlobalOutlined /> },
  { key: 'card', label: 'Credit Card', category: 'business', icon: <CreditCardOutlined /> },
  { key: 'basket', label: 'Shopping', category: 'business', icon: <ShoppingOutlined /> },
  { key: 'football', label: 'Football', category: 'general', icon: <FundOutlined /> },
  { key: 'wheelchair', label: 'Accessibility', category: 'general', icon: <MehOutlined /> },
  { key: 'gift', label: 'Gift', category: 'general', icon: <GiftOutlined /> },
  { key: 'message', label: 'Comment', category: 'general', icon: <CommentOutlined /> },
  { key: 'gamepad', label: 'API', category: 'devops', icon: <ApiOutlined /> },
  { key: 'crosshair', label: 'Aim', category: 'general', icon: <AimOutlined /> },
  { key: 'shield', label: 'Safety', category: 'security', icon: <SafetyOutlined /> },
  { key: 'binoculars', label: 'Search', category: 'general', icon: <SearchOutlined /> },
  { key: 'calendar', label: 'Calendar', category: 'business', icon: <CalendarOutlined /> },
  { key: 'map', label: 'Environment', category: 'general', icon: <EnvironmentOutlined /> },
]

const ICON_COLORS = [
  '#3CA4F3',
  '#145586',
  '#25D284',
  '#027744',
  '#AED0EB',
  '#173B56',
  '#C39AF8',
  '#5E2EA2',
  '#FFB867',
  '#EF6F1F',
  '#FFADA5',
  '#CA1E1E',
]

function parseProjectDescription(project: ProjectDto): string {
  if (!project.json) return ''
  try {
    const parsed = JSON.parse(project.json) as Record<string, unknown>
    const description = parsed.description
    if (typeof description === 'string') return description
  } catch {
    return ''
  }
  return ''
}

function toProjectSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-_]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function DetailPanel({
  title,
  subtitle,
  isOpen,
  onToggle,
  children,
  hasBorder = true,
}: DetailPanelProps) {
  return (
    <SettingsDetailPanel
      title={title}
      subtitle={subtitle}
      isOpen={isOpen}
      onToggle={onToggle}
      hasBorder={hasBorder}
    >
      {children}
    </SettingsDetailPanel>
  )
}

interface ProjectSettingsSnapshot {
  project: ProjectDto
  projectGroups: ProjectGroupDto[]
  lifecycles: LifecycleDto[]
}

const ProjectSettings: React.FC = () => {
  const { spaceId, projectName } = useParams<{ spaceId: string; projectName: string }>()
  const { space } = useSpace()
  const navigate = useNavigate()
  const { project: contextProject } = useProjectContext()
  const cacheKey = projectName ? `project-settings:${spaceId ?? 'Spaces-1'}:${projectName}` : ''
  const cached = cacheKey ? peekViewCache<ProjectSettingsSnapshot>(cacheKey) : undefined

  const [loading, setLoading] = useState(() => !cached)
  const [project, setProject] = useState<ProjectDto | null>(() => cached?.project ?? null)
  const [projectGroups, setProjectGroups] = useState<ProjectGroupDto[]>(() => cached?.projectGroups ?? [])
  const [lifecycles, setLifecycles] = useState<LifecycleDto[]>(() => cached?.lifecycles ?? [])
  const [expanded, setExpanded] = useState<Record<SectionKey, boolean>>(DEFAULT_EXPANDED)
  const [logoTab, setLogoTab] = useState<'icon' | 'customImage'>('icon')
  const [slugEditable, setSlugEditable] = useState(false)
  const [saving, setSaving] = useState(false)
  const [deletingProject, setDeletingProject] = useState(false)
  const [showDeleteProjectModal, setShowDeleteProjectModal] = useState(false)
  const [deleteProjectConfirmation, setDeleteProjectConfirmation] = useState('')

  const [form, setForm] = useState<ProjectSettingsFormState>(() => ({
    name: cached?.project.name ?? '',
    slug: cached?.project.slug ?? '',
    enabled: cached ? !cached.project.isDisabled : true,
    description: cached ? parseProjectDescription(cached.project) : '',
    projectGroupId: cached?.project.projectGroupId ?? null,
    lifecycleId: cached?.project.lifecycleId ?? null,
    discreteChannelRelease: cached ? !!cached.project.discreteChannelRelease : false,
    allowIgnoreChannelRules: cached ? !!cached.project.allowIgnoreChannelRules : false,
    iconSearch: '',
    iconCategory: '',
    iconColor: '#3CA4F3',
    selectedIcon: 'rocket',
    customImageUrl: '',
  }))

  useEffect(() => {
    if (!projectName) return
    const warm = cacheKey ? peekViewCache<ProjectSettingsSnapshot>(cacheKey) : undefined
    if (warm) {
      setProject(warm.project)
      setProjectGroups(warm.projectGroups)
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
        if (!foundProject) {
          setProject(null)
          return
        }

        const [projectDetail, projectGroupRes, lifecycleRes] = await Promise.all([
          getProject(foundProject.id),
          getProjectGroups({ pageSize: 1000 }, silent ? { silentLoading: true } : undefined),
          getLifecycles({ pageSize: 1000 }, silent ? { silentLoading: true } : undefined),
        ])
        if (cancelled) return

        const nextGroups = projectGroupRes.projectGroups ?? []
        const nextLifecycles = lifecycleRes.lifecycles ?? []
        setProject(projectDetail)
        setProjectGroups(nextGroups)
        setLifecycles(nextLifecycles)
        if (cacheKey) {
          writeViewCache<ProjectSettingsSnapshot>(cacheKey, {
            project: projectDetail,
            projectGroups: nextGroups,
            lifecycles: nextLifecycles,
          })
        }
        setSlugEditable(false)
        setForm((previous) => ({
          ...previous,
          name: projectDetail.name ?? '',
          slug: projectDetail.slug ?? '',
          enabled: !projectDetail.isDisabled,
          description: parseProjectDescription(projectDetail),
          projectGroupId: projectDetail.projectGroupId ?? null,
          lifecycleId: projectDetail.lifecycleId ?? null,
          discreteChannelRelease: !!projectDetail.discreteChannelRelease,
          allowIgnoreChannelRules: !!projectDetail.allowIgnoreChannelRules,
        }))
      } catch (error) {
        console.error('Failed to load project settings', error)
        if (!cancelled && !warm) setProject(null)
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [projectName, cacheKey, contextProject?.id])

  const lifecycleListPath = `/${spaceId}/lifecycles`

  const projectGroupName = useMemo(() => {
    if (form.projectGroupId == null) return 'Unknown'
    return projectGroups.find((item) => item.id === form.projectGroupId)?.name ?? 'Unknown'
  }, [form.projectGroupId, projectGroups])

  const lifecycleName = useMemo(() => {
    if (form.lifecycleId == null) return 'Unknown'
    return lifecycles.find((item) => item.id === form.lifecycleId)?.name ?? 'Unknown'
  }, [form.lifecycleId, lifecycles])

  const projectDescription = useMemo(() => (project ? parseProjectDescription(project) : ''), [project])

  const isDirty = useMemo(() => {
    if (!project) return false
    return (
      form.name !== (project.name ?? '') ||
      form.slug !== (project.slug ?? '') ||
      form.enabled !== !project.isDisabled ||
      form.description !== projectDescription ||
      form.projectGroupId !== (project.projectGroupId ?? null) ||
      form.lifecycleId !== (project.lifecycleId ?? null) ||
      form.discreteChannelRelease !== !!project.discreteChannelRelease ||
      form.allowIgnoreChannelRules !== !!project.allowIgnoreChannelRules
    )
  }, [
    form.allowIgnoreChannelRules,
    form.description,
    form.discreteChannelRelease,
    form.enabled,
    form.lifecycleId,
    form.name,
    form.projectGroupId,
    form.slug,
    project,
    projectDescription,
  ])

  const overflowMenuItems: MenuProps['items'] = [
    { key: 'delete', label: 'Delete project', danger: true },
  ]

  const projectDisplayName = project?.name || form.name || 'this project'
  const canConfirmProjectDeletion = deleteProjectConfirmation === projectDisplayName

  const handleOverflowClick: MenuProps['onClick'] = ({ key }) => {
    if (key === 'delete') {
      setDeleteProjectConfirmation('')
      setShowDeleteProjectModal(true)
    }
  }

  const handleCancelProjectDeletion = () => {
    if (deletingProject) return
    setShowDeleteProjectModal(false)
    setDeleteProjectConfirmation('')
  }

  const handleConfirmProjectDeletion = async () => {
    if (!project || !canConfirmProjectDeletion || deletingProject) return

    setDeletingProject(true)
    try {
      const result = await deleteProjects({ ids: [project.id], spaceId: space.id })
      if ((result?.failIds ?? []).includes(project.id)) {
        message.error('Failed to delete project')
        return
      }

      setShowDeleteProjectModal(false)
      setDeleteProjectConfirmation('')
      message.success('Project deleted')
      navigate(`/${space.slug}/projects`)
    } catch (error) {
      console.error('Failed to delete project', error)
      message.error('Failed to delete project')
    } finally {
      setDeletingProject(false)
    }
  }

  const allExpanded = Object.values(expanded).every(Boolean)

  const iconCategoryOptions = useMemo(() => {
    const categories = [...new Set(ICON_CHOICES.map((item) => item.category))]
    return categories.map((category) => ({
      value: category,
      label: category.charAt(0).toUpperCase() + category.slice(1),
    }))
  }, [])

  const filteredIcons = useMemo(() => {
    const keyword = form.iconSearch.trim().toLowerCase()
    return ICON_CHOICES.filter((item) => {
      const keywordMatched = keyword.length === 0 || item.label.toLowerCase().includes(keyword)
      const categoryMatched = !form.iconCategory || item.category === form.iconCategory
      return keywordMatched && categoryMatched
    })
  }, [form.iconCategory, form.iconSearch])

  const handleUpdateSlugToMatchName = () => {
    setForm((previous) => ({ ...previous, slug: toProjectSlug(previous.name) }))
  }

  const handleCopyProjectSlug = async () => {
    const value = form.slug.trim()
    if (!value) {
      message.warning('Project slug is empty')
      return
    }

    try {
      await navigator.clipboard.writeText(value)
      message.success('Project slug copied')
    } catch (error) {
      console.error('Failed to copy project slug', error)
      message.error('Unable to copy project slug')
    }
  }

  const handleSave = async () => {
    if (!project) return
    if (!form.name.trim()) {
      message.warning('Project name is required')
      return
    }
    if (!form.slug.trim()) {
      message.warning('Project slug is required')
      return
    }
    if (form.projectGroupId == null) {
      message.warning('Project group is required')
      return
    }
    if (form.lifecycleId == null) {
      message.warning('Lifecycle is required')
      return
    }

    let parsedJson: Record<string, unknown> = {}
    if (project.json) {
      try {
        parsedJson = JSON.parse(project.json) as Record<string, unknown>
      } catch {
        parsedJson = {}
      }
    }

    const commandProject: ProjectDto = {
      ...project,
      name: form.name.trim(),
      slug: form.slug.trim(),
      isDisabled: !form.enabled,
      projectGroupId: form.projectGroupId,
      lifecycleId: form.lifecycleId,
      discreteChannelRelease: form.discreteChannelRelease,
      allowIgnoreChannelRules: form.allowIgnoreChannelRules,
      json: JSON.stringify({
        ...parsedJson,
        description: form.description,
      }),
      lastModified: new Date().toISOString(),
    }

    setSaving(true)
    try {
      const updated = await updateProject({ id: project.id, project: commandProject })
      setProject(updated)
      setSlugEditable(false)
      setForm((previous) => ({
        ...previous,
        name: updated.name ?? '',
        slug: updated.slug ?? '',
        enabled: !updated.isDisabled,
        description: parseProjectDescription(updated),
        projectGroupId: updated.projectGroupId ?? null,
        lifecycleId: updated.lifecycleId ?? null,
        discreteChannelRelease: !!updated.discreteChannelRelease,
        allowIgnoreChannelRules: !!updated.allowIgnoreChannelRules,
      }))
      message.success('Project settings saved')
    } catch (error) {
      console.error('Failed to save project settings', error)
      message.error('Failed to save project settings')
    } finally {
      setSaving(false)
    }
  }

  useSaveShortcut(isDirty && !saving ? handleSave : undefined)
  useUnsavedLeaveWarning(isDirty)

  if (!loading && !project) {
    return (
      <div className="mx-auto w-full max-w-[1160px] rounded-[14px] border border-black/[0.08] bg-white px-6 py-16 text-center text-[13.5px] text-[#71717a] shadow-card sq-data-enter">
        Project not found.
      </div>
    )
  }

  return (
    <div className="flex min-h-full flex-col sq-page-enter">
      <div>
          <ProjectPageHeader
            title="Project Settings"
            badge={
              isDirty ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200/90 bg-amber-50 px-2.5 py-0.5 text-[11.5px] font-medium text-amber-700 animate-fade-in">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                  Unsaved
                </span>
              ) : null
            }
            actions={
              <>
                <button
                  type="button"
                  className="sq-btn sq-btn-quiet sq-btn-sm"
                  disabled={loading}
                  onClick={() => {
                    const next = !allExpanded
                    setExpanded({
                      name: next,
                      enabled: next,
                      logo: next,
                      description: next,
                      projectGroup: next,
                      lifecycle: next,
                      discreteChannels: next,
                      ignoreChannelRules: next,
                    })
                  }}
                >
                  {allExpanded ? 'Collapse all' : 'Expand all'}
                </button>
                <button
                  type="button"
                  className="sq-btn sq-btn-primary min-w-[76px]"
                  disabled={loading || !isDirty || saving}
                  aria-busy={saving}
                  title="Save (⌘S)"
                  onClick={handleSave}
                >
                  {saving ? <><span className="sq-btn-spinner" aria-hidden />Saving…</> : 'Save'}
                </button>
                <Dropdown
                  menu={{ items: overflowMenuItems, onClick: handleOverflowClick }}
                  trigger={['click']}
                  placement="bottomRight"
                  disabled={loading || deletingProject}
                >
                  <button type="button" className="sq-btn sq-btn-icon" aria-label="Overflow Menu Button" disabled={loading || deletingProject}>
                    <MoreOutlined />
                  </button>
                </Dropdown>
              </>
            }
          />

          {loading ? (
            <CalmLoadingPlaceholder rows={4} minHeight={300} label="Loading project settings" variant="detail" />
          ) : (
            <div className="sq-data-enter">
              <DetailPanel
            title="Name"
            subtitle={(
              <span className="inline-flex flex-col leading-5">
                <span className="text-slate-700">{form.name}</span>
                <span className="text-xs text-slate-500">{form.slug}</span>
              </span>
            )}
            isOpen={expanded.name}
            onToggle={() => setExpanded((previous) => ({ ...previous, name: !previous.name }))}
          >
            <div className="max-w-[900px] grid gap-3">
              <div className="max-w-[720px]">
                <Input value={form.name} onChange={(event) => setForm((previous) => ({ ...previous, name: event.target.value }))} />
              </div>

              <div className="grid items-start gap-3" style={{ gridTemplateColumns: 'minmax(0, 720px) auto' }}>
                <div>
                  <label className="block text-[13px] leading-none font-medium text-slate-500 mb-2">Project slug</label>
                  <Input
                    value={form.slug}
                    disabled={!slugEditable}
                    onChange={(event) => setForm((previous) => ({ ...previous, slug: event.target.value }))}
                  />
                </div>

                <div className="flex items-center gap-1 pt-7">
                  <Button
                    type="text"
                    size="small"
                    aria-label="Change slug"
                    title="Change slug"
                    icon={<EditOutlined />}
                    onClick={() => setSlugEditable((previous) => !previous)}
                  />
                  <Button
                    type="text"
                    size="small"
                    aria-label="Update slug to match name"
                    title="Update slug to match name"
                    icon={<ReloadOutlined />}
                    onClick={handleUpdateSlugToMatchName}
                  />
                  <Button
                    type="text"
                    size="small"
                    aria-label="Copy slug"
                    title="Copy slug"
                    icon={<CopyOutlined />}
                    onClick={handleCopyProjectSlug}
                  />
                </div>
              </div>
            </div>
          </DetailPanel>

          <DetailPanel
            title="Enabled"
            subtitle={form.enabled ? 'Yes' : 'No'}
            isOpen={expanded.enabled}
            onToggle={() => setExpanded((previous) => ({ ...previous, enabled: !previous.enabled }))}
          >
            <div className="flex items-center gap-3">
              <Button type={form.enabled ? 'primary' : 'default'} size="small" onClick={() => setForm((previous) => ({ ...previous, enabled: true }))}>
                Enabled
              </Button>
              <Button type={!form.enabled ? 'primary' : 'default'} size="small" onClick={() => setForm((previous) => ({ ...previous, enabled: false }))}>
                Disabled
              </Button>
            </div>
          </DetailPanel>

          <DetailPanel
            title="Logo"
            subtitle="Choose an icon or upload a custom image."
            isOpen={expanded.logo}
            onToggle={() => setExpanded((previous) => ({ ...previous, logo: !previous.logo }))}
          >
            <div className="max-w-[900px]">
              <div className="flex items-end border-b border-slate-200 mb-3">
                <button
                  type="button"
                  className={[
                    'w-32 text-center pb-2 pt-0.5 text-[16px] font-semibold border-0 bg-transparent cursor-pointer transition-colors',
                    logoTab === 'icon' ? 'text-squid-blue border-b-4 border-squid-blue' : 'text-slate-500 hover:text-slate-700',
                  ].join(' ')}
                  onClick={() => setLogoTab('icon')}
                >
                  Icon
                </button>
                <button
                  type="button"
                  className={[
                    'w-32 text-center pb-2 pt-0.5 text-[16px] font-semibold border-0 bg-transparent cursor-pointer transition-colors',
                    logoTab === 'customImage' ? 'text-squid-blue border-b-4 border-squid-blue' : 'text-slate-500 hover:text-slate-700',
                  ].join(' ')}
                  onClick={() => setLogoTab('customImage')}
                >
                  Custom Image
                </button>
              </div>

              {logoTab === 'icon' ? (
                <div>
                  <div className="mb-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                      value={form.iconSearch}
                      onChange={(event) => setForm((previous) => ({ ...previous, iconSearch: event.target.value }))}
                      placeholder="Search icons..."
                      prefix={<SearchOutlined className="text-[#a1a1aa]" />}
                      allowClear
                    />
                    <Select
                      value={form.iconCategory}
                      onChange={(value) => setForm((previous) => ({ ...previous, iconCategory: value }))}
                      options={[{ value: '', label: 'All categories' }, ...iconCategoryOptions]}
                      className="w-full"
                    />
                  </div>

                  <div className="grid grid-cols-8 gap-2">
                    {filteredIcons.map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        aria-label={item.label}
                        className={[
                          'h-[50px] rounded-lg border text-[20px] flex items-center justify-center transition-colors',
                          form.selectedIcon === item.key
                            ? 'border-squid-blue text-squid-blue bg-blue-50'
                            : 'border-slate-200 bg-slate-100 text-slate-500 hover:text-squid-blue hover:border-squid-blue',
                        ].join(' ')}
                        onClick={() => setForm((previous) => ({ ...previous, selectedIcon: item.key }))}
                      >
                        {item.icon}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 pt-5">
                    {ICON_COLORS.map((color) => {
                      const active = form.iconColor === color
                      return (
                        <button
                          key={color}
                          type="button"
                          aria-label={color}
                          className="relative h-7 w-7 rounded-full border-0 bg-transparent p-0 cursor-pointer"
                          onClick={() => setForm((previous) => ({ ...previous, iconColor: color }))}
                        >
                          <span
                            className={[
                              'absolute inset-0 rounded-full transition-all',
                              active ? 'ring-2 ring-squid-blue ring-offset-2 ring-offset-white' : '',
                            ].join(' ')}
                          />
                          <span
                            className="absolute inset-[2px] rounded-full"
                            style={{ backgroundColor: color }}
                          />
                        </button>
                      )
                    })}
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5">
                  <div className="text-sm text-slate-700 mb-2">Upload a custom project logo</div>
                  <div className="text-xs text-slate-500 mb-3">Recommended square PNG with transparent background.</div>
                  <Button icon={<UploadOutlined />} disabled>
                    Upload image
                  </Button>
                </div>
              )}
            </div>
          </DetailPanel>

          <DetailPanel
            title="Description"
            subtitle={form.description || 'No project description provided'}
            subtitlePlaceholder={!form.description}
            isOpen={expanded.description}
            onToggle={() => setExpanded((previous) => ({ ...previous, description: !previous.description }))}
          >
            <Input.TextArea
              autoSize={{ minRows: 3, maxRows: 6 }}
              value={form.description}
              onChange={(event) => setForm((previous) => ({ ...previous, description: event.target.value }))}
              placeholder="Project description"
              className="max-w-[720px]"
            />
          </DetailPanel>

          <DetailPanel
            title="Project Group"
            subtitle={projectGroupName}
            isOpen={expanded.projectGroup}
            onToggle={() => setExpanded((previous) => ({ ...previous, projectGroup: !previous.projectGroup }))}
          >
            <Select
              value={form.projectGroupId ?? undefined}
              onChange={(value) => setForm((previous) => ({ ...previous, projectGroupId: value }))}
              options={projectGroups.map((item) => ({ value: item.id, label: item.name }))}
              style={{ width: 360 }}
            />
          </DetailPanel>

          <DetailPanel
            title="Lifecycle"
            subtitle={lifecycleName}
            isOpen={expanded.lifecycle}
            onToggle={() => setExpanded((previous) => ({ ...previous, lifecycle: !previous.lifecycle }))}
          >
            <Select
              value={form.lifecycleId ?? undefined}
              onChange={(value) => setForm((previous) => ({ ...previous, lifecycleId: value }))}
              options={lifecycles.map((item) => ({ value: item.id, label: item.name }))}
              style={{ width: 360 }}
            />
            <div className="text-xs text-slate-500 mt-2">
              Manage available lifecycles in{' '}
              <Link to={lifecycleListPath} className="text-squid-blue hover:underline">
                Lifecycle list
              </Link>
              .
            </div>
          </DetailPanel>

          <DetailPanel
            title="Discrete Channel Releases"
            subtitle="Choose whether channel releases are treated independently or across the entire project."
            isOpen={expanded.discreteChannels}
            onToggle={() => setExpanded((previous) => ({ ...previous, discreteChannels: !previous.discreteChannels }))}
          >
            <div className="max-w-[700px]">
              <Radio.Group
                value={form.discreteChannelRelease ? 'true' : 'false'}
                onChange={(event) => setForm((previous) => ({ ...previous, discreteChannelRelease: event.target.value === 'true' }))}
                className="grid gap-3"
              >
                <div>
                  <Radio value="false">
                    <span className="text-[13.5px] text-[#18181b]">Considered for the entire project <span className="text-[#a1a1aa]">(default)</span></span>
                  </Radio>
                  <div className="text-[12.5px] text-[#71717a] mt-1 pl-6">
                    Any channel release supersedes existing channel releases on the project dashboard.
                  </div>
                </div>

                <div>
                  <Radio value="true">
                    <span className="text-[13.5px] text-[#18181b]">Treat independently from other channels</span>
                  </Radio>
                  <div className="text-[12.5px] text-[#71717a] mt-1 pl-6">
                    Releases from different channels are tracked independently on the dashboard and when applying retention policies.
                  </div>
                </div>
              </Radio.Group>
            </div>
          </DetailPanel>

          <DetailPanel
            title="Allow Ignore Channel Rules"
            subtitle="Choose whether channel rules can be ignored when creating releases."
            isOpen={expanded.ignoreChannelRules}
            onToggle={() => setExpanded((previous) => ({ ...previous, ignoreChannelRules: !previous.ignoreChannelRules }))}
            hasBorder={false}
          >
            <div className="max-w-[700px]">
              <Radio.Group
                value={form.allowIgnoreChannelRules ? 'true' : 'false'}
                onChange={(event) => setForm((previous) => ({ ...previous, allowIgnoreChannelRules: event.target.value === 'true' }))}
                className="grid gap-3"
              >
                <div>
                  <Radio value="false">
                    <span className="text-[13.5px] text-[#18181b]">Channel rules cannot be ignored <span className="text-[#a1a1aa]">(default)</span></span>
                  </Radio>
                  <div className="text-[12.5px] text-[#71717a] mt-1 pl-6">
                    Enforces configured version and branch rules for every new release.
                  </div>
                </div>

                <div>
                  <Radio value="true">
                    <span className="text-[13.5px] text-[#18181b]">Channel rules can be ignored</span>
                  </Radio>
                  <div className="text-[12.5px] text-[#71717a] mt-1 pl-6">
                    Allows bypassing channel rules when creating releases.
                  </div>
                </div>
              </Radio.Group>

              {form.allowIgnoreChannelRules ? (
                <div className="mt-4 rounded-[10px] border border-amber-200 bg-amber-50/80 px-4 py-3">
                  <div className="flex items-start gap-2.5">
                    <WarningOutlined className="text-amber-600 mt-0.5" />
                    <div>
                      <div className="text-[13px] font-semibold text-amber-900">Not recommended for production pipelines</div>
                      <div className="text-[12.5px] text-amber-800 mt-0.5 leading-relaxed">
                        Bypassing channel rules can permit pre-release packages or untrusted Git references to be deployed to protected environments.
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </DetailPanel>
            </div>
          )}
        </div>

        <Modal
          open={showDeleteProjectModal}
          onCancel={handleCancelProjectDeletion}
          title="Are you sure you want to delete this project?"
          width={600}
          footer={[
            <button
              key="cancel"
              type="button"
              onClick={handleCancelProjectDeletion}
              disabled={deletingProject}
              className="sq-btn sq-btn-neutral mr-2"
            >
              Cancel
            </button>,
            <button
              key="delete"
              type="button"
              disabled={!canConfirmProjectDeletion || deletingProject}
              aria-busy={deletingProject}
              onClick={handleConfirmProjectDeletion}
              className="sq-btn sq-btn-destructive"
            >
              {deletingProject ? <><span className="sq-btn-spinner" aria-hidden />Deleting…</> : 'Delete project'}
            </button>,
          ]}
        >
          <div className="mb-4 rounded-[10px] border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-900">
            <div className="mb-1 flex items-center gap-2 font-semibold">
              <WarningOutlined className="text-rose-500" />
              <span>This is a destructive action</span>
            </div>
            <div>
              This action cannot be undone. This will permanently delete the {projectDisplayName} project
              and all of its contents, including releases and deployment history.
            </div>
          </div>

          <label className="mb-2 block text-[13px] font-medium text-[#18181b]">
            Type <strong className="font-semibold">{projectDisplayName}</strong> to confirm.
          </label>
          <Input
            autoFocus
            value={deleteProjectConfirmation}
            onChange={(event) => setDeleteProjectConfirmation(event.target.value)}
            placeholder={projectDisplayName}
          />
        </Modal>
    </div>
  )
}

export default ProjectSettings
