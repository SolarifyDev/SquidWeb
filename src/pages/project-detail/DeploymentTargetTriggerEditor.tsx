import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { DownOutlined, TagOutlined } from '@ant-design/icons'
import { Alert, Button, Descriptions, Form, Input, Select, Switch, Tag, message } from 'antd'
import { usePermissions } from 'contexts/PermissionContext'
import { createProjectTrigger, getProjectTrigger, updateProjectTrigger, type ProjectTriggerDetail, type ProjectTriggerSummary } from 'pages/apis/projectTrigger'
import type { ProjectTriggerEditorProps } from './projectTriggerTypes'
import { formatTriggerLabel, triggerErrorCode, triggerErrorMessage } from './projectTriggerUi'
import { loadTriggerEnvironments, useTriggerTargets } from './useTriggerTargets'

export const deploymentTargetAutoDeploy = { triggerType: 'DeploymentTarget', actionType: 'AutoDeploy' } as const
export const deploymentTargetAutoDeployLabel = 'Deployment target Auto-deploy'

interface DeploymentTargetFilters {
  eventCategories: string[]
  environmentIds: number[]
  tags: string[]
  shouldRedeploy: boolean
}

interface TriggerFormValues extends DeploymentTargetFilters {
  name: string
  description: string
  isDisabled: boolean
}

const eventCategories = [
  { value: 'MachineCreated', label: 'Machine created' },
  { value: 'MachineDeploymentRelatedPropertyModified', label: 'Machine deployment-related properties modified' },
  { value: 'MachineEnabled', label: 'Machine enabled' },
  { value: 'MachineDisabled', label: 'Machine disabled' },
  { value: 'MachineFoundHealthy', label: 'Machine became healthy' },
  { value: 'MachineFoundWithWarnings', label: 'Machine found with warnings' },
  { value: 'MachineFoundUnavailable', label: 'Machine became unavailable' },
]

const defaultEventCategories = ['MachineEnabled', 'MachineFoundHealthy', 'MachineFoundWithWarnings']

const defaultConfiguration = { schemaVersion: 1, eventType: 'MachineBecameAvailable' }

function readFilters(configuration?: Record<string, unknown> | null): DeploymentTargetFilters {
  const filters = configuration as Partial<DeploymentTargetFilters> | null | undefined
  return {
    eventCategories: filters?.eventCategories ?? [],
    environmentIds: filters?.environmentIds ?? [],
    tags: filters?.tags ?? [],
    shouldRedeploy: filters?.shouldRedeploy ?? false,
  }
}

function normalizeTags(tags: string[]) {
  const seen = new Set<string>()
  return tags.map((tag) => tag.trim()).filter((tag) => {
    if (!tag || seen.has(tag.toLowerCase())) return false
    seen.add(tag.toLowerCase())
    return true
  })
}

function eventLabels(categories: string[]) {
  const selected = categories.length ? categories : defaultEventCategories
  return selected.map((category) => eventCategories.find((item) => item.value === category)?.label ?? category)
}

export function DeploymentTargetTriggerSummary({ configuration }: { configuration: Record<string, unknown> }) {
  const filters = readFilters(configuration)
  return (
    <Descriptions title="Configuration" size="small" column={{ xs: 1, sm: 2 }}>
      <Descriptions.Item label="Events">{eventLabels(filters.eventCategories).join(', ')}</Descriptions.Item>
      <Descriptions.Item label="Environments">
        {filters.environmentIds.map((id) => `Environment #${id}`).join(', ') || 'All eligible environments'}
      </Descriptions.Item>
      <Descriptions.Item label="Target tags">{filters.tags.join(', ') || 'Any'}</Descriptions.Item>
      <Descriptions.Item label="Redeploy current release">{filters.shouldRedeploy ? 'Yes' : 'No'}</Descriptions.Item>
    </Descriptions>
  )
}

const pendingEnvironmentNames = new Map<number, Promise<Map<number, string>>>()

function loadActionEnvironmentNames(spaceId: number) {
  const pending = pendingEnvironmentNames.get(spaceId)
  if (pending) return pending

  const request = loadTriggerEnvironments(spaceId, { silentLoading: true })
    .then((environments) => new Map(environments.map(({ id, name }) => [id, name])))
    .finally(() => pendingEnvironmentNames.delete(spaceId))
  pendingEnvironmentNames.set(spaceId, request)
  return request
}

