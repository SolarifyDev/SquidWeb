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
}

type StoredConfiguration = Partial<Pick<ScheduledFormValues,
  'channelId' | 'sourceEnvironmentId' | 'destinationEnvironmentId' | 'shouldRedeploy' | 'timeZoneId'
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
  }
}

export function firstPhaseEnvironmentIds(phases: LifecyclePhaseDto[]) {
  const [first] = [...phases].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
  return new Set([...(first?.automaticDeploymentTargetIds ?? []), ...(first?.optionalDeploymentTargetIds ?? [])])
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

function cronValues(field: string, min: number, max: number, names: Record<string, number> = {}) {
  const values = new Set<number>()
  for (const part of field.toUpperCase().split(',')) {
    if (!part) return null
    const slashParts = part.split('/')
    if (slashParts.length > 2) return null
    const [range, stepText] = slashParts
    if (!range || (slashParts.length === 2 && !stepText)) return null
    const step = stepText ? Number(stepText) : 1
    if (!Number.isInteger(step) || step < 1) return null
    const [startText, endText] = range === '*' || range === '?' ? [String(min), String(max)]
      : range.includes('-') ? range.split('-')
        : stepText != null ? [range, String(max)] : [range, range]
    if (!startText || !endText) return null
    const start = names[startText] ?? Number(startText)
    const end = names[endText] ?? Number(endText)
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < min || end > max || start > end) return null
    for (let value = start; value <= end; value += step) values.add(value)
  }
  return values.size > 0 ? values : null
}

export function nextCronExecution(expression: string | undefined, timeZone: string) {
  const fields = expression?.trim().split(/\s+/) ?? []
  if (fields.length !== 6 && fields.length !== 7) return undefined
  const [seconds, minutes, hours, monthDays, months, weekDays, years] = fields
  const secondsSet = cronValues(seconds, 0, 59)
  const minutesSet = cronValues(minutes, 0, 59)
  const hoursSet = cronValues(hours, 0, 23)
  const monthDaysSet = cronValues(monthDays, 1, 31)
  const monthNames = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 }
  const monthsSet = cronValues(months, 1, 12, monthNames)
  const weekDayNames = { SUN: 1, MON: 2, TUE: 3, WED: 4, THU: 5, FRI: 6, SAT: 7 }
  const weekDaysSet = cronValues(weekDays, 1, 7, weekDayNames)
  const yearsSet = years ? cronValues(years, 1970, 2199) : null
  if (!secondsSet || !minutesSet || !hoursSet || !monthDaysSet || !monthsSet || !weekDaysSet || (years && !yearsSet)) return undefined

  let formatter: Intl.DateTimeFormat
  try {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone, year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short',
      hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
    })
  } catch {
    return undefined
  }

  const firstSecond = Math.min(...secondsSet)
  const maxYear = yearsSet ? Math.max(...yearsSet) : null
  const date = new Date()
  date.setUTCSeconds(0, 0)
  date.setUTCMinutes(date.getUTCMinutes() + 1)
  const limit = date.getTime() + 366 * 24 * 60 * 60 * 1000
  const days = { Sun: 1, Mon: 2, Tue: 3, Wed: 4, Thu: 5, Fri: 6, Sat: 7 }
  while (date.getTime() <= limit) {
    const parts = Object.fromEntries(formatter.formatToParts(date).map(({ type, value }) => [type, value]))
    const year = Number(parts.year)
    if (maxYear != null && year > maxYear) return undefined
    const month = Number(parts.month)
    const day = Number(parts.day)
    const weekday = days[parts.weekday as keyof typeof days] ?? 0
    const hour = Number(parts.hour)
    const minute = Number(parts.minute)
    const dayMatches = monthDaysSet.has(day)
    const weekdayMatches = weekDaysSet.has(weekday)
    const calendarDayMatches = monthDays === '?' ? weekdayMatches
      : weekDays === '?' ? dayMatches
        : monthDays === '*' ? weekdayMatches
          : weekDays === '*' ? dayMatches
            : dayMatches || weekdayMatches
    if (!monthsSet.has(month) || !calendarDayMatches || (yearsSet && !yearsSet.has(year))) {
      date.setUTCMinutes(date.getUTCMinutes() + (hour < 22 ? (22 - hour) * 60 : minute < 59 ? 59 - minute : 1))
      continue
    }
    if (!hoursSet.has(hour)) {
      date.setUTCMinutes(date.getUTCMinutes() + (minute < 29 ? 29 - minute : minute > 30 && minute < 59 ? 59 - minute : 1))
      continue
    }
    if (minutesSet.has(minute)) {
      date.setUTCSeconds(firstSecond, 0)
      return new Intl.DateTimeFormat('en-US', {
        timeZone, year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
      }).format(date)
    }
    date.setUTCMinutes(date.getUTCMinutes() + 1)
  }
  return undefined
}
