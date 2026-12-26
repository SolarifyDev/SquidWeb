import type { ServerTaskLogCategoryValue, ServerTaskLogElementDto } from 'pages/apis/serverTask'

export type NormalizedLogCategory = 'Info' | 'Warning' | 'Error' | 'Unknown'
type HealthCheckEventKind = 'starting' | 'target' | 'completed'


interface FormattedHealthCheckLog {
  messageText: string
  detail?: string | null
  category?: NormalizedLogCategory
}

export function normalizeLogCategory(value: ServerTaskLogCategoryValue): NormalizedLogCategory {
  if (typeof value === 'number') {
    if (value === 0) return 'Info'
    if (value === 1) return 'Warning'
    if (value === 2) return 'Error'
    return 'Unknown'
  }

  if (value === 'Info' || value === 'Warning' || value === 'Error') return value
  return 'Unknown'
}

function parseJsonObject(value: string | null | undefined): Record<string, unknown> | null {
  if (!value) return null
  const trimmed = value.trim()
  if (!trimmed.startsWith('{')) return null

  try {
    const parsed = JSON.parse(trimmed)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>
  } catch {
    return null
  }

  return null
}

function readStringField(source: Record<string, unknown> | null, names: string[]): string | null {
  if (!source) return null
  for (const name of names) {
    const value = source[name]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return null
}

function readNumberField(source: Record<string, unknown> | null, names: string[]): number | null {
  if (!source) return null
  for (const name of names) {
    const value = source[name]
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.trim()) {
      const parsed = Number(value)
      if (Number.isFinite(parsed)) return parsed
    }
  }
  return null
}

function readBooleanField(source: Record<string, unknown> | null, names: string[]): boolean | null {
  if (!source) return null
  for (const name of names) {
    const value = source[name]
    if (typeof value === 'boolean') return value
    if (typeof value === 'number') return value !== 0
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase()
      if (normalized === 'true') return true
      if (normalized === 'false') return false
    }
  }
  return null
}

function detectHealthCheckEventKind(log: ServerTaskLogElementDto, payload: Record<string, unknown> | null): HealthCheckEventKind | null {
  const eventType = readStringField(payload, ['eventType', 'EventType', 'type', 'Type', 'name', 'Name'])
  if (eventType) {
    const normalized = eventType.toLowerCase().replace(/\s+/g, '')
    if (normalized.includes('healthcheckstartingevent')) return 'starting'
    if (normalized.includes('healthchecktargetresultevent')) return 'target'
    if (normalized.includes('healthcheckcompletedevent')) return 'completed'
  }

  const combined = `${log.messageText ?? ''} ${log.detail ?? ''} ${log.source ?? ''}`.toLowerCase()
  if (combined.includes('healthcheckstartingevent')) return 'starting'
  if (combined.includes('healthchecktargetresultevent')) return 'target'
  if (combined.includes('healthcheckcompletedevent')) return 'completed'
  return null
}

function parseCountFromText(sourceText: string, pattern: RegExp): number | null {
  const matched = sourceText.match(pattern)
  if (!matched || matched.length < 2) return null
  const parsed = Number(matched[1])
  return Number.isFinite(parsed) ? parsed : null
}

function formatHealthCheckLog(log: ServerTaskLogElementDto): FormattedHealthCheckLog | null {
  const detailObject = parseJsonObject(log.detail)
  const messageObject = parseJsonObject(log.messageText)
  const payload = detailObject ?? messageObject
  const kind = detectHealthCheckEventKind(log, payload)
  if (!kind) return null

  const sourceText = `${log.messageText ?? ''} ${log.detail ?? ''}`

  if (kind === 'starting') {
    const targetCount = readNumberField(payload, ['targetCount', 'TargetCount', 'healthCheckTargetCount', 'HealthCheckTargetCount'])
      ?? parseCountFromText(sourceText, /(\d+)\s+targets?/i)
    const stepName = readStringField(payload, ['stepName', 'StepName'])
    const actionName = readStringField(payload, ['actionName', 'ActionName'])
    const messageText = targetCount != null
      ? `[Health Check] Starting health check for ${targetCount} target${targetCount === 1 ? '' : 's'}...`
      : '[Health Check] Starting health check...'
    const detail = [stepName, actionName].filter(Boolean).join(' / ') || null
    return { messageText, detail }
  }

  if (kind === 'target') {
    const machineName = readStringField(payload, ['machineName', 'MachineName']) ?? 'target'
    const healthy = readBooleanField(payload, ['healthCheckHealthy', 'HealthCheckHealthy', 'healthy', 'Healthy'])
    const healthCheckDetail = readStringField(payload, ['healthCheckDetail', 'HealthCheckDetail', 'detail', 'Detail'])
    const isHealthy = healthy !== false
    const icon = isHealthy ? '✅' : '❌'
    const fallback = isHealthy ? 'ok' : 'unhealthy'
    return {
      messageText: `${icon} ${machineName}: ${healthCheckDetail || fallback}`,
      detail: isHealthy ? null : '⚠️ Excluded from remaining steps',
      category: isHealthy ? 'Info' : 'Warning',
    }
  }

  const healthyCount = readNumberField(payload, ['healthCheckHealthyCount', 'HealthCheckHealthyCount', 'healthyCount', 'HealthyCount'])
    ?? parseCountFromText(sourceText, /(\d+)\s+healthy/i)
  const unhealthyCount = readNumberField(payload, ['healthCheckUnhealthyCount', 'HealthCheckUnhealthyCount', 'unhealthyCount', 'UnhealthyCount'])
    ?? parseCountFromText(sourceText, /(\d+)\s+unhealthy/i)
  const messageText = healthyCount != null && unhealthyCount != null
    ? `[Health Check] Completed: ${healthyCount} healthy, ${unhealthyCount} unhealthy`
    : '[Health Check] Completed'
  const detail = (unhealthyCount ?? 0) > 0
    ? `⚠️ ${unhealthyCount} unhealthy target${unhealthyCount === 1 ? '' : 's'} excluded from remaining steps`
    : null
  return {
    messageText,
    detail,
    category: (unhealthyCount ?? 0) > 0 ? 'Warning' : 'Info',
  }
}

export interface FormattedLogLine {
  text: string
  detail?: string | null
  category: NormalizedLogCategory
}

/** A log line as people read it; health check events are written out. */
export function formatLogLine(line: ServerTaskLogElementDto): FormattedLogLine {
  const healthCheck = formatHealthCheckLog(line)

  return { text: healthCheck?.messageText ?? line.messageText, detail: healthCheck?.detail, category: healthCheck?.category ?? normalizeLogCategory(line.category) }
}
