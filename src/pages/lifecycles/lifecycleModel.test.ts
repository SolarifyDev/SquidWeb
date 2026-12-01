import { describe, expect, it } from 'vitest'
import type { LifecycleDto, LifecyclePhaseDto, LifecycleSummaryDto } from 'pages/apis/lifecycle'
import { DEFAULT_RETENTION, addEnvironment, buildLifecycleDetail, findLinkedLifecycle, lifecycleFromDto, lifecycleMatches, movePhase, newLifecycleBase, newPhase, phaseChain, phasePayload, progressSummary, readLifecycleDraft, readPhaseDraft, removeEnvironment, retentionSummary, slugifyLifecycleName, toRetentionUnitName, toRetentionUnitValue, toggleAutomatic } from './lifecycleModel'

function phase(overrides: Partial<LifecyclePhaseDto> = {}): LifecyclePhaseDto {
  return { id: 11, lifecycleId: 1, name: 'Test', sortOrder: 1, automaticDeploymentTargetIds: [], optionalDeploymentTargetIds: [], minimumEnvironmentsBeforePromotion: 0, isOptionalPhase: false, isPriorityPhase: false, ...overrides }
}

function summary(overrides: Partial<LifecycleSummaryDto> = {}): LifecycleSummaryDto {
  return { id: 1, name: 'Default', spaceId: 1, slug: 'default', releaseRetentionUnit: 0, releaseRetentionQuantity: 0, releaseRetentionKeepForever: true, tentacleRetentionUnit: 0, tentacleRetentionQuantity: 0, tentacleRetentionKeepForever: true, ...overrides }
}

function dto(phases: LifecyclePhaseDto[], lifecycle = summary()): LifecycleDto {
  return { id: 1, name: 'Default', slug: 'default', description: 'Main path', spaceId: 1, json: '', lastModifiedOn: null, lastModifiedBy: '', phases, lifecycle }
}

describe('retention', () => {
  it.each([
    [{ keepAll: true, quantity: 3, unit: 'Releases' }, 'Keep all (default)'],
    [{ keepAll: false, quantity: 3, unit: 'Releases' }, 'Keep 3 releases'],
    [{ keepAll: false, quantity: 1, unit: 'Releases' }, 'Keep 1 release'],
    [{ keepAll: false, quantity: 30, unit: 'Days' }, 'Keep 30 days'],
    [{ keepAll: false, quantity: 2, unit: 'Weeks' }, 'Keep 2 weeks'],
  ] as const)('summary_%o', (retention, expected) => {
    expect(retentionSummary(retention)).toBe(expected)
  })

  it.each([[0, 'Days'], [1, 'Weeks'], [2, 'Months'], [3, 'Years'], [4, 'Releases'], [null, 'Days']] as const)('unit_%s_%s_RoundTrips', (value, name) => {
    expect(toRetentionUnitName(value)).toBe(name)
    if (value !== null) expect(toRetentionUnitValue(name)).toBe(value)
  })
})

describe('reading', () => {
  it('sortsPhasesBySortOrder', () => {
    const row = lifecycleFromDto(dto([phase({ id: 2, name: 'Prod', sortOrder: 2 }), phase({ id: 1, name: 'Test', sortOrder: 1 })]))

    expect(row.phases.map((item) => item.name)).toEqual(['Test', 'Prod'])
  })

  it.each([
    [{ isOptionalPhase: true }, 'optional'],
    [{ minimumEnvironmentsBeforePromotion: 2 }, 'minimum'],
    [{}, 'all'],
  ] as const)('progress_%o', (overrides, expected) => {
    expect(readPhaseDraft(phase(overrides), 0).progress).toBe(expected)
  })

  it('environments_AutomaticFirstThenManual', () => {
    const draft = readPhaseDraft(phase({ automaticDeploymentTargetIds: [5], optionalDeploymentTargetIds: [6] }), 0)

    expect(draft.environments).toEqual([{ environmentId: 5, automatic: true }, { environmentId: 6, automatic: false }])
  })

  it.each([
    [{}, false],
    [{ releaseRetentionKeepForever: true }, true],
    [{ tentacleRetentionQuantity: 3 }, true],
  ])('retentionOverridden_%o', (overrides, expected) => {
    expect(readPhaseDraft(phase(overrides), 0).retentionOverridden).toBe(expected)
  })

  it('lifecycleRetention_ReadsLimitedPolicy', () => {
    const draft = readLifecycleDraft(lifecycleFromDto(dto([], summary({ releaseRetentionKeepForever: false, releaseRetentionQuantity: 3, releaseRetentionUnit: 4 }))))

    expect(draft.releaseRetention).toEqual({ keepAll: false, quantity: 3, unit: 'Releases' })
    expect(draft.fileRetention).toEqual(DEFAULT_RETENTION)
  })

  it('newLifecycle_StartsEmptyWithDefaults', () => {
    expect(readLifecycleDraft()).toEqual({ name: '', description: '', releaseRetention: DEFAULT_RETENTION, fileRetention: DEFAULT_RETENTION, phases: [] })
  })
})

