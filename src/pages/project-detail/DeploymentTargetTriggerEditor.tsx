import { useEffect, useMemo, useState } from 'react'
import { TagOutlined } from '@ant-design/icons'
import { Alert, Descriptions, Form, Input, Select, Switch, message } from 'antd'
import { StatusChip } from 'components/listPage/ListPage'
import { usePermissions } from 'contexts/PermissionContext'
import { createProjectTrigger, getProjectTrigger, updateProjectTrigger, type ProjectTriggerSummary } from 'pages/apis/projectTrigger'
import TriggerEditorForm from './TriggerEditorForm'
import type { ProjectTriggerEditorProps } from './projectTriggerTypes'
import { formatTriggerLabel, triggerErrorCode, triggerErrorMessage } from './projectTriggerUi'
import { loadTriggerEnvironmentNames, useTriggerTargets } from './useTriggerTargets'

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
  const filters = configuration as (Partial<DeploymentTargetFilters> & { roles?: string[] }) | null | undefined
  return {
    eventCategories: filters?.eventCategories ?? [],
    environmentIds: filters?.environmentIds ?? [],
    tags: filters?.tags ?? filters?.roles ?? [],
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
    <Descriptions size="small" column={{ xs: 1, sm: 2 }}>
      <Descriptions.Item label="Events">{eventLabels(filters.eventCategories).join(', ')}</Descriptions.Item>
      <Descriptions.Item label="Environments">
        {filters.environmentIds.map((id) => `Environment #${id}`).join(', ') || 'All eligible environments'}
      </Descriptions.Item>
      <Descriptions.Item label="Target tags">{filters.tags.join(', ') || 'Any'}</Descriptions.Item>
      <Descriptions.Item label="Redeploy current release">{filters.shouldRedeploy ? 'Yes' : 'No'}</Descriptions.Item>
    </Descriptions>
  )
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

        const environmentNames = await loadTriggerEnvironmentNames(spaceId)
        if (!controller.signal.aborted) setSummary({ filters, environmentNames })
      })
      .catch(() => {})
    return () => controller.abort()
  }, [id, projectId, spaceId, revision, isAvailable])

  if (!summary || !isAvailable) return formatTriggerLabel(trigger.actionType)
  const { filters, environmentNames } = summary

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span>Automatically deploy when</span>
      {eventLabels(filters.eventCategories).map((event) => (
        <StatusChip key={event} tone="info" dot={false}>{event}</StatusChip>
      ))}
      {filters.environmentIds.length ? (
        <>
          <span>in</span>
          {filters.environmentIds.map((envId) => (
            <StatusChip key={envId} tone="neutral" dot={false}>{environmentNames?.get(envId) ?? `Environment #${envId}`}</StatusChip>
          ))}
        </>
      ) : <span>in any environment</span>}
      {filters.tags.length > 0 && (
        <>
          <span>for targets tagged</span>
          {filters.tags.map((tag) => (
            <StatusChip key={tag} tone="neutral" dot={false}><TagOutlined aria-hidden />{tag}</StatusChip>
          ))}
        </>
      )}
    </div>
  )
}

export default function DeploymentTargetTriggerEditor({ scope, trigger, cancelPath, onSaved, onNotFound }: ProjectTriggerEditorProps) {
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
      if (triggerErrorCode(err) === 404) {
        onNotFound()
        return
      }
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
      const code = triggerErrorCode(err)
      if (code === 404) {
        onNotFound()
      } else if (current && code === 409) {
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
          name="name"
          rules={[{ required: true, whitespace: true, message: 'Enter a name.' }, { max: 200 }]}
        >
          <Input aria-label="Name" placeholder="Trigger name" maxLength={200} />
        </Form.Item>
      ),
    },
    {
      title: 'Description',
      hint: 'An optional note about this trigger.',
      defaultOpen: !!initial.description?.trim(),
      content: (
        <Form.Item name="description">
          <Input.TextArea aria-label="Description" placeholder="Trigger description" autoSize={{ minRows: 2, maxRows: 6 }} />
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
    <TriggerEditorForm
      form={form}
      initial={initial}
      title={trigger ? `Edit ${trigger.name}` : deploymentTargetAutoDeployLabel}
      editing={!!trigger}
      cancelPath={cancelPath}
      saving={saving}
      saveDisabled={refreshRequired || !canUpdate}
      sections={sections}
      onFinish={save}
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
            <button
              type="button"
              className="sq-btn sq-btn-neutral sq-btn-sm"
              disabled={saving}
              aria-busy={saving}
              onClick={async () => {
                setSaving(true)
                try { await readLatest() } finally { setSaving(false) }
              }}
            >
              {saving ? <><span className="sq-btn-spinner" aria-hidden />Reloading…</> : 'Reload revision'}
            </button>
          )}
        />
      )}
      {!canUpdate && <Alert type="warning" showIcon message="The latest revision has no editable configuration." />}
      {error && <Alert type="error" showIcon message={error} />}
    </TriggerEditorForm>
  )
}
