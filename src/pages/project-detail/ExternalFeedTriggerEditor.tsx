import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { DownOutlined, SearchOutlined } from '@ant-design/icons'
import { Alert, Button, Descriptions, Form, Input, Select, Switch, Table, Tag, message } from 'antd'
import { useSpace } from 'contexts/SpaceContext'
import { getLifecycles } from 'pages/apis/lifecycle'
import {
  createProjectTrigger,
  getProjectTrigger,
  updateProjectTrigger,
  type ProjectTriggerDetail,
  type ProjectTriggerSummary,
} from 'pages/apis/projectTrigger'
import type { ProjectTriggerEditorProps, ProjectTriggerVariant } from './projectTriggerTypes'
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
import {
  loadTriggerChannels,
  loadTriggerFeeds,
  loadTriggerPackageReferences,
  useExternalFeedTriggerOptions,
} from './useExternalFeedTriggerOptions'

export const externalFeedVariants: ProjectTriggerVariant[] = [
  {
    id: 'container-image',
    label: `${externalFeedTriggerLabel} - Container Image`,
    description: 'Create a release when a monitored container image has a newer matching version.',
    feedKind: 'container',
  },
  {
    id: 'helm-chart',
    label: `${externalFeedTriggerLabel} - Helm Chart`,
    description: 'Create a release when a monitored Helm chart has a newer matching version.',
    feedKind: 'helm',
  },
]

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
      <Descriptions title="Configuration" size="small" column={{ xs: 1, sm: 2 }}>
        <Descriptions.Item label="Channel">{channelLabel(read.channelId, channelName)}</Descriptions.Item>
        <Descriptions.Item label="Package references">{read.sources.length}</Descriptions.Item>
        <Descriptions.Item label="Package types">{describeExternalFeedSourceKinds(counts) || '—'}</Descriptions.Item>
        <Descriptions.Item label="Trigger action">Create a release</Descriptions.Item>
      </Descriptions>
      {read.sources.length > 0 ? (
        <Table
          size="small"
          rowKey="key"
          pagination={false}
          scroll={{ x: 'max-content' }}
          dataSource={rows}
          columns={[
            { title: 'Action', dataIndex: 'actionName' },
            { title: 'Package reference', dataIndex: 'packageReferenceName' },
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
  const [summary, setSummary] = useState<{
    channelId: number | null
    sources: ExternalFeedSource[]
    channelName?: string
    candidates: ExternalFeedPackageCandidate[]
  } | null>(null)

  useEffect(() => {
    setSummary(null)
    if (!isAvailable) return
    let cancelled = false

    getProjectTrigger({ triggerId: id, projectId, spaceId }, { silentLoading: true })
      .then(async ({ configuration }) => {
        if (cancelled || !configuration) return
        const read = readExternalFeedConfiguration(configuration)
        setSummary({ channelId: read.channelId, sources: read.sources, candidates: [] })
        if (read.channelId == null) return

        const [channels, feeds, references] = await Promise.all([
          loadTriggerChannels(projectId),
          loadTriggerFeeds(spaceId),
          loadTriggerPackageReferences(projectId, read.channelId),
        ])
        if (cancelled) return
        setSummary({
          channelId: read.channelId,
          sources: read.sources,
          channelName: channels.find((channel) => channel.id === read.channelId)?.name,
          candidates: buildExternalFeedCandidates(references, feeds),
        })
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [id, projectId, spaceId, revision, isAvailable])

  if (!summary || !isAvailable || !summary.sources.length) return formatTriggerLabel(trigger.actionType)
  const counts = countExternalFeedSourceKinds(summary.sources, summary.candidates)
  const tagClass = '!m-0 !rounded-full'

  return (
    <div className="flex max-w-2xl flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600">
      <span>Create a release when a newer package version is detected in</span>
      <Tag className={tagClass}>{channelLabel(summary.channelId, summary.channelName)}</Tag>
      <span>for</span>
      {counts.container > 0 && (
        <Tag color="blue" className={tagClass}>
          {counts.container} container image{counts.container === 1 ? '' : 's'}
        </Tag>
      )}
      {counts.helm > 0 && (
        <Tag color="cyan" className={tagClass}>
          {counts.helm} Helm chart{counts.helm === 1 ? '' : 's'}
        </Tag>
      )}
      {(counts.unknown > 0 || (!counts.container && !counts.helm)) && (
        <Tag className={tagClass}>
          {Math.max(counts.unknown, summary.sources.length)} package reference
          {Math.max(counts.unknown, summary.sources.length) === 1 ? '' : 's'}
        </Tag>
      )}
    </div>
  )
}

interface TriggerSection {
  title: string
  hint: string
  group?: string
  content: ReactNode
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
  const referencesProblem = options.channelError || options.feedError || options.referenceError
  const unmatchedWarning = selectedChannelId === initialRead.channelId && unmatchedSources.length > 0
    ? `These stored package references are no longer offered by the deployment process: ${
      unmatchedSources.map(externalFeedSourceLabel).join(', ')
    }. Replace or remove them before saving if the process changed.`
    : ''

  const lifecyclePreview = selectedChannelId != null && (
    <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
      <div className="text-sm font-semibold text-slate-800">Lifecycle preview</div>
      <div className="mt-1 text-sm text-slate-600">Releases created by this trigger use this lifecycle. Deployment is a separate action.</div>
      {lifecycleId == null ? (
        <p className="mb-0 mt-2 text-sm text-slate-500">This channel uses the project lifecycle.</p>
      ) : lifecycleFailed ? (
        <p className="mb-0 mt-2 text-sm text-slate-500">Lifecycle preview is unavailable.</p>
      ) : lifecyclePhases == null ? (
        <p className="mb-0 mt-2 text-sm text-slate-500">Loading lifecycle…</p>
      ) : lifecyclePhases.length === 0 ? (
        <p className="mb-0 mt-2 text-sm text-slate-500">This lifecycle has no phases yet.</p>
      ) : (
        <ol className="m-0 mt-3 flex list-none flex-wrap gap-2 p-0">
          {lifecyclePhases.map((phase) => (
            <li key={phase.id}>
              <Tag className="!m-0 !rounded-full">{phase.name}</Tag>
            </li>
          ))}
        </ol>
      )}
      <Link to={`/${space.slug}/lifecycles`} className="mt-3 inline-block text-sm text-squid-blue hover:underline">
        Edit lifecycle
      </Link>
    </div>
  )

  const sourceColumns = [
    {
      title: 'Package',
      dataIndex: 'packageLabel',
      render: (_value: string, row: ExternalFeedSourceRow) => (
        <div>
          <div className="font-medium text-slate-800">{row.packageLabel}</div>
          <div className="text-xs text-slate-500">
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
          <div className="text-slate-800">{row.actionName || '—'}</div>
          {row.note && <div className="text-xs text-amber-600">{row.note}</div>}
        </div>
      ),
    },
  ]

  const sections: TriggerSection[] = [
    {
      title: 'Name',
      hint: 'A short, memorable unique name for this release trigger. Example: Watch for new versions of our docker image.',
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
      hint: 'Describe what this trigger watches and why.',
      content: (
        <Form.Item name="description">
          <Input.TextArea rows={4} placeholder="Trigger description" aria-label="Description" />
        </Form.Item>
      ),
    },
    {
      title: 'Channel',
      group: 'Trigger Action',
      hint: 'Select the channel to use when selecting packages for the release.',
      content: (
        <>
          <Form.Item name="channelId" rules={[{ required: true, message: 'Select a channel.' }]}>
            <Select
              aria-label="Channel"
              options={channelOptions}
              loading={options.loadingChannels}
              showSearch
              optionFilterProp="label"
              placeholder="Select a channel"
              onChange={(value: number) => {
                if (value !== initialRead.channelId) {
                  setSelectedKeys([])
                  setSourceError('')
                }
              }}
            />
          </Form.Item>
          <p className="mt-1 text-xs text-slate-500">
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
      hint: 'Select the packages that will be used to trigger release creation.',
      content: (
        <div id="trigger-sources">
          <Input
            allowClear
            prefix={<SearchOutlined className="text-slate-400" />}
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
          <p className="mt-3 text-xs text-slate-500">
            New versions of any of the container images or Helm Charts you select will trigger release creation.
          </p>
        </div>
      ),
    },
    {
      title: 'Trigger options',
      hint: 'Choose whether the trigger starts watching immediately.',
      content: trigger ? (
        <p className="m-0 text-sm text-slate-600">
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
    <Form<TriggerFormValues>
      className="mx-auto min-h-full w-full max-w-5xl overflow-hidden rounded-xl border border-slate-200 bg-white"
      form={form}
      layout="vertical"
      initialValues={initial}
      onFinish={save}
      onFinishFailed={({ errorFields }) => {
        const firstError = errorFields[0]
        if (!firstError) return
        const field = form.getFieldInstance(firstError.name)?.nativeElement as HTMLElement | undefined
        const section = field?.closest('details')
        if (section) section.open = true
        form.scrollToField(firstError.name, { focus: true })
      }}
      disabled={saving}
    >
      <div className="border-b border-slate-200 px-4 pt-3 sm:px-6">
        <nav aria-label="Trigger navigation">
          <Link to={cancelPath} className="text-sm font-medium text-squid-blue hover:underline">Triggers</Link>
        </nav>
        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0">
            <h1 className="m-0 min-w-0 break-words text-xl font-semibold text-slate-800">
              {trigger ? `Edit ${trigger.name}` : 'Create External Feed Trigger'}
            </h1>
            {!trigger && variant && <p className="mb-0 mt-1 text-sm text-slate-500">{variant.description}</p>}
          </div>
          <Button
            className="ml-auto shrink-0"
            color="green"
            variant="solid"
            htmlType="submit"
            loading={saving}
            disabled={refreshRequired || !canUpdate}
          >
            Save
          </Button>
        </div>
      </div>
      <div className="w-full space-y-4 p-4 sm:p-6">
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
        {sections.map(({ title, hint, group, content }, index) => (
          <Fragment key={title}>
            {group && group !== sections[index - 1]?.group && (
              <div className="rounded-md bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-700">{group}</div>
            )}
            <details open className="group overflow-hidden rounded-lg border border-slate-200">
              <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 bg-slate-50 px-4 py-3 text-left hover:bg-slate-100 md:grid-cols-[11rem_minmax(0,1fr)_auto] [&::-webkit-details-marker]:hidden">
                <span className="text-sm font-semibold text-slate-700">{title}</span>
                <span className="col-start-1 row-start-2 text-xs text-slate-500 md:col-start-2 md:row-start-1">{hint}</span>
                <DownOutlined aria-hidden className="col-start-2 row-start-1 -rotate-90 text-slate-400 transition-transform group-open:rotate-0 md:col-start-3" />
              </summary>
              <div className="grid gap-x-4 px-4 py-4 md:grid-cols-[11rem_minmax(0,1fr)]">
                <div className="min-w-0 md:col-start-2 [&_.ant-form-item:last-child]:mb-0">{content}</div>
              </div>
            </details>
          </Fragment>
        ))}
      </div>
    </Form>
  )
}
