import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Button, Input, Select, message } from 'antd'
import { ExclamationCircleFilled } from '@ant-design/icons'
import { CalmLoadingPlaceholder } from 'components/ui/SmoothLoading'
import { useSaveShortcut, useUnsavedLeaveWarning } from 'components/ui/useSaveShortcut'
import { SettingsDetailPanel } from 'pages/settings/components/DetailFormTemplate'
import { useSpace } from 'contexts/SpaceContext'
import { useUnsavedChangesGuard } from 'contexts/UnsavedChangesContext'
import {
  getProjectTrigger,
  updateProjectTrigger,
  type ProjectTriggerDetail,
  type ProjectTriggerScope,
} from 'pages/apis/projectTrigger'
import { triggerErrorCode, triggerErrorMessage } from './projectTriggerUi'
import {
  buildExternalFeedConfiguration,
  buildExternalFeedSourceRows,
  externalFeedCreateRelease,
  externalFeedSourceKey,
  externalFeedSourceLabel,
  disabledExternalFeedSources,
  MAX_EXTERNAL_FEED_NAME_LENGTH,
  readExternalFeedConfiguration,
  sameExternalFeedSources,
  validateExternalFeedSources,
  type ExternalFeedSource,
} from './externalFeedTriggerModel'
import {
  CreateReleaseTriggerHistory,
  ExternalFeedLifecyclePreview,
  ExternalFeedSourcesPicker,
  TriggerGroupHeader,
  useExternalFeedLifecycle,
} from './externalFeedTriggerSections'
import { useExternalFeedTriggerOptions } from './useExternalFeedTriggerOptions'
import ProjectTriggerHistory from './ProjectTriggerHistory'

const panelKeys = ['name', 'description', 'channel', 'sources', 'lastExecution', 'lastRelease'] as const

type PanelKey = typeof panelKeys[number]

export interface ExternalFeedTriggerDetailHandle {
  save: () => Promise<void>
  expandAll: () => void
  collapseAll: () => void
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
  /** The trigger or project disappeared: leave the detail page instead of editing a stale revision. */
  onNotFound?: () => void
}

