import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Checkbox, Input, Select, message } from 'antd'
import { InfoCircleOutlined } from '@ant-design/icons'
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
  externalFeedCreateRelease,
  externalFeedSourceKey,
  externalFeedSourceLabel,
  MAX_EXTERNAL_FEED_NAME_LENGTH,
  readExternalFeedConfiguration,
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
  onLatest?: (latest: ProjectTriggerDetail) => void
  /** The trigger or project disappeared: leave the detail page instead of editing a stale revision. */
  onNotFound?: () => void
}

const ExternalFeedTriggerDetail = forwardRef<ExternalFeedTriggerDetailHandle, ExternalFeedTriggerDetailProps>(
  function ExternalFeedTriggerDetail(
    { trigger, scope, projectLifecycleId, canEdit, configurationWarning, onDirtyChange, onSavingChange, onSaved, onLatest, onNotFound },
    ref,
  ) {
    const { space } = useSpace()
    const { projectName = '' } = useParams<{ projectName: string }>()
    const [base, setBase] = useState(trigger)
    const syncedLatestRef = useRef<ProjectTriggerDetail | null>(null)
    const initialRead = useMemo(() => readExternalFeedConfiguration(base.configuration), [base.configuration])

    const [openPanels, setOpenPanels] = useState<Partial<Record<PanelKey, boolean>>>({})
    const [name, setName] = useState(trigger.name)
    const [description, setDescription] = useState(trigger.description ?? '')
    const [channelId, setChannelId] = useState<number | null>(initialRead.channelId)
    const [useDefaultReleaseVersioning, setUseDefaultReleaseVersioning] = useState(initialRead.useDefaultReleaseVersioning)
    const [saving, setSaving] = useState(false)
    const [saveError, setSaveError] = useState('')
    const [reloadRequired, setReloadRequired] = useState(false)

    const options = useExternalFeedTriggerOptions(scope.projectId, scope.spaceId, channelId, initialRead)

    const { sourceRows, unmatchedSources, selectedKeys, setSelectedKeys, sourcesChanged, prepareConfiguration } = options

    useEffect(() => {
      if (syncedLatestRef.current === trigger) return
      syncedLatestRef.current = null
      const read = readExternalFeedConfiguration(trigger.configuration)
      setName(trigger.name)
      setDescription(trigger.description ?? '')
      setChannelId(read.channelId)
      setSelectedKeys(read.sources.map(externalFeedSourceKey))
      setUseDefaultReleaseVersioning(read.useDefaultReleaseVersioning)
      setBase(trigger)
      setReloadRequired(false)
      setSaveError('')
    }, [trigger])

    const selectedChannel = options.channels.find((channel) => channel.id === channelId)
    const channelOptions = useMemo(() => {
      const byId = new Map(options.channels.map((channel) => [channel.id, channel.name]))
      if (channelId != null && !byId.has(channelId)) {
        const fallbackName = channelId === initialRead.channelId ? base.channelName : null
        byId.set(channelId, fallbackName ?? `Channel #${channelId}`)
      }
      return Array.from(byId, ([value, label]) => ({ value, label }))
    }, [options.channels, channelId, initialRead.channelId, base.channelName])
    const lifecycleId = selectedChannel?.lifecycleId ?? projectLifecycleId ?? null
    const { phases, failed: lifecycleFailed } = useExternalFeedLifecycle(lifecycleId)

    const trimmedName = name.trim()
    const trimmedDescription = description.trim()
    const nameChanged = trimmedName !== base.name.trim()
    const descriptionChanged = trimmedDescription !== (base.description ?? '').trim()
    const versioningChanged = useDefaultReleaseVersioning !== initialRead.useDefaultReleaseVersioning
    const editingDisabled = !canEdit || saving || reloadRequired
    const dirty = nameChanged || descriptionChanged || sourcesChanged || versioningChanged

    useEffect(() => { onDirtyChange?.(dirty) }, [dirty, onDirtyChange])
    useEffect(() => { onSavingChange?.(saving) }, [saving, onSavingChange])
    useUnsavedChangesGuard(dirty && !saving)
    useUnsavedLeaveWarning(dirty && !saving)

    const reloadRevision = useCallback(async () => {
      try {
        const latest = await getProjectTrigger({ ...scope, triggerId: trigger.id })
        syncedLatestRef.current = latest
        setBase(latest)
        setReloadRequired(false)
        onLatest?.(latest)
        if (!latest.isAvailable) {
          setSaveError('This trigger is no longer available for editing.')
          return
        }
        if (!nameChanged) setName(latest.name)
        if (!descriptionChanged) setDescription(latest.description ?? '')
        const read = readExternalFeedConfiguration(latest.configuration)
        if (!sourcesChanged || latest.configuration == null) {
          setChannelId(read.channelId)
          setSelectedKeys(read.sources.map(externalFeedSourceKey))
        }
        if (!versioningChanged || latest.configuration == null) {
          setUseDefaultReleaseVersioning(read.useDefaultReleaseVersioning)
        }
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
    }, [scope, trigger.id, nameChanged, descriptionChanged, sourcesChanged, versioningChanged, onLatest, onNotFound])

    const handleReloadRevision = useCallback(async () => {
      if (saving) return
      setSaving(true)
      try {
        await reloadRevision()
      } finally {
        setSaving(false)
      }
    }, [saving, reloadRevision])

    const save = useCallback(async () => {
      if (!canEdit || saving || (!dirty && !reloadRequired)) return
      if (reloadRequired) {
        await handleReloadRevision()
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
      if (options.sourceOptionsUnavailable) {
        setSaveError(options.loadingCandidates
          ? 'Wait for channels, package references and external feeds to load before saving.'
          : 'Resolve channel, package reference, or external feed loading errors before saving.')
        setOpenPanels((current) => ({ ...current, channel: true, sources: true }))
        return
      }

      const { configuration, problem } = prepareConfiguration(channelId, base.configuration, useDefaultReleaseVersioning)
      if (!configuration) {
        setSaveError(problem)
        setOpenPanels((current) => ({ ...current, sources: true }))
        return
      }

      setSaving(true)
      setSaveError('')
      try {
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
      handleReloadRevision,
      reloadRevision,
      trimmedName,
      channelId,
      options.sourceOptionsUnavailable,
      options.loadingCandidates,
      prepareConfiguration,
      useDefaultReleaseVersioning,
      base.configuration,
      base.revision,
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
        {base.isDisabled && (
          <div className="flex items-center gap-2 border-b border-amber-200/90 bg-amber-50 px-6 py-2.5 text-[13px] text-amber-800">
            <InfoCircleOutlined aria-hidden />
            <span>This trigger is currently disabled</span>
          </div>
        )}
        {configurationWarning && (
          <div className="px-6 pt-4"><Alert type="warning" showIcon message={configurationWarning} /></div>
        )}
        {saveError && <div className="px-6 pt-4"><Alert
          type="error"
          showIcon
          message={saveError}
          action={reloadRequired && (
            <button
              type="button"
              className="sq-btn sq-btn-neutral sq-btn-sm"
              disabled={saving}
              aria-busy={saving}
              onClick={() => { void handleReloadRevision() }}
            >
              {saving ? <><span className="sq-btn-spinner" aria-hidden />Reloading…</> : 'Reload revision'}
            </button>
          )}
        /></div>}

        <div>
          {panel('name', 'Name', 'Enter a name for your release trigger.', nameSummary, (
            <div className="max-w-[640px] space-y-1.5">
              <label className="block text-[12px] text-[var(--sq-text-tertiary)]" htmlFor="trigger-detail-name">Release trigger name</label>
              <Input
                id="trigger-detail-name"
                value={name}
                maxLength={MAX_EXTERNAL_FEED_NAME_LENGTH}
                disabled={editingDisabled}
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
                disabled={editingDisabled}
                onChange={(event) => setDescription(event.target.value)}
              />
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
                  options={channelOptions}
                  loading={options.loadingChannels}
                  disabled={editingDisabled}
                  placeholder="Select a channel"
                  className="w-full max-w-[520px]"
                />
                <p className="m-0 text-[13px] text-[var(--sq-text-tertiary)]">
                  Releases will use this channel and the pushed package must satisfy the selected channel&apos;s versioning rules.
                </p>
                {options.channelError && (
                  <Alert
                    type="error"
                    showIcon
                    message={options.channelError}
                    action={<button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" onClick={options.reloadChannels}>Retry</button>}
                  />
                )}
                <ExternalFeedLifecyclePreview lifecycleId={lifecycleId} phases={phases} failed={lifecycleFailed} />
                <div className="pt-1">
                  <Checkbox
                    checked={useDefaultReleaseVersioning}
                    disabled={editingDisabled}
                    onChange={(event) => setUseDefaultReleaseVersioning(event.target.checked)}
                  >
                    Use default Squid release versioning
                  </Checkbox>
                  <p className="m-0 mt-1 pl-6 text-[12px] leading-5 text-[var(--sq-text-tertiary)]">
                    Override custom or unrecognized release versioning strategies (such as projects imported from Octopus) with Squid&apos;s default numeric versioning.
                  </p>
                </div>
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
                selectionDisabled={editingDisabled}
                loading={options.loadingCandidates}
                emptyText={channelId == null
                  ? 'Select a channel to load package references.'
                  : 'No container image or Helm chart package references are bound to this channel.'}
                loadingText="Loading package references…"
                noMatchText="No package references match your search."
                referenceError={options.referenceError}
                onReloadReferences={options.reloadReferences}
                feedError={options.feedError}
                onReloadFeeds={options.reloadFeeds}
                unmatchedWarning={unmatchedWarning}
                legacyNote={initialRead.legacy
                  ? 'This trigger uses the legacy single-package configuration. Changing the channel or monitored packages converts it to a package-reference list and restarts its version baseline.'
                  : undefined}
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