describe('editing phases', () => {
  const phases = ['a', 'b', 'c'].map((key) => newPhase(key))

  it.each([
    [0, 1, ['b', 'a', 'c']],
    [2, -1, ['a', 'c', 'b']],
    [0, -1, ['a', 'b', 'c']],
    [2, 1, ['a', 'b', 'c']],
  ])('move_%i_by_%i', (index, delta, expected) => {
    expect(movePhase(phases, index, delta).map((item) => item.key)).toEqual(expected)
  })

  it('addEnvironment_IsManualAndNotDuplicated', () => {
    const once = addEnvironment(newPhase('a'), 3)

    expect(once.environments).toEqual([{ environmentId: 3, automatic: false }])
    expect(addEnvironment(once, 3)).toBe(once)
  })

  it('toggleAndRemoveEnvironment', () => {
    const withTwo = addEnvironment(addEnvironment(newPhase('a'), 3), 4)

    expect(toggleAutomatic(withTwo, 1).environments[1].automatic).toBe(true)
    expect(removeEnvironment(withTwo, 0).environments).toEqual([{ environmentId: 4, automatic: false }])
  })
})

describe('summaries', () => {
  it.each([
    [[], 'Default conventions'],
    [[{ name: 'TEST' }, { name: 'PRD' }], 'TEST → PRD'],
    [[{ name: '' }, { name: 'PRD' }], 'Phase 1 → PRD'],
  ])('chain_%#', (phases, expected) => {
    expect(phaseChain(phases)).toBe(expected)
  })

  it.each([
    ['all', 'All must complete'],
    ['minimum', '2 must complete'],
    ['optional', 'Optional phase'],
  ] as const)('progress_%s', (progress, expected) => {
    expect(progressSummary({ ...newPhase('a'), progress, minimumCount: 2 })).toBe(expected)
  })

  it.each([['default', true], ['main path', true], ['test', true], ['prod', false]])('matches_%s', (query, expected) => {
    expect(lifecycleMatches(lifecycleFromDto(dto([phase()])), query)).toBe(expected)
  })
})

describe('payload', () => {
  it('phase_InheritedRetentionSendsNulls', () => {
    const payload = phasePayload({ ...newPhase('a'), name: ' Test ', environments: [{ environmentId: 1, automatic: true }, { environmentId: 2, automatic: false }], progress: 'minimum', minimumCount: 1 }, 0, 9)

    expect(payload).toEqual({ id: 0, lifecycleId: 9, name: 'Test', sortOrder: 1, automaticDeploymentTargetIds: [1], optionalDeploymentTargetIds: [2], minimumEnvironmentsBeforePromotion: 1, isOptionalPhase: false, isPriorityPhase: false, releaseRetentionKeepForever: null, releaseRetentionQuantity: null, releaseRetentionUnit: null, tentacleRetentionKeepForever: null, tentacleRetentionQuantity: null, tentacleRetentionUnit: null })
  })

  it.each([
    [{ keepAll: true, quantity: 5, unit: 'Days' }, { releaseRetentionKeepForever: true, releaseRetentionQuantity: null, releaseRetentionUnit: null }],
    [{ keepAll: false, quantity: 5, unit: 'Releases' }, { releaseRetentionKeepForever: false, releaseRetentionQuantity: 5, releaseRetentionUnit: 4 }],
  ] as const)('phase_OverriddenRetention_%#', (releaseRetention, expected) => {
    expect(phasePayload({ ...newPhase('a'), retentionOverridden: true, releaseRetention }, 0, 1)).toMatchObject(expected)
  })

  it('lifecycle_AppliesDraftOverBase', () => {
    const draft = { ...readLifecycleDraft(), name: ' Release Train ', description: '  ', releaseRetention: { keepAll: false, quantity: 3, unit: 'Releases' as const }, phases: [newPhase('a'), newPhase('b')] }
    const detail = buildLifecycleDetail(draft, summary({ id: 4 }))

    expect(detail.lifecycle).toMatchObject({ id: 4, slug: 'default', name: 'Release Train', description: null, releaseRetentionKeepForever: false, releaseRetentionQuantity: 3, releaseRetentionUnit: 4, tentacleRetentionKeepForever: true, tentacleRetentionQuantity: 0 })
    expect(detail.phases.map((item) => [item.sortOrder, item.lifecycleId])).toEqual([[1, 4], [2, 4]])
  })

  it.each([['Release Train', 'release-train'], ["Dev's \"Fast\" Lane", 'devs-fast-lane'], ['!!!', 'fallback']])('newBaseSlug_%s', (name, slug) => {
    expect(newLifecycleBase({ ...readLifecycleDraft(), name }, 2, 'fallback').slug).toBe(slug)
  })

  it.each([['Release Train', 'release-train'], ['  A  B ', 'a-b']])('slugify_%s', (name, slug) => {
    expect(slugifyLifecycleName(name)).toBe(slug)
  })
})

describe('deep links', () => {
  const rows = [lifecycleFromDto(dto([])), { ...lifecycleFromDto(dto([])), id: 2, slug: 'Hotfix' }]

  it.each([
    ['?lifecycleId=2', 2],
    ['?lifecycleId=2&lifecycleSlug=default', 2],
    ['?lifecycleSlug=hotfix', 2],
    ['?lifecycleId=99', undefined],
  ])('%s', (search, expected) => {
    expect(findLinkedLifecycle(rows, search)?.id).toBe(expected)
  })
})
