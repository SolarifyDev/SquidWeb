import type { LifecyclePhaseDto } from 'pages/apis/lifecycle'
import type { ProjectTriggerDetail } from 'pages/apis/projectTrigger'

export const scheduledActions = [
  { actionType: 'DeployLatestRelease', label: 'Deploy latest release', description: 'Promote the latest successful deployment from the source environment, or deploy it there again.' },
  { actionType: 'DeployNewRelease', label: 'Deploy new release', description: 'Create a release in the selected channel and deploy it to the destination.' },
  { actionType: 'DeployLatestReleaseToEnvironment', label: 'Deploy latest release to environment', description: 'Deploy the newest release in the channel to a first-phase environment.' },
] as const

export type ScheduledAction = typeof scheduledActions[number]['actionType']
export const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const localTimePattern = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/

export function getTimeZoneOptions(additionalIds: Array<string | undefined> = []) {
  const intl = Intl as typeof Intl & { supportedValuesOf?: (key: 'timeZone') => string[] }
  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const ids = new Set([
    ...(intl.supportedValuesOf?.('timeZone') ?? []),
    browserZone,
    ...additionalIds.filter((id): id is string => !!id),
  ])
  return [...ids].sort().map((id) => {
    try {
      const offsetName = new Intl.DateTimeFormat('en', { timeZone: id, timeZoneName: 'shortOffset' })
        .formatToParts(new Date()).find(({ type }) => type === 'timeZoneName')?.value ?? 'GMT'
      const offsetMatch = /^GMT([+-])(\d{1,2})(?::(\d{2}))?$/.exec(offsetName)
      const offset = offsetMatch
        ? `UTC${offsetMatch[1]}${offsetMatch[2].padStart(2, '0')}:${offsetMatch[3] ?? '00'}`
        : 'UTC+00:00'
      return { id, displayName: `(${offset}) ${id}` }
    } catch {
      return { id, displayName: id }
    }
  })
}

export interface ScheduleFields {
  type: 'Daily' | 'DaysPerMonth' | 'CronExpression'
  interval: 'Once' | 'Hours' | 'Minutes'
  daysOfWeek: string[]
  every?: number
  runAfter: string
  runUntil: string
  startTime: string
  on: 'SpecificDate' | 'SpecificDayOfWeek'
  date: string
  dayOfWeekOrdinal: string
  dayOfWeek: string
  expression: string
}

export interface ScheduledFormValues extends ScheduleFields {
  name: string
  description?: string | null
  isDisabled: boolean
  actionType: ScheduledAction
  timeZoneId: string
  channelId?: number
  sourceEnvironmentId?: number
  destinationEnvironmentId?: number
  shouldRedeploy: boolean
  useDefaultReleaseVersioning: boolean
}

type StoredConfiguration = Partial<Pick<ScheduledFormValues,
  'channelId' | 'sourceEnvironmentId' | 'destinationEnvironmentId' | 'shouldRedeploy' | 'useDefaultReleaseVersioning' | 'timeZoneId'
>> & { schedule?: Partial<ScheduleFields> }

export function scheduledFormValues(actionType: ScheduledAction, trigger?: ProjectTriggerDetail): ScheduledFormValues {
  const config: StoredConfiguration = trigger?.configuration ?? {}
  return {
    type: 'Daily', interval: 'Once', daysOfWeek: [...weekdays], startTime: '09:00',
    runAfter: '09:00', runUntil: '17:00', every: 1, on: 'SpecificDate', date: '1',
    dayOfWeekOrdinal: 'First', dayOfWeek: 'Monday', expression: '',
    ...Object.fromEntries(Object.entries(config.schedule ?? {}).filter(([, value]) => value != null)),
    actionType, name: trigger?.name ?? '', description: trigger?.description, isDisabled: trigger?.isDisabled ?? false,
    channelId: config.channelId ?? undefined, sourceEnvironmentId: config.sourceEnvironmentId ?? undefined,
    destinationEnvironmentId: config.destinationEnvironmentId, shouldRedeploy: config.shouldRedeploy ?? false,
    useDefaultReleaseVersioning: actionType === 'DeployNewRelease' && config.useDefaultReleaseVersioning === true,
    timeZoneId: config.timeZoneId ?? '',
  }
}

export function scheduledConfiguration(values: ScheduledFormValues) {
  const { type, interval, startTime, on, actionType } = values
  let schedule
  switch (type) {
    case 'Daily': {
      const daysOfWeek = [...new Set(values.daysOfWeek)]
      schedule = interval === 'Once' ? { type, daysOfWeek, interval, startTime } : {
        type, daysOfWeek, interval, every: values.every ?? 1, runAfter: values.runAfter, runUntil: values.runUntil,
      }
      break
    }
    case 'DaysPerMonth':
      schedule = on === 'SpecificDate' ? { type, on, date: values.date, startTime } : {
        type, on, dayOfWeekOrdinal: values.dayOfWeekOrdinal, dayOfWeek: values.dayOfWeek, startTime,
      }
      break
    case 'CronExpression':
      schedule = { type, expression: values.expression.trim() }
      break
  }
  return {
    schemaVersion: 1, timeZoneId: values.timeZoneId, schedule,
    destinationEnvironmentId: values.destinationEnvironmentId,
    ...(values.channelId != null ? { channelId: values.channelId } : {}),
    ...(actionType === 'DeployLatestRelease' ? { sourceEnvironmentId: values.sourceEnvironmentId } : {}),
    ...(actionType !== 'DeployNewRelease' ? { shouldRedeploy: values.shouldRedeploy } : {}),
    ...(actionType === 'DeployNewRelease' && values.useDefaultReleaseVersioning ? { useDefaultReleaseVersioning: true } : {}),
  }
}

export function firstPhaseEnvironmentIds(phases: LifecyclePhaseDto[]) {
  const ordered = [...phases].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
  const ids = new Set<number>()
  for (const phase of ordered) {
    for (const id of phase.automaticDeploymentTargetIds ?? []) ids.add(id)
    for (const id of phase.optionalDeploymentTargetIds ?? []) ids.add(id)
    if (!phase.isOptionalPhase) break
  }
  return ids
}

export function describeSchedule(schedule: Partial<ScheduleFields>) {
  switch (schedule.type) {
    case 'Daily': {
      const time = schedule.interval === 'Once' ? schedule.startTime
        : `every ${schedule.every ?? 1} ${schedule.interval?.toLowerCase()} from ${schedule.runAfter} to ${schedule.runUntil}`
      return `${schedule.daysOfWeek?.join(', ')} · ${time}`
    }
    case 'DaysPerMonth':
      return schedule.on === 'SpecificDate' ? `Day ${schedule.date} of each month at ${schedule.startTime}`
        : `${schedule.dayOfWeekOrdinal} ${schedule.dayOfWeek} of each month at ${schedule.startTime}`
    case 'CronExpression':
      return schedule.expression
  }
}

export function formatScheduledNextDue(nextDueAt: string | null | undefined, timeZone: string) {
  if (!nextDueAt) return undefined
  const date = new Date(nextDueAt)
  if (Number.isNaN(date.getTime())) return undefined
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone, year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
    }).format(date)
  } catch {
    return date.toLocaleString()
  }
}