const ExternalFeedTriggerDetail = forwardRef<ExternalFeedTriggerDetailHandle, ExternalFeedTriggerDetailProps>(
  function ExternalFeedTriggerDetail(
    { trigger, scope, projectLifecycleId, canEdit, configurationWarning, onDirtyChange, onSavingChange, onSaved, onNotFound },
    ref,
  ) {
    const { space } = useSpace()
    const { projectName = '' } = useParams<{ projectName: string }>()
    const [base, setBase] = useState(trigger)
    const initialRead = useMemo(() => readExternalFeedConfiguration(base.configuration), [base.configuration])

    const [openPanels, setOpenPanels] = useState<Partial<Record<PanelKey, boolean>>>({})
    const [name, setName] = useState(trigger.name)
    const [description, setDescription] = useState(trigger.description ?? '')
    const [channelId, setChannelId] = useState<number | null>(initialRead.channelId)
    const [selectedKeys, setSelectedKeys] = useState<string[]>(initialRead.sources.map(externalFeedSourceKey))
    const [showMarkdownControls, setShowMarkdownControls] = useState(false)
    const [saving, setSaving] = useState(false)
    const [saveError, setSaveError] = useState('')
    const [reloadRequired, setReloadRequired] = useState(false)

    const options = useExternalFeedTriggerOptions(scope.projectId, scope.spaceId, channelId)

    const candidateKeys = useMemo(
      () => new Set(options.candidates.map(externalFeedSourceKey)),
      [options.candidates],
    )
    const unmatchedSources = useMemo(
      () => initialRead.sources.filter((source) => !candidateKeys.has(externalFeedSourceKey(source))),
      [initialRead.sources, candidateKeys],
    )
    const sourceRows = useMemo(
      () => buildExternalFeedSourceRows(options.candidates, channelId === initialRead.channelId ? unmatchedSources : []),
      [options.candidates, channelId, initialRead.channelId, unmatchedSources],
    )

    const sourceByKey = useMemo(() => {
      const map = new Map<string, ExternalFeedSource>()
      sourceRows.forEach((row) => map.set(row.key, {
        actionName: row.actionName,
        packageReferenceName: row.packageReferenceName,
      }))
      return map
    }, [sourceRows])

    useEffect(() => {
      if (options.loadingReferences || options.loadingFeeds) return
      const available = new Set(sourceRows.map((row) => row.key))
      setSelectedKeys((previous) => {
        const next = previous.filter((key) => available.has(key))
        return next.length === previous.length ? previous : next
      })
    }, [sourceRows, options.loadingReferences, options.loadingFeeds])

    useEffect(() => {
      const read = readExternalFeedConfiguration(trigger.configuration)
      setName(trigger.name)
      setDescription(trigger.description ?? '')
      setChannelId(read.channelId)
      setSelectedKeys(read.sources.map(externalFeedSourceKey))
      setBase(trigger)
      setReloadRequired(false)
      setSaveError('')
    }, [trigger])

    const selectedChannel = options.channels.find((channel) => channel.id === channelId)
    const lifecycleId = selectedChannel?.lifecycleId ?? projectLifecycleId ?? null
    const { phases, failed: lifecycleFailed } = useExternalFeedLifecycle(lifecycleId)

    const trimmedName = name.trim()
    const trimmedDescription = description.trim()
    const sortedSelected = selectedKeys.slice().sort().join('|')
    const sortedInitial = initialRead.sources.map(externalFeedSourceKey).sort().join('|')
    const nameChanged = trimmedName !== base.name.trim()
    const descriptionChanged = trimmedDescription !== (base.description ?? '').trim()
    const sourcesChanged = channelId !== initialRead.channelId || sortedSelected !== sortedInitial
    const dirty = nameChanged || descriptionChanged || sourcesChanged

    useEffect(() => { onDirtyChange?.(dirty) }, [dirty, onDirtyChange])
    useEffect(() => { onSavingChange?.(saving) }, [saving, onSavingChange])
    useUnsavedChangesGuard(dirty)
    useUnsavedLeaveWarning(dirty && !saving)

    const reloadRevision = useCallback(async () => {
      try {
        const latest = await getProjectTrigger({ ...scope, triggerId: trigger.id })
        if (!latest.isAvailable) {
          setSaveError('This trigger is no longer available for editing.')
          return
        }
        if (!nameChanged) setName(latest.name)
        if (!descriptionChanged) setDescription(latest.description ?? '')
        if (!sourcesChanged || latest.configuration == null) {
          const read = readExternalFeedConfiguration(latest.configuration)
          setChannelId(read.channelId)
          setSelectedKeys(read.sources.map(externalFeedSourceKey))
        }
        setBase(latest)
        setReloadRequired(false)
        setSaveError(latest.configuration == null
          ? 'The latest configuration is unavailable. Select a channel and package references before saving.'
          : `This trigger was changed elsewhere. Latest revision is ${latest.revision}. Review your changes and save again.`)
      } catch (error) {
        if (triggerErrorCode(error) === 404) {
          onNotFound?.()
          return
        }
        setSaveError('This trigger was changed elsewhere. Reload the latest revision to continue editing.')
      }
    }, [scope, trigger.id, nameChanged, descriptionChanged, sourcesChanged, onNotFound])

    const save = useCallback(async () => {
      if (!canEdit || saving || !dirty) return
      if (reloadRequired) {
        setSaving(true)
        try { await reloadRevision() } finally { setSaving(false) }
        return
      }
      if (!trimmedName) {
        setSaveError('Enter a name.')
        setOpenPanels((current) => ({ ...current, name: true }))
        return
      }
      if (trimmedName.length > MAX_EXTERNAL_FEED_NAME_LENGTH) {
        setSaveError(`Names must be ${MAX_EXTERNAL_FEED_NAME_LENGTH} characters or fewer.`)
        setOpenPanels((current) => ({ ...current, name: true }))
        return
      }
      if (channelId == null) {
        setSaveError('Select a channel.')
        setOpenPanels((current) => ({ ...current, channel: true }))
        return
      }
      if (options.loadingReferences || options.loadingFeeds || options.referenceError || options.feedError) {
        setSaveError('Wait for the package references and external feeds to load before saving.')
        setOpenPanels((current) => ({ ...current, sources: true }))
        return
      }

      const unselectable = sourceRows.find((row) => selectedKeys.includes(row.key) && !row.selectable)
      if (unselectable) {
        setSaveError(unselectable.note ?? 'One or more selected package references are not valid.')
        setOpenPanels((current) => ({ ...current, sources: true }))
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
      const disabledSources = disabledExternalFeedSources(sources, options.candidates)
      if (disabledSources.length > 0) {
        setSaveError(`These steps are disabled: ${disabledSources.map(externalFeedSourceLabel).join(', ')}. Remove them before saving.`)
        setOpenPanels((current) => ({ ...current, sources: true }))
        return
      }

      setSaving(true)
      setSaveError('')
      try {
        const configuration = base.configuration == null
          || channelId !== initialRead.channelId
          || !sameExternalFeedSources(sources, initialRead.sources)
          ? buildExternalFeedConfiguration(channelId, sources)
          : base.configuration
        await updateProjectTrigger({
          ...scope,
          ...externalFeedCreateRelease,
          triggerId: trigger.id,
          expectedRevision: base.revision,
          name: trimmedName,
          description: trimmedDescription || null,
          configuration,
        })
        message.success('Trigger updated.')
        onSaved?.()
      } catch (error) {
        if (triggerErrorCode(error) === 409) {
          setReloadRequired(true)
          await reloadRevision()
        } else if (triggerErrorCode(error) === 404) {
          onNotFound?.()
        } else {
          setSaveError(triggerErrorMessage(error, 'Failed to save the trigger.'))
        }
      } finally {
        setSaving(false)
      }
    }, [
      canEdit,
      saving,
      dirty,
      reloadRequired,
      reloadRevision,
      trimmedName,
      channelId,
      options.loadingReferences,
      options.loadingFeeds,
      options.referenceError,
      options.feedError,
      options.candidates,
      sourceRows,
      selectedKeys,
      sourceByKey,
      base.configuration,
      base.revision,
      initialRead.channelId,
      initialRead.sources,
      scope,
      trigger.id,
      trimmedDescription,
      onSaved,
      onNotFound,
    ])

    const setAllExpanded = (open: boolean) => {
      setOpenPanels(Object.fromEntries(panelKeys.map((key) => [key, open])))
    }

    useImperativeHandle(ref, () => ({ save, expandAll: () => setAllExpanded(true), collapseAll: () => setAllExpanded(false) }), [save])
    useSaveShortcut(canEdit && dirty && !saving ? () => { void save() } : undefined)

    const projectPath = `/${space.slug}/projects/${encodeURIComponent(projectName)}`
    const sourceCount = selectedKeys.length

    const nameSummary = name
    const descriptionSummary = description || 'Please enter a description for your trigger'
    const channelName = selectedChannel?.name ?? (channelId === initialRead.channelId ? base.channelName : null)
    const channelSummary = channelName
      ? `Latest packages in channel ${channelName} will be used to create the release`
      : options.loadingChannels
        ? 'Loading channel…'
        : 'No channel is configured for this trigger'
    const sourcesSummary = `${sourceCount} package${sourceCount === 1 ? '' : 's'} will be watched for updates`
    // Only warn about missing references once both reads finished cleanly; loading or a failed read proves nothing.
    const unmatchedWarning = !options.loadingReferences && !options.loadingFeeds && !options.referenceError && !options.feedError
      && channelId === initialRead.channelId && unmatchedSources.length > 0
      ? `These stored package references are no longer offered by the deployment process: ${
        unmatchedSources.map(externalFeedSourceLabel).join(', ')
      }. Replace or remove them before saving if the process changed.`
      : undefined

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
      >
        {children}
      </SettingsDetailPanel>
    )

    if (options.loadingChannels) {
      return <div className="px-6 py-5"><CalmLoadingPlaceholder label="Loading trigger details" variant="detail" /></div>
    }

    return (
      <div className="min-w-0 animate-step-enter">
        {trigger.isDisabled && (
          <div className="mx-6 my-4 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[13.5px] text-amber-800">
            <ExclamationCircleFilled className="text-amber-500" aria-hidden />
            <span>This trigger is currently disabled</span>
          </div>
        )}
        {configurationWarning && (
          <div className="px-6 pb-4"><Alert type="warning" showIcon message={configurationWarning} /></div>
        )}
        {saveError && <div className="px-6 pb-3"><Alert
          type="error"
          showIcon
          message={saveError}
          action={reloadRequired && <Button size="small" loading={saving} onClick={() => { void save() }}>Reload revision</Button>}
        /></div>}

        <div>
          {panel('name', 'Name', 'Enter a name for your release trigger.', nameSummary, (
            <div className="max-w-[640px] space-y-1.5">
              <label className="block text-[12px] text-[var(--sq-text-tertiary)]" htmlFor="trigger-detail-name">Release trigger name</label>
              <Input
                id="trigger-detail-name"
                value={name}
                maxLength={MAX_EXTERNAL_FEED_NAME_LENGTH}
                disabled={!canEdit}
                onChange={(event) => setName(event.target.value)}
              />
              <p className="m-0 text-[12px] leading-5 text-[var(--sq-text-tertiary)]">
                A short, memorable, unique name for this release trigger. Example: <em>Watch for new versions of our docker image</em>
              </p>
            </div>
          ))}

          {panel('description', 'Description', 'Enter a description for your trigger.', descriptionSummary, (
            <div className="max-w-[640px] space-y-1.5">
              <label className="block text-[12px] text-[var(--sq-text-tertiary)]" htmlFor="trigger-detail-description">Trigger description</label>
              <Input.TextArea
                id="trigger-detail-description"
                autoSize={{ minRows: 2, maxRows: 6 }}
                value={description}
                disabled={!canEdit}
                onChange={(event) => setDescription(event.target.value)}
              />
              {canEdit && (
                <button
                  type="button"
                  className="block text-[13px] text-[var(--sq-accent-text)] hover:underline"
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
          ), !description)}

          <TriggerGroupHeader title="Trigger Action" />

          {panel('channel', 'Channel',
            'Select the channel to use when selecting packages for the release',
            channelSummary,
            (
              <div className="space-y-3 text-[13.5px] text-[var(--sq-text-secondary)]">
                <Select
                  value={channelId ?? undefined}
                  onChange={(value) => {
                    setChannelId(value)
                    setSelectedKeys([])
                  }}
                  options={options.channels.map((channel) => ({ value: channel.id, label: channel.name }))}
                  loading={options.loadingChannels}
                  disabled={!canEdit}
                  placeholder="Select a channel"
                  className="max-w-[520px]"
                />
                <p className="m-0 text-[13px] text-[var(--sq-text-tertiary)]">
                  Releases will use this channel and the pushed package must satisfy the selected channel&apos;s versioning rules.
                </p>
                {options.channelError && <Alert type="error" showIcon message={options.channelError} />}
                <ExternalFeedLifecyclePreview lifecycleId={lifecycleId} phases={phases} failed={lifecycleFailed} />
              </div>
            ))}

          {panel('sources', 'Trigger sources',
            'Select the packages that will be used to trigger release creation.',
            sourcesSummary,
            (
              <ExternalFeedSourcesPicker
                rows={sourceRows}
                selectedKeys={selectedKeys}
                onSelectedKeysChange={setSelectedKeys}
                selectionDisabled={!canEdit}
                loading={options.loadingReferences}
                emptyText="No package references are stored in this configuration."
                loadingText="Loading package references…"
                noMatchText="No package references match your search."
                referenceError={options.referenceError}
                onReloadReferences={options.reloadReferences}
                feedError={options.feedError}
                onReloadFeeds={options.reloadFeeds}
                unmatchedWarning={unmatchedWarning}
              />
            ))}

          <ProjectTriggerHistory
            {...scope}
            triggerId={trigger.id}
            showRunHistory={false}
            renderSummary={(summary) => (
              <CreateReleaseTriggerHistory
                {...summary}
                trigger={base}
                projectPath={projectPath}
                openPanel={(key) => !!openPanels[key]}
                onTogglePanel={(key) => setOpenPanels((current) => ({ ...current, [key]: !current[key] }))}
              />
            )}
          />
        </div>
      </div>
    )
  },
)

export default ExternalFeedTriggerDetail
