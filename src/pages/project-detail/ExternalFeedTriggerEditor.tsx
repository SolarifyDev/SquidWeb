import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CaretDownFilled, ExportOutlined, SearchOutlined } from '@ant-design/icons'
import { Alert, Button, Descriptions, Form, Input, Select, Switch, Table, message } from 'antd'
import { useSpace } from 'contexts/SpaceContext'
import { getLifecycles } from 'pages/apis/lifecycle'
import {
  createProjectTrigger,
  getProjectTrigger,
  updateProjectTrigger,
  type ProjectTriggerDetail,
  type ProjectTriggerSummary,
} from 'pages/apis/projectTrigger'
import type { ProjectTriggerEditorProps } from './projectTriggerTypes'
import {
  buildExternalFeedCandidates,
  buildExternalFeedConfiguration,
  buildExternalFeedSourceRows,
  countExternalFeedSourceKinds,
  describeExternalFeedSourceKinds,
  externalFeedCreateRelease,
  externalFeedKindLabel,
  externalFeedSourceKey,
  externalFeedSourceLabel,
  externalFeedTriggerLabel,
  filterExternalFeedSourceRows,
  readExternalFeedConfiguration,
  sameExternalFeedSources,
  validateExternalFeedSources,
  type ExternalFeedPackageCandidate,
  type ExternalFeedSource,
  type ExternalFeedSourceRow,
} from './externalFeedTriggerModel'
import { formatTriggerLabel, triggerErrorCode, triggerErrorMessage } from './projectTriggerUi'
import TriggerEditorForm from './TriggerEditorForm'
import {
  loadTriggerChannels,
  loadTriggerDetail,
  loadTriggerFeeds,
  loadTriggerPackageReferences,
  useExternalFeedTriggerOptions,
} from './useExternalFeedTriggerOptions'

interface TriggerFormValues {
  name: string
  description: string
  channelId?: number
  isDisabled: boolean
}

function isRevisionConflict(error: unknown) {
  return triggerErrorCode(error) === 409
}

function channelLabel(channelId: number | null, channelName?: string) {
  if (channelName) return channelName
  return channelId == null ? '—' : `Channel #${channelId}`
}

