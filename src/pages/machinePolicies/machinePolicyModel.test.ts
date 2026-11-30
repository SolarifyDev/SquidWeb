import type { MachinePolicyDto } from 'pages/apis/machinePolicy'
import { cleanupSummary, clampNonNegativeInt, composeDuration, createDefaultMachinePolicy, formatDuration, getScriptPolicy, hasErrors, normalizePolicy, parseMachinePolicyId, patchSection, policyListSummary, policyMatches, scheduleSummary, sortPolicies, splitDuration, toSavePayload, validatePolicy, withScriptPolicy, withScriptRunType, type DurationField } from './machinePolicyModel'

const policy = (overrides: Partial<MachinePolicyDto> = {}): MachinePolicyDto => ({ ...createDefaultMachinePolicy(1), name: 'Default Machine Policy', ...overrides })

describe('parseMachinePolicyId', () => {
  it.each([
    [undefined, null],
    ['new', null],
    ['NEW', null],
    ['12', 12],
    ['MachinePolicies-7', 7],
    ['MachinePolicies-0', null],
    ['abc', null],
  ])('%s → %s', (raw, expected) => {
    expect(parseMachinePolicyId(raw)).toBe(expected)
  })
})

describe('normalizePolicy', () => {
  it('fills missing sections and script policies with defaults', () => {
    const partial = { spaceId: 9, name: 'P', machineHealthCheckPolicy: { healthCheckScheduleType: 'Never', healthCheckType: 'RunScript', scriptPolicies: { Bash: { runType: 'CustomScript', scriptBody: 'echo' } } } } as unknown as MachinePolicyDto
    const normalized = normalizePolicy(partial, 3)

    expect(normalized.spaceId).toBe(3)
    expect(normalized.machineHealthCheckPolicy.healthCheckScheduleType).toBe('Never')
    expect(getScriptPolicy(normalized, 'Bash')).toEqual({ runType: 'CustomScript', scriptBody: 'echo' })
    expect(getScriptPolicy(normalized, 'PowerShell').runType).toBe('InheritFromDefault')
    expect(normalized.machineConnectivityPolicy.retryAttempts).toBe(5)
  })
})

describe('patches', () => {
  it('patches one section without touching the rest', () => {
    const original = policy()
    const next = patchSection(original, 'machineConnectivityPolicy', { retryAttempts: 9 })

    expect(next.machineConnectivityPolicy).toEqual({ ...original.machineConnectivityPolicy, retryAttempts: 9 })
    expect(next.machineCleanupPolicy).toBe(original.machineCleanupPolicy)
    expect(original.machineConnectivityPolicy.retryAttempts).toBe(5)
  })

  it.each([
    ['CustomScript', 'keep me', 'keep me'],
    ['InheritFromDefault', 'keep me', null],
  ] as const)('switching to %s → body %s', (runType, body, expected) => {
    const withBody = withScriptPolicy(withScriptRunType(policy(), 'Bash', 'CustomScript'), 'Bash', { scriptBody: body })

    expect(getScriptPolicy(withScriptRunType(withBody, 'Bash', runType), 'Bash').scriptBody).toBe(expected)
  })

  it('starts a custom script with an empty body', () => {
    expect(getScriptPolicy(withScriptRunType(policy(), 'PowerShell', 'CustomScript'), 'PowerShell')).toEqual({ runType: 'CustomScript', scriptBody: '' })
  })
})

