import { useEffect, useMemo, useState } from 'react'
import { Alert, Descriptions, Form, Input, Radio, Select, Switch, message } from 'antd'
import { StatusChip } from 'components/listPage/ListPage'
import {
  createProjectTrigger, getProjectTrigger, updateProjectTrigger, type ProjectTriggerDetail, type ProjectTriggerSummary,
} from 'pages/apis/projectTrigger'
import type { ProjectTriggerEditorProps } from './projectTriggerTypes'
import { missingTriggerActionPermissions, triggerErrorBody, triggerErrorCode, triggerErrorMessage } from './projectTriggerUi'
import {
  describeSchedule, firstPhaseEnvironmentIds, formatScheduledNextDue, getTimeZoneOptions, scheduledActions, scheduledConfiguration, scheduledFormValues,
  type ScheduleFields, type ScheduledFormValues,
} from './scheduledTrigger'
import ScheduledTriggerSchedule from './ScheduledTriggerSchedule'
import TriggerEditorForm from './TriggerEditorForm'
import { useProjectTriggerPermissions } from './useProjectTriggerPermissions'
import { useScheduledTriggerOptions } from './useScheduledTriggerOptions'
import { loadTriggerChannelNames, loadTriggerEnvironmentNames } from './useTriggerTargets'

export function ScheduledTriggerActionSummary({ trigger }: { trigger: ProjectTriggerSummary }) {
  const [summary, setSummary] = useState<{
    action: string
    channel: string
    source?: string
    destination: string
    scheduleText?: string
  }>()

  useEffect(() => {
    const controller = new AbortController()
    setSummary(undefined)
    if (!trigger.isAvailable) return () => controller.abort()

    getProjectTrigger({ projectId: trigger.projectId, spaceId: trigger.spaceId, triggerId: trigger.id }, {
      signal: controller.signal, silentLoading: true,
    }).then(async ({ configuration, nextDueAt }) => {
      if (!configuration || controller.signal.aborted) return
      const [environmentNames, channelNames] = await Promise.all([
        loadTriggerEnvironmentNames(trigger.spaceId).catch(() => new Map<number, string>()),
        loadTriggerChannelNames(trigger.projectId).catch(() => new Map<number, string>()),
      ])
      if (controller.signal.aborted) return

      const environmentName = (id: unknown) => (
        typeof id === 'number' ? environmentNames.get(id) : undefined
      ) ?? `Environment #${String(id)}`
      const channelName = configuration.channelId == null
        ? 'any channel'
        : (typeof configuration.channelId === 'number' ? channelNames.get(configuration.channelId) : undefined)
          ?? `Channel #${String(configuration.channelId)}`
      const destination = environmentName(configuration.destinationEnvironmentId)
      const action = trigger.actionType === 'DeployLatestRelease'
        ? 'Deploy the latest release'
        : trigger.actionType === 'DeployLatestReleaseToEnvironment'
          ? 'Deploy the latest release'
          : 'Deploy a new release'
      const scheduledAt = configuration.schedule as Partial<ScheduleFields> | undefined
      const schedule = describeSchedule(scheduledAt ?? {})
      const nextRun = scheduledAt?.type === 'CronExpression'
        ? formatScheduledNextDue(nextDueAt ?? trigger.nextDueAt, String(configuration.timeZoneId ?? 'UTC'))
        : undefined
      setSummary({
        action,
        channel: channelName,
        source: trigger.actionType === 'DeployLatestRelease' ? environmentName(configuration.sourceEnvironmentId) : undefined,
        destination,
        scheduleText: scheduledAt?.type === 'CronExpression'
          ? (nextRun ? `next run ${nextRun}` : schedule || 'next run unavailable')
          : schedule,
      })
    }).catch(() => {})

    return () => controller.abort()
  }, [trigger.id, trigger.projectId, trigger.spaceId, trigger.revision, trigger.isAvailable, trigger.actionType, trigger.nextDueAt])

  if (!summary) return <span>{scheduledActions.find((item) => item.actionType === trigger.actionType)?.label ?? trigger.actionType}</span>
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span>{summary.action} in</span>
      <StatusChip tone="info" dot={false}>{summary.channel}</StatusChip>
      {summary.source && <><span>from</span><StatusChip tone="neutral" dot={false}>{summary.source}</StatusChip></>}
      <span>to</span>
      <StatusChip tone="neutral" dot={false}>{summary.destination}</StatusChip>
      {summary.scheduleText && <span>{summary.scheduleText}</span>}
    </div>
  )
}

