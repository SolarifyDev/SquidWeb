import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { Link, useParams } from 'react-router-dom'
import { Alert, Checkbox, Input, Select, Table, Tag, message } from 'antd'
import {
  CaretDownFilled,
  ExclamationCircleFilled,
  ExportOutlined,
  NodeIndexOutlined,
  SearchOutlined,
} from '@ant-design/icons'
import { CalmLoadingPlaceholder } from 'components/ui/SmoothLoading'
import { SettingsDetailPanel } from 'pages/settings/components/DetailFormTemplate'
import { useSpace } from 'contexts/SpaceContext'
import { useUnsavedChangesGuard } from 'contexts/UnsavedChangesContext'
import { getLifecycles } from 'pages/apis/lifecycle'
import {
  getProjectTriggerHistory,
  updateProjectTrigger,
  type ProjectTriggerDetail,
  type ProjectTriggerRun,
  type ProjectTriggerScope,
} from 'pages/apis/projectTrigger'
import { getRelease, type ReleaseDto } from 'pages/apis/release'
import {
  formatTriggerDate,
  triggerErrorCode,
  triggerErrorMessage,
  triggerRunStates,
} from './projectTriggerUi'
import {
  buildExternalFeedConfiguration,
  externalFeedCreateRelease,
  externalFeedSourceKey,
  readExternalFeedConfiguration,
  sameExternalFeedSources,
  validateExternalFeedSources,
  type ExternalFeedSource,
} from './externalFeedTriggerModel'
import { useExternalFeedTriggerOptions } from './useExternalFeedTriggerOptions'

const panelKeys = ['name', 'description', 'channel', 'sources', 'lastExecution', 'lastRelease'] as const

type PanelKey = typeof panelKeys[number]

function DetailValue({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-[13px] text-[var(--sq-text-tertiary)]">{label}</dt>
      <dd className="m-0 min-w-0 text-[13.5px] text-[var(--sq-text-secondary)]">{children}</dd>
    </>
  )
}

export interface ExternalFeedTriggerDetailHandle {
  save: () => Promise<void>
}

interface ExternalFeedTriggerDetailProps {
  trigger: ProjectTriggerDetail
  scope: ProjectTriggerScope
  projectLifecycleId?: number
  canEdit: boolean
  configurationWarning?: string
  onDirtyChange?: (dirty: boolean) => void
  onSavingChange?: (saving: boolean) => void
  onSaved?: () => void
}