export function ExternalFeedTriggerSummary({
  configuration,
  scope,
}: {
  configuration: Record<string, unknown>
  trigger?: ProjectTriggerSummary
  scope?: { projectId: number; spaceId: number }
}) {
  const { space } = useSpace()
  const { projectName = '' } = useParams<{ projectName: string }>()
  const read = useMemo(() => readExternalFeedConfiguration(configuration), [configuration])
  const [channelName, setChannelName] = useState<string>()
  const [candidates, setCandidates] = useState<ExternalFeedPackageCandidate[]>([])

  useEffect(() => {
    setChannelName(undefined)
    setCandidates([])
    if (!scope || read.channelId == null) return
    let cancelled = false
    Promise.all([
      loadTriggerChannels(scope.projectId),
      loadTriggerFeeds(scope.spaceId),
      loadTriggerPackageReferences(scope.projectId, read.channelId),
    ])
      .then(([channels, feeds, references]) => {
        if (cancelled) return
        setChannelName(channels.find((channel) => channel.id === read.channelId)?.name)
        setCandidates(buildExternalFeedCandidates(references, feeds))
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [scope?.projectId, scope?.spaceId, read.channelId])

  const candidateByKey = useMemo(
    () => new Map(candidates.map((candidate) => [externalFeedSourceKey(candidate), candidate])),
    [candidates],
  )
  const counts = countExternalFeedSourceKinds(read.sources, candidates)
  const rows = read.sources.map((source, index) => {
    const candidate = candidateByKey.get(externalFeedSourceKey(source))
    return {
      key: `${externalFeedSourceKey(source)}:${index}`,
      actionName: source.actionName,
      packageReferenceName: source.packageReferenceName || '(unnamed container)',
      feedName: candidate?.feedName ?? '—',
      kind: candidate ? externalFeedKindLabel(candidate.kind) : '—',
    }
  })

  return (
    <div className="space-y-3">
      <Descriptions size="small" column={{ xs: 1, sm: 2 }}>
        <Descriptions.Item label="Channel">{channelLabel(read.channelId, channelName)}</Descriptions.Item>
        <Descriptions.Item label="Trigger sources">{read.sources.length}</Descriptions.Item>
        <Descriptions.Item label="Package types">{describeExternalFeedSourceKinds(counts) || '—'}</Descriptions.Item>
      </Descriptions>
      {read.channelId != null && (
        <Link
          to={`/${space.slug}/projects/${encodeURIComponent(projectName)}/deployments/channels/edit/${read.channelId}`}
          className="inline-block text-sm text-squid-blue hover:underline"
        >
          View version rules
        </Link>
      )}
      {read.sources.length > 0 ? (
        <Table
          size="small"
          rowKey="key"
          pagination={false}
          scroll={{ x: 'max-content' }}
          dataSource={rows}
          columns={[
            { title: 'Package reference', dataIndex: 'packageReferenceName' },
            { title: 'Step', dataIndex: 'actionName' },
            { title: 'Feed', dataIndex: 'feedName' },
            { title: 'Type', dataIndex: 'kind' },
          ]}
        />
      ) : (
        <Alert type="warning" showIcon message="No package references are stored in this configuration." />
      )}
    </div>
  )
}

export function ExternalFeedTriggerActionSummary({ trigger }: { trigger: ProjectTriggerSummary }) {
  const { id, projectId, spaceId, revision, isAvailable } = trigger
  const [sources, setSources] = useState<ExternalFeedSource[] | null>(null)

  useEffect(() => {
    setSources(null)
    if (!isAvailable) return
    let cancelled = false

    loadTriggerDetail(projectId, spaceId, id, revision)
      .then(({ configuration }) => {
        if (cancelled) return
        setSources(configuration ? readExternalFeedConfiguration(configuration).sources : [])
      })
      .catch(() => {
        if (!cancelled) setSources([])
      })
    return () => { cancelled = true }
  }, [id, projectId, spaceId, revision, isAvailable])

  if (!isAvailable || !sources || sources.length === 0) return formatTriggerLabel(trigger.actionType)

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
  cancelPath,
  onSaved,
  variant,
}: ProjectTriggerEditorProps) {
  const { space } = useSpace()
  const [current, setCurrent] = useState<ProjectTriggerDetail | undefined>(trigger)
  const initialRead = useMemo(() => readExternalFeedConfiguration(trigger?.configuration), [trigger?.configuration])
  const [initial] = useState<TriggerFormValues>(() => ({
    name: trigger?.name ?? '',
    description: trigger?.description ?? '',
    channelId: initialRead.channelId ?? undefined,
    isDisabled: trigger?.isDisabled ?? false,
  }))
  const [selectedKeys, setSelectedKeys] = useState<string[]>(() => initialRead.sources.map(externalFeedSourceKey))
  const [sourceSearch, setSourceSearch] = useState('')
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
  const lifecycleId = selectedChannel?.lifecycleId ?? null
  const [lifecyclePhases, setLifecyclePhases] = useState<{ id: number; name: string }[] | null>(null)
  const [lifecycleFailed, setLifecycleFailed] = useState(false)

  useEffect(() => {
    setLifecyclePhases(null)
    setLifecycleFailed(false)
    if (lifecycleId == null) return
    let cancelled = false
    getLifecycles({ pageSize: 1000 })
      .then(({ lifecycles }) => {
        if (cancelled) return
        const lifecycle = lifecycles.find((item) => item.id === lifecycleId)
        setLifecyclePhases(
          (lifecycle?.phases ?? [])
            .slice()
            .sort((left, right) => left.sortOrder - right.sortOrder)
            .map((phase) => ({ id: phase.id, name: phase.name })),
        )
      })
      .catch(() => {
        if (cancelled) return
        setLifecycleFailed(true)
        setLifecyclePhases([])
      })
    return () => { cancelled = true }
  }, [lifecycleId])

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
  const visibleRows = useMemo(
    () => filterExternalFeedSourceRows(sourceRows, sourceSearch),
    [sourceRows, sourceSearch],
  )
  const sourcesByKey = useMemo(() => {
    const map = new Map<string, ExternalFeedSource>()
    sourceRows.forEach((row) => map.set(row.key, {
      actionName: row.actionName,
      packageReferenceName: row.packageReferenceName,
    }))
    return map
  }, [sourceRows])

  useEffect(() => {
    const available = new Set(sourceRows.map((row) => row.key))
    setSelectedKeys((previous) => {
      const next = previous.filter((key) => available.has(key))
      return next.length === previous.length ? previous : next
    })
  }, [sourceRows])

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
      setCurrent(latest)
      if (latest.configuration == null) {
        setRepairSelectionRequired(true)
        form.setFieldValue('channelId', undefined)
        setSelectedKeys([])
      }
      setRefreshRequired(false)
      setError('')
    } catch (err) {
      setError(triggerErrorMessage(err, 'Failed to load the latest revision.'))
    }
  }

  const save = async (values: TriggerFormValues) => {
    if (saving || refreshRequired || !canUpdate) return
    if (typeof values.channelId !== 'number') {
      setError('Select a channel.')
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
          name: name === initial.name.trim() ? current.name : name,
          description: description === (initial.description.trim() || null) ? current.description : description,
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
          isDisabled: values.isDisabled,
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
      } else {
        setError(text)
      }
    } finally {
      setSaving(false)
    }
  }

  const loadingCandidates = options.loadingChannels || options.loadingFeeds || options.loadingReferences
  const unmatchedWarning = selectedChannelId === initialRead.channelId && unmatchedSources.length > 0
    ? `These stored package references are no longer offered by the deployment process: ${
      unmatchedSources.map(externalFeedSourceLabel).join(', ')
    }. Replace or remove them before saving if the process changed.`
    : ''

  const lifecyclePreview = selectedChannelId != null && (
    <div className="rounded-lg border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] p-4">
      <div className="text-sm font-semibold text-[var(--sq-text-primary)]">Lifecycle preview</div>
      <div className="mt-1 text-sm text-[var(--sq-text-secondary)]">Here&apos;s how releases created by this trigger will be deployed:</div>
      {lifecycleId == null ? (
        <p className="mb-0 mt-2 text-sm text-[var(--sq-text-tertiary)]">This channel uses the project lifecycle.</p>
      ) : lifecycleFailed ? (
        <p className="mb-0 mt-2 text-sm text-[var(--sq-text-tertiary)]">Lifecycle preview is unavailable.</p>
      ) : lifecyclePhases == null ? (
        <p className="mb-0 mt-2 text-sm text-[var(--sq-text-tertiary)]">Loading lifecycle…</p>
      ) : lifecyclePhases.length === 0 ? (
        <p className="mb-0 mt-2 text-sm text-[var(--sq-text-tertiary)]">This lifecycle has no phases yet.</p>
      ) : (
        <ol className="m-0 mt-3 list-none p-0">
          {lifecyclePhases.map((phase, index) => (
            <li
              key={phase.id}
              className="relative flex items-center gap-3 py-1 text-[12px] font-semibold uppercase tracking-wide text-[var(--sq-text-secondary)]"
            >
              {index < lifecyclePhases.length - 1 && (
                <span className="absolute left-[5px] top-[16px] h-[16px] w-px bg-[var(--sq-border-strong)]" aria-hidden />
              )}
              <span className="h-[11px] w-[11px] shrink-0 bg-slate-400" aria-hidden />
              <span>{phase.name}</span>
            </li>
          ))}
        </ol>
      )}
      <Link
        to={`/${space.slug}/lifecycles`}
        className="mt-3 inline-flex items-center gap-1 text-sm text-squid-blue hover:underline"
      >
        Edit lifecycle <ExportOutlined className="text-[11px]" aria-hidden />
      </Link>
    </div>
  )

  const sourceColumns = [
    {
      title: 'Package',
      dataIndex: 'packageLabel',
      render: (_value: string, row: ExternalFeedSourceRow) => (
        <div>
          <div className="font-medium text-[var(--sq-text-primary)]">{row.packageLabel}</div>
          <div className="text-xs text-[var(--sq-text-tertiary)]">
            {[row.feedName, row.kind ? externalFeedKindLabel(row.kind) : null].filter(Boolean).join(' · ') || '—'}
          </div>
        </div>
      ),
    },
    {
      title: 'Step',
      dataIndex: 'actionName',
      render: (_value: string, row: ExternalFeedSourceRow) => (
        <div>
          <div className="text-[var(--sq-text-primary)]">{row.actionName || '—'}</div>
          {row.note && <div className="text-xs text-[var(--sq-warning)]">{row.note}</div>}
        </div>
      ),
    },
  ]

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
              variant="borderless"
              className="w-full max-w-[520px] border-b border-[#d4d4d8] [&_.ant-select-selector]:!px-0"
              options={channelOptions}
              loading={options.loadingChannels}
              showSearch
              optionFilterProp="label"
              placeholder="Select a channel"
              suffixIcon={<CaretDownFilled className="text-squid-blue" />}
              onChange={(value: number) => {
                if (value !== initialRead.channelId) {
                  setSelectedKeys([])
                  setSourceError('')
                }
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
          <Input
            allowClear
            prefix={<SearchOutlined className="text-[var(--sq-text-quaternary)]" />}
            placeholder="Search by step or package name"
            value={sourceSearch}
            onChange={(event) => setSourceSearch(event.target.value)}
            className="mb-3"
          />
          <Table<ExternalFeedSourceRow>
            rowKey="key"
            size="small"
            dataSource={visibleRows}
            columns={sourceColumns}
            pagination={false}
            scroll={{ x: 'max-content', y: 360 }}
            rowSelection={{
              preserveSelectedRowKeys: true,
              selectedRowKeys: selectedKeys,
              onChange: (keys) => {
                setSelectedKeys(keys.map(String))
                setSourceError('')
              },
              getCheckboxProps: (row) => ({
                disabled: !row.selectable,
                'aria-label': `Select ${row.packageLabel} in ${row.actionName}`,
              }),
            }}
            locale={{
              emptyText: selectedChannelId == null
                ? 'Select a channel to load package references.'
                : loadingCandidates
                  ? 'Loading package references…'
                  : sourceRows.length
                    ? 'No package references match this search.'
                    : 'No container image or Helm chart package references are bound to this channel.',
            }}
          />
          {sourceError && <Alert className="mt-3" type="error" showIcon message={sourceError} />}
          {options.feedError && (
            <Alert
              className="mt-3"
              type="error"
              showIcon
              message={options.feedError}
              description="Package references cannot be classified without feed metadata."
              action={<Button size="small" onClick={options.reloadFeeds}>Retry</Button>}
            />
          )}
          {options.referenceError && (
            <Alert
              className="mt-3"
              type="error"
              showIcon
              message={options.referenceError}
              action={<Button size="small" onClick={options.reloadReferences}>Retry</Button>}
            />
          )}
          {unmatchedWarning && <Alert className="mt-3" type="warning" showIcon message={unmatchedWarning} />}
          {trigger && initialRead.legacy && (
            <Alert
              className="mt-3"
              type="info"
              showIcon
              message="This trigger uses the legacy single-package configuration. Changing the channel or monitored packages converts it to a package-reference list and restarts its version baseline."
            />
          )}
          <p className="mt-3 text-xs text-[var(--sq-text-tertiary)]">
            New versions of any of the container images or Helm Charts you select will trigger release creation.
          </p>
        </div>
      ),
    },
    {
      title: 'Trigger options',
      hint: 'Choose whether the trigger starts watching immediately.',
      content: trigger ? (
        <p className="m-0 text-sm text-[var(--sq-text-secondary)]">
          Use Enable or Disable on the trigger details page to change this trigger&apos;s state.
        </p>
      ) : (
        <Form.Item name="isDisabled" valuePropName="checked" label="Create as disabled">
          <Switch />
        </Form.Item>
      ),
    },
  ]

  return (
    <TriggerEditorForm
      form={form}
      initial={initial}
      title={trigger ? `Edit ${trigger.name}` : `Create ${variant?.label ?? `${externalFeedTriggerLabel} trigger`}`}
      editing={!!trigger}
      cancelPath={cancelPath}
      saving={saving}
      saveDisabled={refreshRequired || !canUpdate}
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
