import { useEffect, useMemo, useState } from 'react'
import { Form, Alert, Button, Input, Select, message } from 'antd'
import { isNotFound } from 'utils/request'
import {
  createProjectTrigger,
  getProjectTrigger,
  updateProjectTrigger,
  type ProjectTriggerDetail,
  type ProjectTriggerSummary,
} from 'pages/apis/projectTrigger'
import type { ProjectTriggerEditorProps } from './projectTriggerTypes'
import {
  buildExternalFeedConfiguration,
  buildExternalFeedSourceRows,
  disabledExternalFeedSources,
  externalFeedCreateRelease,
  externalFeedSourceKey,
  externalFeedSourceLabel,
  externalFeedTriggerLabel,
  readExternalFeedConfiguration,
  sameExternalFeedSources,
  validateExternalFeedSources,
  type ExternalFeedSource,
} from './externalFeedTriggerModel'
import { ExternalFeedLifecyclePreview, ExternalFeedSourcesPicker, useExternalFeedLifecycle } from './externalFeedTriggerSections'
import { formatTriggerLabel, triggerErrorCode, triggerErrorMessage } from './projectTriggerUi'
import TriggerEditorForm from './TriggerEditorForm'
import { useExternalFeedTriggerOptions } from './useExternalFeedTriggerOptions'

interface TriggerFormValues {
  name: string
  description: string
  channelId?: number
}

function isRevisionConflict(error: unknown) {
  return triggerErrorCode(error) === 409
}

export function ExternalFeedTriggerActionSummary({ trigger }: { trigger: ProjectTriggerSummary }) {
  const sources = trigger.sources

  if (!trigger.isAvailable || !sources || sources.length === 0) return formatTriggerLabel(trigger.actionType)

  const chipClass = 'inline-flex items-center rounded-full bg-black/[0.06] px-2 py-0.5 text-[12px] font-medium text-[var(--sq-text-secondary)]'
  const actionNames = Array.from(new Set(sources.map((source) => source.actionName)))
  const single = sources.length === 1

  return (
    <div className="flex max-w-2xl flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] leading-5 text-[var(--sq-text-secondary)]">
      <span>
        {single
          ? `Create a release when the package ${sources[0].packageReferenceName || sources[0].actionName} is pushed to the external feed connected to`
          : `Create a release when a newer version of any of the ${sources.length} selected packages is pushed to the external feed connected to`}
      </span>
      {actionNames.map((name) => (
        <span key={name} className={chipClass}>{name}</span>
      ))}
    </div>
  )
}