export function ScheduledTriggerSummary({ configuration, trigger, title }: {
  configuration: Record<string, unknown>
  trigger?: ProjectTriggerSummary
  title?: string
}) {
  const { channelId, destinationEnvironmentId, sourceEnvironmentId, shouldRedeploy, useDefaultReleaseVersioning, timeZoneId, schedule } = configuration
  const channelLabel = channelId == null ? 'Any channel' : (trigger?.channelName ?? `Channel #${channelId}`)
  return (
    <Descriptions title={title} size="small" column={{ xs: 1, sm: 2 }}>
      <Descriptions.Item label="Channel">{channelLabel}</Descriptions.Item>
      {sourceEnvironmentId != null && <Descriptions.Item label="Source environment">Environment #{String(sourceEnvironmentId)}</Descriptions.Item>}
      <Descriptions.Item label="Destination environment">Environment #{String(destinationEnvironmentId)}</Descriptions.Item>
      {shouldRedeploy != null && <Descriptions.Item label="Redeploy current release">{shouldRedeploy ? 'Yes' : 'No'}</Descriptions.Item>}
      {useDefaultReleaseVersioning === true && <Descriptions.Item label="Release versioning">Default Squid versioning</Descriptions.Item>}
      <Descriptions.Item label="Time zone">{String(timeZoneId)}</Descriptions.Item>
      <Descriptions.Item label="Schedule">{describeSchedule((schedule ?? {}) as Partial<ScheduleFields>)}</Descriptions.Item>
    </Descriptions>
  )
}

const namedOption = ({ id, name }: { id: number; name: string }) => ({ label: name, value: id })

export default function ScheduledTriggerEditor({
  scope, trigger, availableTypes, projectLifecycleId, cancelPath, onSaved, onNotFound,
}: ProjectTriggerEditorProps) {
  const { hasPermission } = useProjectTriggerPermissions(scope.projectId)
  const [form] = Form.useForm<ScheduledFormValues>()
  const [initial] = useState(() => {
    const action = scheduledActions.find((item) => trigger
      ? item.actionType === trigger.actionType
      : availableTypes?.some((type) => type.triggerType === 'Scheduled' && type.actionType === item.actionType))!
    return scheduledFormValues(action.actionType, trigger)
  })
  const timeZoneOptions = useMemo(() => getTimeZoneOptions([initial.timeZoneId]), [initial.timeZoneId])
  const action = Form.useWatch('actionType', form) ?? initial.actionType
  const channelId = Form.useWatch('channelId', form)
  const destination = Form.useWatch('destinationEnvironmentId', form)
  const restricted = action === 'DeployLatestReleaseToEnvironment'
  const channelRequired = action !== 'DeployLatestRelease'
  const { options, lifecycles, error: optionsError, retry } = useScheduledTriggerOptions(scope, availableTypes, restricted)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState('')
  const [latest, setLatest] = useState<ProjectTriggerDetail>()
  const channel = options?.channels.find((item) => item.id === channelId)
  const lifecycle = channel && lifecycles?.find((item) => item.id === (channel.lifecycleId ?? projectLifecycleId))
  const firstPhaseIds = firstPhaseEnvironmentIds(lifecycle?.phases ?? [])
  const destinations = (options?.environments ?? []).filter((env) => !restricted || firstPhaseIds.has(env.id))
  const ready = !!options && (!restricted || !!lifecycles)
  const validDestination = destinations.some((env) => env.id === destination)
  const actions = scheduledActions.filter((item) => !missingTriggerActionPermissions(hasPermission, item.actionType, 'Scheduled').length && options?.types.some(
    (type) => type.triggerType === 'Scheduled' && type.actionType === item.actionType,
  ))
  const available = actions.some((item) => item.actionType === action)
  const editable = !latest || (latest.isAvailable && latest.triggerType === 'Scheduled' && latest.configuration?.schemaVersion === 1 && !!latest.configuration.schedule)
  const saveDisabled = !ready || !available || !editable || (!!conflict && !latest) || !!optionsError
    || (channelRequired && !!options?.channelError)

  useEffect(() => {
    if (trigger || form.getFieldValue('timeZoneId')) return
    const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone
    form.setFieldValue('timeZoneId', browserZone)
  }, [form, trigger])

  useEffect(() => {
    if (ready && (!restricted || !options?.channelError) && destination != null && !validDestination) {
      form.setFieldValue('destinationEnvironmentId', undefined)
    }
  }, [form, ready, restricted, options?.channelError, destination, validDestination])

  const readLatest = async () => {
    if (!trigger) return
    setLatest(undefined)
    setSaving(true)
    try {
      setLatest(await getProjectTrigger({ ...scope, triggerId: trigger.id }))
      setError('')
    } catch (err) {
      if (triggerErrorCode(err) === 404) onNotFound()
      else setError(triggerErrorMessage(err, 'Failed to load the latest revision.'))
    } finally {
      setSaving(false)
    }
  }

  const save = async (values: ScheduledFormValues) => {
    if (saving || saveDisabled || !options) return
    setError('')
    setSaving(true)
    try {
      const configuration = scheduledConfiguration(values)
      const current = latest ?? trigger
      // The server compares the stored JSON to decide whether to reset the execution user and schedule.
      const keepExecution = current?.configuration != null && values.actionType === initial.actionType
        && JSON.stringify(configuration) === JSON.stringify(scheduledConfiguration(initial))
      const command = {
        ...scope, triggerType: 'Scheduled', actionType: keepExecution ? current.actionType : values.actionType,
        name: values.name.trim(), description: values.description?.trim() || null,
        configuration: keepExecution ? current.configuration! : configuration,
      }
      const change = trigger
        ? await updateProjectTrigger({ ...command, triggerId: trigger.id, expectedRevision: latest?.revision ?? trigger.revision })
        : await createProjectTrigger({ ...command, isDisabled: values.isDisabled })
      message.success(trigger ? 'Trigger updated.' : 'Trigger created.')
      onSaved(change)
    } catch (err) {
      const text = triggerErrorMessage(err, 'Failed to save the trigger.')
      const code = triggerErrorCode(err)
      if (code === 409 && trigger) {
        setConflict(text)
        await readLatest()
      } else if (code === 404) {
        onNotFound()
      } else {
        setError(text)
        const fieldErrors = triggerErrorBody(err)?.fieldErrors
        if (code === 400 && Array.isArray(fieldErrors)) {
          const errors = new Map<string, string[]>()
          for (const { field, message: detail } of fieldErrors) {
            if (typeof field !== 'string' || typeof detail !== 'string') continue
            const name = field.split('.').pop()!.replace(/\[\d+\]$/, '').replace(/^./, (c) => c.toLowerCase())
            errors.set(name, [...(errors.get(name) ?? []), detail])
          }
          form.setFields([...errors].map(([name, messages]) => ({ name: name as keyof ScheduledFormValues, errors: messages })))
          const hidden = [...errors].filter(([name]) => !form.getFieldInstance(name))
          if (hidden.length) setError([text, ...hidden.flatMap(([, details]) => details)].join(' '))
        }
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
        <Form.Item name="name" rules={[{ required: true, whitespace: true }, { max: 200 }]}>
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
      title: 'Trigger action',
      hint: 'Choose the release, channel and environments for this deployment.',
      content: (
        <>
          <Form.Item label="Action" name="actionType" rules={[{ required: true }]}>
            <Radio.Group aria-label="Action" className="!flex flex-col items-start gap-3">
              {actions.map((item) => (
                <Radio aria-label={item.label} value={item.actionType} key={item.actionType}>
                  <span className="block font-medium">{item.label}</span>
                  <span className="block text-xs leading-5 text-[var(--sq-text-tertiary)]">{item.description}</span>
                </Radio>
              ))}
            </Radio.Group>
          </Form.Item>
          <Form.Item label="Channel" name="channelId" rules={[
            { required: channelRequired, message: 'Select a channel.' },
            { validator: (_, id) => id == null || options?.channels.some((item) => item.id === id)
              ? Promise.resolve() : Promise.reject(new Error('Select an available channel.')) },
          ]}>
            <Select aria-label="Channel" placeholder={channelRequired ? 'Select a channel' : 'Any channel'} options={options?.channels.map(namedOption)} allowClear={!channelRequired} showSearch optionFilterProp="label" />
          </Form.Item>
          {options?.channelError && (
            <Alert className="mb-4" type={channelRequired ? 'error' : 'warning'} showIcon message="Channel list unavailable"
              description={options.channelError} action={<button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" onClick={retry}>Retry</button>} />
          )}
          {action === 'DeployLatestRelease' && (
            <Form.Item label="Source environment" name="sourceEnvironmentId" rules={[
              { required: true, message: 'Select a source environment.' },
              { validator: (_, id) => !id || options?.environments.some((item) => item.id === id)
                ? Promise.resolve() : Promise.reject(new Error('Select a visible environment.')) },
            ]}>
              <Select aria-label="Source environment" placeholder="Select a source environment" options={options?.environments.map(namedOption)} showSearch optionFilterProp="label" />
            </Form.Item>
          )}
          <Form.Item label="Destination environment" name="destinationEnvironmentId" rules={[{ required: true, message: 'Select a destination environment.' }]}
            extra={restricted && ready && channel && !destinations.length ? 'No visible environments in the first lifecycle phase.' : undefined}>
            <Select aria-label="Destination environment" placeholder="Select a destination environment" options={destinations.map(namedOption)} disabled={!ready || (restricted && !channel)} showSearch optionFilterProp="label" />
          </Form.Item>
        </>
      ),
    },
    {
      title: 'Deployment options',
      hint: 'Set how this trigger handles releases and deployments.',
      content: (
        <>
          {action === 'DeployNewRelease' && (
            <Form.Item
              label="Use default Squid release versioning"
              name="useDefaultReleaseVersioning"
              valuePropName="checked"
              extra="Override custom or unrecognized release versioning strategies (such as projects imported from Octopus) with Squid's default numeric versioning."
            >
              <Switch aria-label="Use default Squid release versioning" />
            </Form.Item>
          )}
          {action !== 'DeployNewRelease' && (
            <Form.Item label="Redeploy the current release" name="shouldRedeploy" valuePropName="checked"
              extra="Allow deployment when the destination already has the selected release."><Switch aria-label="Redeploy the current release" /></Form.Item>
          )}
          {!trigger && (
            <Form.Item label="Create as disabled" name="isDisabled" valuePropName="checked"><Switch aria-label="Create as disabled" /></Form.Item>
          )}
        </>
      ),
    },
    {
      title: 'Trigger schedule',
      hint: 'Choose when to run the trigger and which time zone to use.',
      content: (
        <ScheduledTriggerSchedule form={form} timeZoneField={
          <Form.Item label="Time zone" name="timeZoneId" rules={[
            { required: true, message: 'Select a time zone.' },
            { validator: (_, id) => !id || timeZoneOptions.some((item) => item.id === id)
              ? Promise.resolve() : Promise.reject(new Error('Select an available time zone.')) },
          ]}>
            <Select aria-label="Time zone" placeholder="Select a time zone" showSearch optionFilterProp="label" options={timeZoneOptions.map(({ id, displayName }) => ({ value: id, label: displayName }))} />
          </Form.Item>
        } />
      ),
    },
  ]

  return (
    <TriggerEditorForm form={form} initial={initial} title={trigger ? `Edit ${trigger.name}` : 'Create scheduled trigger'}
      editing={!!trigger} cancelPath={cancelPath} saving={saving} saveDisabled={saveDisabled} onFinish={save} sections={sections}>
      {optionsError && <Alert type="error" showIcon message={optionsError} action={<button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" onClick={retry}>Retry</button>} />}
      {options && !available && <Alert type="warning" showIcon message="This action is unavailable." />}
      {conflict && (
        <Alert type="warning" showIcon message={conflict} description={latest ? (
          <>
            <p>Review revision {latest.revision} before saving your edits.</p>
            <p>{latest.name} · {latest.actionType}{latest.description && ` · ${latest.description}`}</p>
            {editable && latest.configuration ? <ScheduledTriggerSummary title="Configuration" configuration={latest.configuration} /> : 'This trigger can no longer be edited.'}
          </>
        ) : 'Load the latest revision to review your edits.'}
          action={!latest && <button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" disabled={saving} onClick={readLatest}>Reload revision</button>} />
      )}
      {error && <Alert type="error" showIcon message={error} />}
    </TriggerEditorForm>
  )
}