const ExternalFeedTriggerDetail = forwardRef<ExternalFeedTriggerDetailHandle, ExternalFeedTriggerDetailProps>(
  function ExternalFeedTriggerDetail(
    { trigger, scope, projectLifecycleId, canEdit, configurationWarning, onDirtyChange, onSavingChange, onSaved },
    ref,
  ) {
    const { space } = useSpace()
    const { projectName = '' } = useParams<{ projectName: string }>()
    const initialRead = useMemo(() => readExternalFeedConfiguration(trigger.configuration), [trigger.configuration])

    const [openPanels, setOpenPanels] = useState<Partial<Record<PanelKey, boolean>>>({})
    const [name, setName] = useState(trigger.name)
    const [description, setDescription] = useState(trigger.description ?? '')
    const [channelId, setChannelId] = useState<number | null>(initialRead.channelId)
    const [selectedKeys, setSelectedKeys] = useState<string[]>(initialRead.sources.map(externalFeedSourceKey))
    const [sourceQuery, setSourceQuery] = useState('')
    const [showMarkdownControls, setShowMarkdownControls] = useState(false)
    const [saving, setSaving] = useState(false)
    const [saveError, setSaveError] = useState('')

    const [channelLifecycleId, setChannelLifecycleId] = useState<number | null>(null)
    const [phases, setPhases] = useState<{ id: number; name: string }[] | null>(null)
    const [lifecycleFailed, setLifecycleFailed] = useState(false)

    const [runs, setRuns] = useState<ProjectTriggerRun[]>([])
    const [historyLoading, setHistoryLoading] = useState(true)
    const [historyError, setHistoryError] = useState('')
    const [release, setRelease] = useState<ReleaseDto | null>(null)

    const options = useExternalFeedTriggerOptions(scope.projectId, scope.spaceId, channelId)

    const sourceRows = useMemo(() => {
      return options.candidates.map((candidate) => ({
        key: externalFeedSourceKey(candidate),
        packageReferenceName: candidate.packageReferenceName,
        actionName: candidate.actionName,
        source: {
          actionName: candidate.actionName,
          packageReferenceName: candidate.packageReferenceName,
        } satisfies ExternalFeedSource,
      }))
    }, [options.candidates])

    const sourceByKey = useMemo(() => {
      const map = new Map<string, ExternalFeedSource>()
      sourceRows.forEach((row) => map.set(row.key, row.source))
      return map
    }, [sourceRows])

    useEffect(() => {
      if (options.loadingReferences || sourceRows.length === 0) return
      const available = new Set(sourceRows.map((row) => row.key))
      setSelectedKeys((previous) => {
        const next = previous.filter((key) => available.has(key))
        return next.length === previous.length ? previous : next
      })
    }, [sourceRows, options.loadingReferences])

    useEffect(() => {
      const read = readExternalFeedConfiguration(trigger.configuration)
      setName(trigger.name)
      setDescription(trigger.description ?? '')
      setChannelId(read.channelId)
      setSelectedKeys(read.sources.map(externalFeedSourceKey))
      setSaveError('')
    }, [trigger.id, trigger.revision, trigger.name, trigger.description, trigger.configuration])

    const selectedChannel = options.channels.find((channel) => channel.id === channelId)
    useEffect(() => {
      const lifecycleId = selectedChannel?.lifecycleId ?? projectLifecycleId ?? null
      setChannelLifecycleId(lifecycleId)
      setLifecycleFailed(false)
      setPhases(null)
      if (lifecycleId == null) return
      const controller = new AbortController()
      getLifecycles({ pageSize: 1000 }, { signal: controller.signal })
        .then(({ lifecycles }) => {
          if (controller.signal.aborted) return
          const lifecycle = lifecycles.find((item) => item.id === lifecycleId)
          setPhases((lifecycle?.phases ?? []).slice().sort((left, right) => left.sortOrder - right.sortOrder))
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setLifecycleFailed(true)
            setPhases([])
          }
        })
      return () => controller.abort()
    }, [selectedChannel?.lifecycleId, projectLifecycleId])

    useEffect(() => {
      const controller = new AbortController()
      let cancelled = false
      setHistoryLoading(true)
      setHistoryError('')
      setRuns([])
      setRelease(null)

      getProjectTriggerHistory(
        { ...scope, triggerId: trigger.id, pageIndex: 1, pageSize: 50 },
        { signal: controller.signal },
      )
        .then(({ items }) => {
          if (controller.signal.aborted) return
          const ordered = items.slice().sort((left, right) => right.observedAt.localeCompare(left.observedAt))
          setRuns(ordered)
          const lastReleaseRun = ordered.find((run) => run.releaseId != null)
          if (lastReleaseRun?.releaseId == null) return
          getRelease(lastReleaseRun.releaseId)
            .then((value) => { if (!cancelled) setRelease(value) })
            .catch(() => { if (!cancelled) setRelease(null) })
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted) setHistoryError(triggerErrorMessage(error, 'Failed to load trigger history.'))
        })
        .finally(() => {
          if (!controller.signal.aborted) setHistoryLoading(false)
        })

      return () => { cancelled = true; controller.abort() }
    }, [scope, trigger.id])

    const trimmedName = name.trim()
    const trimmedDescription = description.trim()
    const sortedSelected = selectedKeys.slice().sort().join('|')
    const sortedInitial = initialRead.sources.map(externalFeedSourceKey).sort().join('|')
    const dirty = trimmedName !== trigger.name.trim()
      || trimmedDescription !== (trigger.description ?? '').trim()
      || channelId !== initialRead.channelId
      || sortedSelected !== sortedInitial

    useEffect(() => { onDirtyChange?.(dirty) }, [dirty, onDirtyChange])
    useEffect(() => { onSavingChange?.(saving) }, [saving, onSavingChange])
    useUnsavedChangesGuard(dirty)

    const save = async () => {
      if (!canEdit || saving) return
      if (channelId == null) {
        setSaveError('Select a channel.')
        setOpenPanels((current) => ({ ...current, channel: true }))
        return
      }
      const sources = selectedKeys
        .map((key) => sourceByKey.get(key))
        .filter((source): source is ExternalFeedSource => source != null)
      const sourceProblem = validateExternalFeedSources(sources)
      if (sourceProblem) {
        setSaveError(sourceProblem)
        setOpenPanels((current) => ({ ...current, sources: true }))
        return
      }

      setSaving(true)
      setSaveError('')
      try {
        const configurationChanged = trigger.configuration == null
          || channelId !== initialRead.channelId
          || !sameExternalFeedSources(sources, initialRead.sources)
        await updateProjectTrigger({
          ...scope,
          ...externalFeedCreateRelease,
          triggerId: trigger.id,
          expectedRevision: trigger.revision,
          name: trimmedName,
          description: trimmedDescription || null,
          configuration: configurationChanged
            ? buildExternalFeedConfiguration(channelId, sources)
            : trigger.configuration!,
        })
        message.success('Trigger updated.')
        onSaved?.()
      } catch (error) {
        setSaveError(triggerErrorCode(error) === 409
          ? 'This trigger was changed elsewhere. Reload the page to continue.'
          : triggerErrorMessage(error, 'Failed to save the trigger.'))
      } finally {
        setSaving(false)
      }
    }

    useImperativeHandle(ref, () => ({ save }), [save])

    const toggleAll = () => {
      const allExpanded = panelKeys.every((key) => openPanels[key])
      setOpenPanels(Object.fromEntries(panelKeys.map((key) => [key, !allExpanded])))
    }
    const allExpanded = panelKeys.every((key) => openPanels[key])

    const latestRun = runs[0]
    const lastReleaseRun = runs.find((run) => run.releaseId != null)
    const latestOutcome = latestRun ? triggerRunStates[latestRun.status]?.label ?? latestRun.status : '—'
    const projectPath = `/${space.slug}/projects/${encodeURIComponent(projectName)}`
    const sourceCount = selectedKeys.length
    const filteredSourceRows = sourceRows.filter((row) => {
      const query = sourceQuery.trim().toLowerCase()
      if (!query) return true
      return row.packageReferenceName.toLowerCase().includes(query) || row.actionName.toLowerCase().includes(query)
    })

    const nameSummary = trigger.name
    const descriptionSummary = trigger.description || 'Please enter a description for your trigger'
    const channelName = selectedChannel?.name ?? trigger.channelName ?? null
    const channelSummary = channelName
      ? `Latest packages in channel ${channelName} will be used to create the release`
      : options.loadingChannels
        ? 'Loading channel…'
        : 'No channel is configured for this trigger'
    const sourcesSummary = `${sourceCount} package${sourceCount === 1 ? '' : 's'} will be watched for updates`
    const executionSummary = latestRun
      ? `${latestOutcome} · ${formatTriggerDate(latestRun.observedAt)}`
      : 'This trigger hasn\'t executed yet.'
    const releaseSummary = lastReleaseRun?.releaseId != null
      ? `Release ${release?.version ?? `#${lastReleaseRun.releaseId}`} on ${formatTriggerDate(lastReleaseRun.observedAt)}`
      : 'This trigger hasn\'t created a release yet.'

    const panel = (
      key: PanelKey,
      title: string,
      prompt: string,
      summary: ReactNode,
      children: ReactNode,
      summaryPlaceholder = false,
    ) => (
      <SettingsDetailPanel
        title={title}
        subtitle={openPanels[key] ? prompt : summary}
        subtitlePlaceholder={!openPanels[key] && summaryPlaceholder}
        isOpen={!!openPanels[key]}
        onToggle={() => setOpenPanels((current) => ({ ...current, [key]: !current[key] }))}
        chevronClassName="text-sky-500"
      >
        {children}
      </SettingsDetailPanel>
    )

    const groupHeader = (title: string) => (
      <div className="border-y border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)]/60 px-6 py-2">
        <h2 className="m-0 text-[13px] font-semibold text-[var(--sq-text-secondary)]">{title}</h2>
      </div>
    )

    if (options.loadingChannels && historyLoading) {
      return <div className="px-6 py-5"><CalmLoadingPlaceholder label="Loading trigger details" variant="detail" /></div>
    }

    return (
      <div className="min-w-0 animate-step-enter">
        <div className="flex items-center justify-end px-6 py-2">
          <button
            type="button"
            className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--sq-text-secondary)] hover:underline"
            onClick={toggleAll}
          >
            {allExpanded ? 'Collapse all' : 'Expand all'}
          </button>
        </div>

        {trigger.isDisabled && (
          <div className="mx-6 mb-4 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[13.5px] text-amber-800">
            <ExclamationCircleFilled className="text-amber-500" aria-hidden />
            <span>This trigger is currently disabled</span>
          </div>
        )}
        {configurationWarning && (
          <div className="px-6 pb-4"><Alert type="warning" showIcon message={configurationWarning} /></div>
        )}
        {saveError && <div className="px-6 pb-3"><Alert type="error" showIcon message={saveError} /></div>}

        <div className="border-t border-[var(--sq-border-hairline)]">
          {panel('name', 'Name', 'Enter a name for your release trigger.', nameSummary, (
            <div className="max-w-[520px] space-y-1.5">
              <label className="block text-[12px] text-[var(--sq-text-tertiary)]" htmlFor="trigger-detail-name">Release trigger name</label>
              <div className="border-b border-[#d4d4d8] pb-0.5">
                <Input
                  id="trigger-detail-name"
                  variant="borderless"
                  value={name}
                  disabled={!canEdit}
                  onChange={(event) => setName(event.target.value)}
                  className="rounded-none px-0 text-[14px]"
                />
              </div>
              <p className="m-0 text-[12px] leading-5 text-[var(--sq-text-tertiary)]">
                A short, memorable, unique name for this release trigger. Example: <em>Watch for new versions of our docker image</em>
              </p>
            </div>
          ))}

          {panel('description', 'Description', 'Enter a description for your trigger.', descriptionSummary, (
            <div className="max-w-[520px] space-y-1.5">
              <label className="block text-[12px] text-[var(--sq-text-tertiary)]" htmlFor="trigger-detail-description">Trigger description</label>
              <div className="border-b border-[#d4d4d8] pb-0.5">
                <Input.TextArea
                  id="trigger-detail-description"
                  variant="borderless"
                  autoSize={{ minRows: 1, maxRows: 6 }}
                  value={description}
                  disabled={!canEdit}
                  onChange={(event) => setDescription(event.target.value)}
                  className="rounded-none px-0 text-[14px]"
                />
              </div>
              {canEdit && (
                <button
                  type="button"
                  className="block text-[13px] text-squid-blue hover:underline"
                  onClick={() => setShowMarkdownControls((value) => !value)}
                >
                  {showMarkdownControls ? 'Hide markdown controls' : 'Show markdown controls'}
                </button>
              )}
              {showMarkdownControls && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {[
                    ['Bold', '**bold**'],
                    ['Italic', '*italic*'],
                    ['Code', '`code`'],
                    ['Link', '[text](url)'],
                    ['List', '- item'],
                  ].map(([label, token]) => (
                    <button
                      key={label}
                      type="button"
                      className="rounded border border-[var(--sq-border-hairline)] px-2 py-1 text-[12px] text-[var(--sq-text-secondary)] hover:bg-[var(--sq-bg-hover)]"
                      onClick={() => setDescription((value) => `${value}${value ? ' ' : ''}${token}`)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ), !trigger.description)}

          {groupHeader('Trigger Action')}

          {panel('channel', 'Channel',
            'Select the channel to use when selecting packages for the release',
            channelSummary,
            (
              <div className="space-y-3 text-[13.5px] text-[var(--sq-text-secondary)]">
                <div className="max-w-[520px] border-b border-[#d4d4d8]">
                  <Select
                    value={channelId ?? undefined}
                    onChange={(value) => setChannelId(value)}
                    options={options.channels.map((channel) => ({ value: channel.id, label: channel.name }))}
                    loading={options.loadingChannels}
                    disabled={!canEdit}
                    variant="borderless"
                    placeholder="Select a channel"
                    suffixIcon={<CaretDownFilled className="text-squid-blue" />}
                    className="w-full [&_.ant-select-selector]:!px-0"
                  />
                </div>
                <p className="m-0 text-[13px] text-[var(--sq-text-tertiary)]">
                  Releases will use this channel and the pushed package must satisfy the selected channel&apos;s versioning rules.
                </p>
                {options.channelError && <Alert type="error" showIcon message={options.channelError} />}
                <div className="rounded-md border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] p-4">
                  <div className="text-[15px] font-semibold text-[var(--sq-text-primary)]">Lifecycle preview</div>
                  <div className="mt-1 text-[13px] text-[var(--sq-text-secondary)]">
                    Here&apos;s how releases created by this trigger will be deployed:
                  </div>
                  {channelLifecycleId == null ? (
                    <p className="mb-0 mt-3 text-[13px] text-[var(--sq-text-tertiary)]">This channel uses the project lifecycle.</p>
                  ) : lifecycleFailed ? (
                    <p className="mb-0 mt-3 text-[13px] text-[var(--sq-text-tertiary)]">Lifecycle preview is unavailable.</p>
                  ) : phases == null ? (
                    <p className="mb-0 mt-3 text-[13px] text-[var(--sq-text-tertiary)]">Loading lifecycle…</p>
                  ) : phases.length === 0 ? (
                    <p className="mb-0 mt-3 text-[13px] text-[var(--sq-text-tertiary)]">This lifecycle has no phases yet.</p>
                  ) : (
                    <ol className="m-0 mt-3 list-none p-0">
                      {phases.map((phase, index) => (
                        <li key={phase.id} className="relative flex items-center gap-3 py-1 text-[12px] font-semibold uppercase tracking-wide text-[var(--sq-text-secondary)]">
                          {index < phases.length - 1 && (
                            <span className="absolute left-[5px] top-[16px] h-[16px] w-px bg-[var(--sq-border-strong)]" aria-hidden />
                          )}
                          <span className="h-[11px] w-[11px] shrink-0 bg-slate-400" aria-hidden />
                          <span>{phase.name}</span>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
                <Link
                  to={`/${space.slug}/lifecycles`}
                  className="inline-flex items-center gap-1 text-sm text-squid-blue hover:underline"
                >
                  Edit lifecycle <ExportOutlined className="text-[11px]" aria-hidden />
                </Link>
              </div>
            ))}

          {panel('sources', 'Trigger sources',
            'Select the packages that will be used to trigger release creation.',
            sourcesSummary,
            (
              <div className="space-y-3">
                <Input
                  allowClear
                  value={sourceQuery}
                  onChange={(event) => setSourceQuery(event.target.value)}
                  placeholder="Search by step or package name"
                  className="max-w-[420px]"
                  suffix={<SearchOutlined className="text-[var(--sq-text-tertiary)]" />}
                />
                {options.referenceError && <Alert type="error" showIcon message={options.referenceError} />}
                <Table
                  size="small"
                  rowKey="key"
                  pagination={false}
                  dataSource={filteredSourceRows}
                  loading={options.loadingReferences}
                  locale={{
                    emptyText: sourceQuery
                      ? 'No package references match your search.'
                      : options.loadingReferences
                        ? 'Loading package references…'
                        : 'No package references are stored in this configuration.',
                  }}
                  columns={[
                    {
                      title: 'Package',
                      dataIndex: 'packageReferenceName',
                      render: (value: string, row) => (
                        <span className="inline-flex items-center gap-2">
                          <Checkbox
                            checked={selectedKeys.includes(row.key)}
                            disabled={!canEdit}
                            onChange={(event) => {
                              setSelectedKeys((current) => event.target.checked
                                ? [...current, row.key]
                                : current.filter((key) => key !== row.key))
                            }}
                          />
                          {value}
                        </span>
                      ),
                    },
                    {
                      title: 'Step',
                      dataIndex: 'actionName',
                      render: (value: string) => (
                        <span className="inline-flex items-center gap-2">
                          <NodeIndexOutlined className="text-squid-blue" aria-hidden />
                          {value}
                        </span>
                      ),
                    },
                  ]}
                />
                <p className="m-0 text-xs text-[var(--sq-text-tertiary)]">
                  New versions of any of the container images or Helm Charts you select will trigger release creation.
                </p>
              </div>
            ))}

          {groupHeader('History')}

          {panel('lastExecution', 'Last Trigger Execution',
            'See details about the most recent trigger execution.',
            executionSummary,
            historyError ? (
              <Alert type="error" showIcon message={historyError} />
            ) : historyLoading ? (
              <CalmLoadingPlaceholder rows={2} minHeight={80} label="Loading trigger history" />
            ) : !latestRun ? (
              <p className="m-0 text-[13.5px] text-[var(--sq-text-secondary)]">
                This trigger hasn&apos;t executed yet. Squid will run it every minute to check for new versions of the packages you&apos;ve selected.
              </p>
            ) : (
              <dl className="m-0 grid grid-cols-[160px_minmax(0,1fr)] gap-x-4 gap-y-2">
                <DetailValue label="Outcome:">
                  <Tag color={triggerRunStates[latestRun.status]?.color}>{latestOutcome}</Tag>
                </DetailValue>
                <DetailValue label="Reason:">{latestRun.reason ?? '—'}</DetailValue>
                <DetailValue label="Last executed at:">{formatTriggerDate(latestRun.observedAt)}</DetailValue>
                <DetailValue label="Discovered packages:">
                  {latestRun.discoveredPackages?.length ? (
                    <div className="flex flex-wrap gap-1.5">
                      {latestRun.discoveredPackages.map((pkg, index) => (
                        <Tag
                          key={`${pkg.feedId ?? 'feed'}:${pkg.packageReferenceName ?? pkg.actionName ?? 'package'}:${pkg.version}:${index}`}
                          className="m-0"
                        >
                          {pkg.packageId ?? pkg.packageReferenceName ?? pkg.actionName ?? 'package'}: {pkg.version}
                        </Tag>
                      ))}
                    </div>
                  ) : '—'}
                </DetailValue>
              </dl>
            ))}

          {panel('lastRelease', 'Last Release Created',
            'See details about the most recent trigger execution that resulted in a new release.',
            releaseSummary,
            lastReleaseRun?.releaseId == null ? (
              <p className="m-0 text-[13.5px] text-[var(--sq-text-secondary)]">This trigger hasn&apos;t created a release yet.</p>
            ) : (
              <p className="m-0 text-[13.5px] text-[var(--sq-text-secondary)]">
                <Link
                  className="text-squid-blue hover:underline"
                  to={`${projectPath}/releases/by-id/${lastReleaseRun.releaseId}`}
                >
                  Release {release?.version ?? `#${lastReleaseRun.releaseId}`}
                </Link>
                {' '}on {formatTriggerDate(release?.assembled ?? lastReleaseRun.observedAt)}
              </p>
            ))}
        </div>
      </div>
    )
  },
)

export default ExternalFeedTriggerDetail