export function DeploymentTargetTriggerActionSummary({ trigger }: { trigger: ProjectTriggerSummary }) {
  const { id, projectId, spaceId, revision, isAvailable } = trigger
  const [summary, setSummary] = useState<{
    filters: DeploymentTargetFilters
    environmentNames?: Map<number, string>
  } | null>(null)

  useEffect(() => {
    setSummary(null)
    if (!isAvailable) return

    const controller = new AbortController()
    getProjectTrigger({ triggerId: id, projectId, spaceId }, { signal: controller.signal, silentLoading: true })
      .then(async ({ configuration }) => {
        if (controller.signal.aborted || !configuration) return
        const filters = readFilters(configuration)
        setSummary({ filters })
        if (!filters.environmentIds.length) return

        const environmentNames = await loadActionEnvironmentNames(spaceId)
        if (!controller.signal.aborted) setSummary({ filters, environmentNames })
      })
      .catch(() => {})
    return () => controller.abort()
  }, [id, projectId, spaceId, revision, isAvailable])

  if (!summary || !isAvailable) return formatTriggerLabel(trigger.actionType)
  const { filters, environmentNames } = summary
  const tagClass = '!m-0 !rounded-full'

  return (
    <div className="flex max-w-2xl flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600">
      <span>Automatically deploy when</span>
      {eventLabels(filters.eventCategories).map((event) => (
        <Tag key={event} color="blue" className={tagClass}>{event}</Tag>
      ))}
      {filters.environmentIds.length ? (
        <>
          <span>in</span>
          {filters.environmentIds.map((id) => (
            <Tag key={id} className={tagClass}>{environmentNames?.get(id) ?? `Environment #${id}`}</Tag>
          ))}
        </>
      ) : <span>in any environment</span>}
      {filters.tags.length > 0 && (
        <>
          <span>for targets tagged</span>
          {filters.tags.map((tag) => (
            <Tag key={tag} icon={<TagOutlined />} className={tagClass}>{tag}</Tag>
          ))}
        </>
      )}
    </div>
  )
}