describe('durations', () => {
  it.each([
    [null, 0],
    [undefined, 0],
    [-4, 0],
    [3.9, 3],
    [Number.NaN, 0],
  ])('clampNonNegativeInt(%s) → %i', (value, expected) => {
    expect(clampNonNegativeInt(value)).toBe(expected)
  })

  it.each([
    [90061, ['days', 'hours', 'minutes', 'seconds'], { days: 1, hours: 1, minutes: 1, seconds: 1 }],
    [7200, ['minutes', 'seconds'], { days: 0, hours: 0, minutes: 120, seconds: 0 }],
    [3661, ['hours', 'minutes', 'seconds'], { days: 0, hours: 1, minutes: 1, seconds: 1 }],
  ] as Array<[number, DurationField[], Record<DurationField, number>]>)('splitDuration(%i, %j)', (seconds, fields, expected) => {
    expect(splitDuration(seconds, fields)).toEqual(expected)
  })

  it.each([
    [{ days: 0, hours: 0, minutes: 120, seconds: 30 }, ['minutes', 'seconds'], 7230],
    [{ days: 2, hours: 30, minutes: 0, seconds: 0 }, ['days', 'hours', 'minutes'], 2 * 86400 + 23 * 3600],
    [{ days: 0, hours: 30, minutes: 75, seconds: 0 }, ['hours', 'minutes', 'seconds'], 30 * 3600 + 59 * 60],
  ] as Array<[Record<DurationField, number>, DurationField[], number]>)('composeDuration(%j, %j) → %i', (parts, fields, expected) => {
    expect(composeDuration(parts, fields)).toBe(expected)
  })

  it.each([
    [3600, '1 hour'],
    [90, '1 minute 30 seconds'],
    [86400 * 2 + 60, '2 days 1 minute'],
    [0, '0 seconds'],
    [null, '0 seconds'],
  ])('formatDuration(%s) → %s', (seconds, expected) => {
    expect(formatDuration(seconds)).toBe(expected)
  })
})

describe('summaries', () => {
  const withHealth = (patch: Partial<MachinePolicyDto['machineHealthCheckPolicy']>) => patchSection(policy(), 'machineHealthCheckPolicy', patch)

  it.each([
    [withHealth({}), 'Health checks every 1 hour'],
    [withHealth({ healthCheckScheduleType: 'Never' }), 'No automatic health checks'],
    [withHealth({ healthCheckScheduleType: 'Cron', healthCheckCronExpression: '0 */6 * * *' }), 'Health checks on the schedule 0 */6 * * *'],
    [withHealth({ healthCheckScheduleType: 'Cron', healthCheckCronExpression: ' ' }), 'Health checks on the schedule (not set)'],
  ])('scheduleSummary → %s', (input, expected) => {
    expect(scheduleSummary(input)).toBe(expected)
  })

  it.each([
    [policy(), 'Never delete targets automatically'],
    [patchSection(policy(), 'machineCleanupPolicy', { deleteMachinesBehavior: 'DeleteUnavailableMachines', deleteMachinesAfterSeconds: 172800 }), 'Delete targets unavailable for 2 days'],
  ])('cleanupSummary → %s', (input, expected) => {
    expect(cleanupSummary(input)).toBe(expected)
  })

  it('summarises a policy in one line for the list', () => {
    expect(policyListSummary(policy())).toBe('Health checks every 1 hour · Unavailable targets fail the health check')
  })
})

describe('list', () => {
  it('puts the default policy first, then sorts by name', () => {
    const sorted = sortPolicies([policy({ name: 'beta' }), policy({ name: 'Alpha' }), policy({ name: 'Zed', isDefault: true })])
    expect(sorted.map((item) => item.name)).toEqual(['Zed', 'Alpha', 'beta'])
  })

  it.each([
    ['cloud', true],
    ['transient', true],
    ['windows', false],
    ['', true],
  ])('policyMatches("%s") → %s', (query, expected) => {
    expect(policyMatches(policy({ name: 'Cloud targets', description: 'For transient VMs' }), query)).toBe(expected)
  })
})

describe('validation + save payload', () => {
  it.each([
    [policy(), {}],
    [policy({ name: '  ' }), { name: 'Give the policy a name.' }],
    [patchSection(policy(), 'machineHealthCheckPolicy', { healthCheckScheduleType: 'Cron', healthCheckCronExpression: '' }), { cron: 'Enter a cron expression, or choose another schedule.' }],
  ])('validatePolicy #%#', (input, expected) => {
    const errors = validatePolicy(input)

    expect(errors).toEqual(expected)
    expect(hasErrors(errors)).toBe(Object.keys(expected).length > 0)
  })

  it.each([
    [null, 0],
    [7, 7],
  ])('policyId %s → payload id %i, trimmed name and description', (policyId, expectedId) => {
    const payload = toSavePayload(policy({ id: policyId ?? 0, name: '  Cloud ', description: null }), policyId, 4)

    expect(payload).toMatchObject({ id: expectedId, spaceId: 4, name: 'Cloud', description: '' })
  })
})