export default function ExternalFeedTriggerEditor({
  scope,
  trigger,
  projectLifecycleId,
  cancelPath,
  onNotFound,
  onSaved,
}: ProjectTriggerEditorProps) {
  const [current, setCurrent] = useState<ProjectTriggerDetail | undefined>(trigger)
  const initialRead = useMemo(() => readExternalFeedConfiguration(current?.configuration), [current?.configuration])
  const [initial] = useState<TriggerFormValues>(() => ({
    name: trigger?.name ?? '',
    description: trigger?.description ?? '',
    channelId: initialRead.channelId ?? undefined,
  }))
  const [selectedKeys, setSelectedKeys] = useState<string[]>(() => initialRead.sources.map(externalFeedSourceKey))
  const [sourceError, setSourceError] = useState('')
  const [saving, setSaving] = useState(false)
  const [refreshRequired, setRefreshRequired] = useState(false)
  const [conflict, setConflict] = useState('')
  const [error, setError] = useState('')
  const [form] = Form.useForm<TriggerFormValues>()
  const [repairSelectionRequired, setRepairSelectionRequired] = useState(false)
  const selectedChannelId = Form.useWatch('channelId', form) ?? (repairSelectionRequired ? null : initial.channelId ?? null)
  const options = useExternalFeedTriggerOptions(scope.projectId, scope.spaceId, selectedChannelId)

  const selectedChannel = options.channels.find((channel) => channel.id === selectedChannelId)
  // Channels without their own lifecycle inherit the project lifecycle, matching the detail page.
  const lifecycleId = selectedChannel?.lifecycleId ?? projectLifecycleId ?? null
  const { phases: lifecyclePhases, failed: lifecycleFailed } = useExternalFeedLifecycle(lifecycleId)

  const candidateKeys = useMemo(
    () => new Set(options.candidates.map(externalFeedSourceKey)),
    [options.candidates],
  )
  const unmatchedSources = useMemo(
    () => initialRead.sources.filter((source) => !candidateKeys.has(externalFeedSourceKey(source))),
    [initialRead.sources, candidateKeys],
  )
  const sourceRows = useMemo(() => buildExternalFeedSourceRows(
    options.candidates,
    selectedChannelId === initialRead.channelId ? unmatchedSources : [],
  ), [options.candidates, selectedChannelId, initialRead.channelId, unmatchedSources])
  const sourcesByKey = useMemo(() => {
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

  const channelOptions = useMemo(() => {
    const byId = new Map(options.channels.map((channel) => [channel.id, channel.name]))
    if (initialRead.channelId != null && !byId.has(initialRead.channelId)) {
      byId.set(initialRead.channelId, `Channel #${initialRead.channelId}`)
    }
    return Array.from(byId, ([value, label]) => ({ value, label }))
      .sort((left, right) => {
        const leftDefault = options.channels.find((channel) => channel.id === left.value)?.isDefault ? 1 : 0
        const rightDefault = options.channels.find((channel) => channel.id === right.value)?.isDefault ? 1 : 0
        return rightDefault - leftDefault || left.label.localeCompare(right.label)
      })
  }, [options.channels, initialRead.channelId])

  const canUpdate = !current || (
    current.isAvailable
    && current.triggerType === externalFeedCreateRelease.triggerType
    && current.actionType === externalFeedCreateRelease.actionType
  )

  const readLatest = async () => {
    if (!trigger) return
    setRefreshRequired(true)
    try {
      const latest = await getProjectTrigger({ ...scope, triggerId: trigger.id })
      if (form.getFieldValue('name')?.trim() === current?.name.trim()) form.setFieldValue('name', latest.name)
      if ((form.getFieldValue('description')?.trim() ?? '') === (current?.description?.trim() ?? '')) {
        form.setFieldValue('description', latest.description ?? '')
      }
      const sourcesChanged = selectedChannelId !== initialRead.channelId
        || selectedKeys.slice().sort().join('|') !== initialRead.sources.map(externalFeedSourceKey).sort().join('|')
      if (!sourcesChanged || latest.configuration == null) {
        const read = readExternalFeedConfiguration(latest.configuration)
        setRepairSelectionRequired(read.channelId == null)
        form.setFieldValue('channelId', read.channelId ?? undefined)
        setSelectedKeys(read.sources.map(externalFeedSourceKey))
      }
      setCurrent(latest)
      setRefreshRequired(false)
      setError('')
    } catch (err) {
      if (isNotFound(err)) {
        onNotFound()
        return
      }
      setError(triggerErrorMessage(err, 'Failed to load the latest revision.'))
    }
  }

  const loadingCandidates = options.loadingChannels || options.loadingFeeds || options.loadingReferences
  const sourceOptionsUnavailable = loadingCandidates || !!options.feedError || !!options.referenceError

  const save = async (values: TriggerFormValues) => {
    if (saving || refreshRequired || !canUpdate) return
    if (typeof values.channelId !== 'number') {
      setError('Select a channel.')
      return
    }
    if (sourceOptionsUnavailable) {
      setSourceError('Wait for the package references and external feeds to load before saving.')
      return
    }
    const sources = selectedKeys
      .map((key) => sourcesByKey.get(key))
      .filter((source): source is ExternalFeedSource => source != null)
    const sourceProblem = validateExternalFeedSources(sources)
    if (sourceProblem) {
      setSourceError(sourceProblem)
      document.getElementById('trigger-sources')?.scrollIntoView({ block: 'center' })
      return
    }
    const disabledSources = disabledExternalFeedSources(sources, options.candidates)
    if (disabledSources.length > 0) {
      setSourceError(`These steps are disabled: ${disabledSources.map(externalFeedSourceLabel).join(', ')}. Remove them before saving.`)
      document.getElementById('trigger-sources')?.scrollIntoView({ block: 'center' })
      return
    }

    setSaving(true)
    setError('')
    setSourceError('')
    const name = values.name.trim()
    const description = values.description.trim() || null

    try {
      if (current) {
        const configurationChanged = current.configuration == null || initialRead.channelId !== values.channelId
          || !sameExternalFeedSources(sources, initialRead.sources)
        const configuration = configurationChanged
          ? buildExternalFeedConfiguration(values.channelId, sources)
          : current.configuration!
        const change = await updateProjectTrigger({
          ...scope,
          ...externalFeedCreateRelease,
          triggerId: current.id,
          expectedRevision: current.revision,
          name,
          description,
          configuration,
        })
        message.success('Trigger updated.')
        onSaved(change)
      } else {
        const change = await createProjectTrigger({
          ...scope,
          ...externalFeedCreateRelease,
          name,
          description,
          // New triggers start enabled; use Enable/Disable on the trigger page to change it later.
          isDisabled: false,
          configuration: buildExternalFeedConfiguration(values.channelId, sources),
        })
        message.success('Trigger created.')
        onSaved(change)
      }
    } catch (err) {
      const text = triggerErrorMessage(err, 'Failed to save the trigger.')
      if (current && isRevisionConflict(err)) {
        setConflict(text)
        await readLatest()
      } else if (isNotFound(err)) {
        onNotFound()
      } else {
        setError(text)
      }
    } finally {
      setSaving(false)
    }
  }

  // Only warn about missing references once both reads finished cleanly; loading or a failed read proves nothing.
  const unmatchedWarning = selectedChannelId === initialRead.channelId && unmatchedSources.length > 0
    && !options.loadingReferences && !options.loadingFeeds && !options.referenceError && !options.feedError
    ? `These stored package references are no longer offered by the deployment process: ${
      unmatchedSources.map(externalFeedSourceLabel).join(', ')
    }. Replace or remove them before saving if the process changed.`
    : ''

  const lifecyclePreview = selectedChannelId != null && (
    <ExternalFeedLifecyclePreview lifecycleId={lifecycleId} phases={lifecyclePhases} failed={lifecycleFailed} />
  )

  const sections = [
    {
      title: 'Name',
      hint: 'Use a short, memorable name for this trigger.',
      content: (
        <Form.Item
          name="name"
          rules={[{ required: true, whitespace: true, message: 'Enter a name.' }, { max: 200 }]}
        >
          <Input maxLength={200} placeholder="Release trigger name" aria-label="Name" />
        </Form.Item>
      ),
    },
    {
      title: 'Description',
      hint: 'An optional note about this trigger.',
      defaultOpen: !!initial.description.trim(),
      content: (
        <Form.Item name="description">
          <Input.TextArea autoSize={{ minRows: 2, maxRows: 6 }} placeholder="Trigger description" aria-label="Description" />
        </Form.Item>
      ),
    },
    {
      title: 'Channel',
      hint: 'Select the channel to use when selecting packages for the release',
      content: (
        <>
          <Form.Item
            name="channelId"
            rules={[{ required: true, message: 'Select a channel.' }]}
            className="!mb-2"
          >
            <Select
              aria-label="Channel"
              className="max-w-[520px]"
              options={channelOptions}
              loading={options.loadingChannels}
              showSearch
              optionFilterProp="label"
              placeholder="Select a channel"
              onChange={() => {
                setSelectedKeys([])
                setSourceError('')
              }}
            />
          </Form.Item>
          <p className="m-0 text-[13px] leading-5 text-[var(--sq-text-tertiary)]">
            Releases will use this channel and the pushed package must satisfy the selected channel&apos;s versioning rules.
          </p>
          {options.channelError && (
            <Alert
              className="mt-4"
              type="error"
              showIcon
              message={options.channelError}
              action={<Button size="small" onClick={options.reloadChannels}>Retry</Button>}
            />
          )}
          {lifecyclePreview}
        </>
      ),
    },
    {
      title: 'Trigger sources',
      hint: 'Select the packages, container images, or Helm charts that will trigger release creation.',
      content: (
        <div id="trigger-sources">
          <ExternalFeedSourcesPicker
            rows={sourceRows}
            selectedKeys={selectedKeys}
            onSelectedKeysChange={(keys) => {
              setSelectedKeys(keys)
              setSourceError('')
            }}
            loading={loadingCandidates}
            emptyText={selectedChannelId == null
              ? 'Select a channel to load package references.'
              : 'No container image or Helm chart package references are bound to this channel.'}
            loadingText="Loading package references…"
            noMatchText="No package references match this search."
            scroll={{ x: 'max-content', y: 360 }}
            sourceError={sourceError}
            feedError={options.feedError}
            onReloadFeeds={options.reloadFeeds}
            referenceError={options.referenceError}
            onReloadReferences={options.reloadReferences}
            unmatchedWarning={unmatchedWarning || undefined}
            legacyNote={trigger && initialRead.legacy
              ? 'This trigger uses the legacy single-package configuration. Changing the channel or monitored packages converts it to a package-reference list and restarts its version baseline.'
              : undefined}
          />
        </div>
      ),
    },
  ]

  return (
    <TriggerEditorForm
      form={form}
      initial={initial}
      title={trigger ? `Edit ${trigger.name}` : `Create ${externalFeedTriggerLabel} trigger`}
      editing={!!trigger}
      cancelPath={cancelPath}
      saving={saving}
      saveDisabled={refreshRequired || !canUpdate || sourceOptionsUnavailable}
      extraDirty={selectedKeys.slice().sort().join('|') !== initialRead.sources.map(externalFeedSourceKey).sort().join('|')}
      onFinish={save}
      sections={sections}
    >
      {conflict && (
        <Alert
          type="warning"
          showIcon
          message={conflict}
          description={refreshRequired
            ? 'Load the latest revision to continue. Your edits are still in the form.'
            : `Latest revision is ${current?.revision}. Review your edits before saving them against this revision.`}
          action={refreshRequired && (
            <Button loading={saving} onClick={async () => {
              setSaving(true)
              try { await readLatest() } finally { setSaving(false) }
            }}>Reload revision</Button>
          )}
        />
      )}
      {current?.configuration == null && current && canUpdate && (
        <Alert type="warning" showIcon message="The stored configuration is unavailable. Select a channel and package references to replace it before saving." />
      )}
      {!canUpdate && <Alert type="warning" showIcon message="The latest revision has no editable configuration." />}
      {error && <Alert type="error" showIcon message={error} />}
    </TriggerEditorForm>
  )
}