export default function DeploymentTargetTriggerEditor({ scope, trigger, cancelPath, onSaved }: ProjectTriggerEditorProps) {
  const { hasPermission } = usePermissions()
  const { environments, machines, loadingEnvironments, environmentError } = useTriggerTargets(scope.spaceId, hasPermission('MachineView'))
  const [current, setCurrent] = useState(trigger)
  const [initial] = useState<TriggerFormValues>(() => ({
    name: trigger?.name ?? '',
    description: trigger?.description ?? '',
    isDisabled: trigger?.isDisabled ?? false,
    ...readFilters(trigger?.configuration),
  }))
  const [saving, setSaving] = useState(false)
  const [refreshRequired, setRefreshRequired] = useState(false)
  const [conflict, setConflict] = useState('')
  const [error, setError] = useState('')
  const [form] = Form.useForm<TriggerFormValues>()
  const selectedEnvironmentIds = Form.useWatch('environmentIds', form) ?? initial.environmentIds
  const environmentOptions = useMemo(() => {
    const byId = new Map(environments.map(({ id, name }) => [id, name]))
    selectedEnvironmentIds.forEach((id) => {
      if (!byId.has(id)) byId.set(id, `Environment #${id}`)
    })
    return Array.from(byId, ([value, label]) => ({ value, label }))
  }, [environments, selectedEnvironmentIds])
  const tagOptions = useMemo(
    () => normalizeTags(machines.flatMap((machine) => machine.roles ?? [])).sort().map((tag) => ({ label: tag, value: tag })),
    [machines],
  )
  const canUpdate = !current || (current.isAvailable && current.configuration != null
    && current.triggerType === deploymentTargetAutoDeploy.triggerType && current.actionType === deploymentTargetAutoDeploy.actionType)

  const readLatest = async () => {
    if (!trigger) return
    setRefreshRequired(true)
    try {
      const latest = await getProjectTrigger({ ...scope, triggerId: trigger.id })
      setCurrent(latest)
      setRefreshRequired(false)
      setError('')
    } catch (err) {
      setError(triggerErrorMessage(err, 'Failed to load the latest revision.'))
    }
  }

  const save = async (values: TriggerFormValues) => {
    if (saving || refreshRequired || !canUpdate) return
    setSaving(true)
    setError('')
    const name = values.name.trim()
    const description = values.description.trim() || null
    const filters: DeploymentTargetFilters = {
      eventCategories: values.eventCategories,
      environmentIds: values.environmentIds,
      tags: values.tags,
      shouldRedeploy: values.shouldRedeploy,
    }

    try {
      const command = { ...scope, ...deploymentTargetAutoDeploy, name, description }
      if (current) {
        const changes = Object.fromEntries(Object.entries(filters).filter(([field, value]) => (
          JSON.stringify(value) !== JSON.stringify(initial[field as keyof DeploymentTargetFilters])
        )))
        if ('tags' in changes) changes.tags = normalizeTags(filters.tags)
        const configuration = { ...current.configuration, ...changes }
        if ('tags' in changes) delete configuration.roles
        const change = await updateProjectTrigger({
          ...command,
          name: name === initial.name.trim() ? current.name : name,
          description: description === (initial.description.trim() || null) ? current.description : description,
          triggerId: current.id,
          expectedRevision: current.revision,
          configuration,
        })
        message.success('Trigger updated.')
        onSaved(change)
      } else {
        const change = await createProjectTrigger({
          ...command,
          isDisabled: values.isDisabled,
          configuration: { ...defaultConfiguration, ...filters, tags: normalizeTags(filters.tags) },
        })
        message.success('Trigger created.')
        onSaved(change)
      }
    } catch (err) {
      const text = triggerErrorMessage(err, 'Failed to save the trigger.')
      if (current && triggerErrorCode(err) === 409) {
        setConflict(text)
        await readLatest()
      } else {
        setError(text)
      }
    } finally {
      setSaving(false)
    }
  }

  const sections = [
    {
      title: 'Name',
      hint: 'Use a short, memorable name for this trigger.',
      content: (
        <Form.Item
          label="Name"
          name="name"
          rules={[{ required: true, whitespace: true, message: 'Enter a name.' }, { max: 200 }]}
        >
          <Input maxLength={200} />
        </Form.Item>
      ),
    },
    {
      title: 'Description',
      hint: 'An optional note about this trigger.',
      content: (
        <Form.Item label="Description" name="description">
          <Input.TextArea rows={3} />
        </Form.Item>
      ),
    },
    {
      title: 'Event filters',
      hint: 'Targets must match both the environment and tag filters.',
      content: (
        <>
          <Form.Item
            label="Events"
            name="eventCategories"
            rules={trigger ? undefined : [{ type: 'array', required: true, message: 'The trigger must have an event that it applies to.' }]}
            extra={trigger ? 'Leave empty to match the default events: machine enabled, became healthy, or found with warnings.' : undefined}
          >
            <Select mode="multiple" options={eventCategories} allowClear />
          </Form.Item>
          <Form.Item label="Environments" name="environmentIds" extra="Leave empty to match any environment the execution user can deploy to.">
            <Select mode="multiple" options={environmentOptions} loading={loadingEnvironments} optionFilterProp="label" allowClear />
          </Form.Item>
          {environmentError && <Alert className="mb-4" type="warning" showIcon message={environmentError} />}
          <Form.Item
            label="Target tags"
            name="tags"
            extra="Type a tag and press Enter. Leave empty to match targets regardless of tags."
          >
            <Select mode="tags" options={tagOptions} optionFilterProp="label" allowClear />
          </Form.Item>
        </>
      ),
    },
    {
      title: 'Deployment options',
      hint: 'Set how the trigger handles targets that already received the release.',
      content: (
        <>
          <Form.Item
            label="Redeploy the current release"
            name="shouldRedeploy"
            valuePropName="checked"
            extra="Allow deployment to targets that already received the current release."
          >
            <Switch />
          </Form.Item>
          {!trigger && (
            <Form.Item label="Create as disabled" name="isDisabled" valuePropName="checked">
              <Switch />
            </Form.Item>
          )}
        </>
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
          <Link to={cancelPath} className="text-sm font-medium text-squid-blue hover:underline">
            {trigger ? 'Trigger details' : 'Choose a type'}
          </Link>
        </nav>
        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
          <h1 className="m-0 min-w-0 break-words text-xl font-semibold text-slate-800">
            {trigger ? `Edit ${trigger.name}` : deploymentTargetAutoDeployLabel}
          </h1>
          <Button
            className="ml-auto shrink-0"
            color="green"
            variant="solid"
            htmlType="submit"
            loading={saving}
            disabled={refreshRequired || !canUpdate}
          >
            {trigger ? 'Save changes' : 'Create Trigger'}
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
            action={refreshRequired && <Button loading={saving} onClick={async () => {
              setSaving(true)
              try { await readLatest() } finally { setSaving(false) }
            }}>Reload revision</Button>}
          />
        )}
        {!canUpdate && <Alert type="warning" showIcon message="The latest revision has no editable configuration." />}
        {error && <Alert type="error" showIcon message={error} />}
        {sections.map(({ title, hint, content }) => (
          <details key={title} open className="group overflow-hidden rounded-lg border border-slate-200">
            <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 bg-slate-50 px-4 py-3 text-left hover:bg-slate-100 md:grid-cols-[11rem_minmax(0,1fr)_auto] [&::-webkit-details-marker]:hidden">
              <span className="text-sm font-semibold text-slate-700">{title}</span>
              <span className="col-start-1 row-start-2 text-xs text-slate-500 md:col-start-2 md:row-start-1">{hint}</span>
              <DownOutlined aria-hidden className="col-start-2 row-start-1 -rotate-90 text-slate-400 transition-transform group-open:rotate-0 md:col-start-3" />
            </summary>
            <div className="grid gap-x-4 px-4 py-4 md:grid-cols-[11rem_minmax(0,1fr)]">
              <div className="min-w-0 md:col-start-2 [&_.ant-form-item:last-child]:mb-0">{content}</div>
            </div>
          </details>
        ))}
      </div>
    </Form>
  )
}
