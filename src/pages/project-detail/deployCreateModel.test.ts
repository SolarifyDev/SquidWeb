import { describe, it, expect } from 'vitest'
import type { DeploymentPreviewResult, DeploymentPreviewStepResult, DeploymentPreviewTargetResult } from 'pages/apis/deployment'
import type { ProjectProgression } from 'pages/apis/projectProgression'
import {
  availableTargets,
  blockingProblems,
  buildDeploymentRequestPayload,
  currentVersionByEnvironment,
  deployDisabledReason,
  excludedStepsSummary,
  failureModeSummary,
  filterStepCandidates,
  inferTargetMode,
  initialEnvironmentSelection,
  overlappingMachineIds,
  parseEnvironmentToken,
  parsePreselectedEnvironmentIds,
  partitionCreatedDeployments,
  previewProblemsHeadline,
  processLabel,
  retainAllowedMachines,
  retainTargetModes,
  scheduleSummary,
  skipActionIdsFor,
  stepPreviewStatus,
  targetSelectionSummary,
  targetStatus,
  toCreateDeploymentCommand,
  toIsoOrUndefined,
  toStepCandidates,
  type PayloadInput,
} from './deployCreateModel'

function target(machineId: number, machineName = `web-${machineId}`): DeploymentPreviewTargetResult {
  return { machineId, machineName, roles: ['web'] }
}

function step(overrides: Partial<DeploymentPreviewStepResult> = {}): DeploymentPreviewStepResult {
  return { stepId: 1, stepOrder: 1, stepName: 'Deploy', isDisabled: false, isApplicable: true, runnableActionIds: [1], requiredRoles: [], matchedTargets: [], ...overrides }
}

function preview(overrides: Partial<DeploymentPreviewResult> = {}): DeploymentPreviewResult {
  return { canDeploy: true, blockingReasons: [], availableMachineCount: 0, allowedEnvironmentIds: [], candidateTargets: [], steps: [], message: '', ...overrides }
}

function payloadInput(overrides: Partial<PayloadInput> = {}): PayloadInput {
  return { releaseId: 7, environmentId: 1, environmentName: 'TEST', failureMode: 'Off', targetMode: 'AllApplicable', specificMachineIds: [], excludedMachineIds: [], skipActionIds: [], ...overrides }
}

describe('query string', () => {
  it.each([
    ['Environments-12', 12],
    [' 3 ', 3],
    ['Environments-', null],
    ['', null],
  ])('parses environment token %j as %j', (raw, expected) => {
    expect(parseEnvironmentToken(raw)).toBe(expected)
  })

  it.each([
    ['environmentIds=Environments-1,Environments-2', [1, 2]],
    ['environmentIds=Environments-1&environmentIds=Environments-3', [1, 3]],
    ['environmentIds=Environments-1&environmentId=Environments-1', [1]],
    ['environmentId=Environments-4', [4]],
    ['environmentIds=,junk', []],
  ])('parses preselected environments from %s', (query, expected) => {
    expect(parsePreselectedEnvironmentIds(new URLSearchParams(query))).toEqual(expected)
  })

  it.each([
    [[2], [1, 2], [2]],
    [[9], [1, 2], [1]],
    [[], [1, 2], [1]],
    [[1], [], []],
  ])('selects %j when preselected and deployable is %j', (preselected, deployable, expected) => {
    expect(initialEnvironmentSelection(preselected, deployable)).toEqual(expected)
  })

  it.each([
    ['', undefined],
    ['not a date', undefined],
  ])('turns local datetime %j into %j', (input, expected) => {
    expect(toIsoOrUndefined(input)).toBe(expected)
  })

  it('turns a local datetime into an ISO string', () => {
    expect(toIsoOrUndefined('2026-11-29T10:30')).toBe(new Date('2026-11-29T10:30').toISOString())
  })
})

describe('steps', () => {
  const candidates = toStepCandidates([
    { id: 2, stepOrder: 2, name: 'Smoke test', isRequired: false, actions: [{ id: 20, isDisabled: false }, { id: 21, isDisabled: true }] },
    { id: 1, stepOrder: 1, name: 'Deploy web', isRequired: true, actions: [{ id: 10, isDisabled: false }] },
  ] as never)

  it('orders candidates by step order and keeps only enabled actions', () => {
    expect(candidates).toEqual([
      { stepId: 1, stepOrder: 1, name: 'Deploy web', isRequired: true, actionIds: [10] },
      { stepId: 2, stepOrder: 2, name: 'Smoke test', isRequired: false, actionIds: [20] },
    ])
  })

  it.each([
    ['', [1, 2]],
    ['  SMOKE ', [2]],
    ['nothing', []],
  ])('filters by %j', (text, expected) => {
    expect(filterStepCandidates(candidates, text).map((item) => item.stepId)).toEqual(expected)
  })

  it('skips the actions of excluded steps', () => {
    expect(skipActionIdsFor(candidates, [2])).toEqual([20])
  })
})

describe('currentVersionByEnvironment', () => {
  it('prefers the newest release and its current deployment per environment', () => {
    const deployment = (releaseVersion: string, isCurrent: boolean) => ({ deploymentId: 1, state: 'Success', releaseVersion, createdDate: '', completedTime: null, hasWarningsOrErrors: false, isCurrent })
    const progression = { releases: [{ deployments: { 1: [deployment('2.0.1', false), deployment('2.0.0', true)] } }, { deployments: { 1: [deployment('1.0.0', true)], 2: [deployment('1.0.0', false)] } }] } as unknown as ProjectProgression

    expect(Object.fromEntries(currentVersionByEnvironment(progression))).toEqual({ 1: '2.0.0', 2: '1.0.0' })
  })

  it('is empty without progression', () => {
    expect(currentVersionByEnvironment(null).size).toBe(0)
  })
})

describe('option summaries', () => {
  it.each([
    ['now', '', { value: 'Now', isDefault: true }],
    ['later', '', { value: 'Later', isDefault: false }],
    ['later', '2026-12-01T09:00', { value: 'Later, at 2026-12-01 09:00', isDefault: false }],
  ] as const)('schedule %s %j', (mode, input, expected) => {
    expect(scheduleSummary(mode, input)).toEqual(expected)
  })

  it.each([
    [0, { value: 'No steps excluded', isDefault: true }],
    [1, { value: '1 step excluded', isDefault: false }],
    [3, { value: '3 steps excluded', isDefault: false }],
  ])('excluded steps %i', (count, expected) => {
    expect(excludedStepsSummary(count)).toEqual(expected)
  })

  it.each([
    ['Off', { value: 'Do not use guided failure mode', isDefault: true }],
    ['EnvironmentDefault', { value: 'Use the default setting from the target environment', isDefault: false }],
    ['On', { value: 'Use guided failure mode', isDefault: false }],
  ] as const)('failure mode %s', (mode, expected) => {
    expect(failureModeSummary(mode)).toEqual(expected)
  })

  it.each([
    ['AllApplicable', 0, 0, { value: 'All included', isDefault: true }],
    ['IncludeSpecific', 0, 0, { value: 'Specific targets', isDefault: false }],
    ['IncludeSpecific', 2, 0, { value: '2 specific targets', isDefault: false }],
    ['ExcludeSpecific', 0, 0, { value: 'Excluded targets', isDefault: false }],
    ['ExcludeSpecific', 0, 1, { value: '1 excluded target', isDefault: false }],
  ] as const)('target selection %s (%i specific, %i excluded)', (mode, specific, excluded, expected) => {
    expect(targetSelectionSummary(mode, specific, excluded)).toEqual(expected)
  })
})

describe('target selection sync', () => {
  it.each([
    [['1'], [], 'IncludeSpecific'],
    [[], ['1'], 'ExcludeSpecific'],
    [[], [], 'AllApplicable'],
  ] as const)('infers mode from specific %j and excluded %j', (specific, excluded, expected) => {
    expect(inferTargetMode([...specific], [...excluded])).toBe(expected)
  })

  it('drops machines that are no longer offered and environments no longer selected', () => {
    expect(retainAllowedMachines({ 1: ['a', 'b'], 2: ['c'] }, [1], { 1: [{ value: 'a' }] })).toEqual({ 1: ['a'] })
  })

  it('returns the same object when nothing changes', () => {
    const prev = { 1: ['a'] }

    expect(retainAllowedMachines(prev, [1], { 1: [{ value: 'a' }] })).toBe(prev)
  })

  it('keeps chosen modes and infers the rest', () => {
    expect(retainTargetModes({ 1: 'ExcludeSpecific' }, [1, 2], { 2: ['x'] }, {})).toEqual({ 1: 'ExcludeSpecific', 2: 'IncludeSpecific' })
  })

  it('returns the same modes object when nothing changes', () => {
    const prev = { 1: 'AllApplicable' as const }

    expect(retainTargetModes(prev, [1], {}, {})).toBe(prev)
  })

  it('finds machines that are both specific and excluded', () => {
    expect(overlappingMachineIds(['1', '2'], ['2', '3'])).toEqual(['2'])
  })
})

describe('request payloads', () => {
  it.each([
    ['Off', false],
    ['On', true],
    ['EnvironmentDefault', undefined],
  ] as const)('maps failure mode %s to useGuidedFailure %j', (failureMode, expected) => {
    expect(buildDeploymentRequestPayload(payloadInput({ failureMode })).useGuidedFailure).toBe(expected)
  })

  it.each([
    ['AllApplicable', [], []],
    ['IncludeSpecific', [3, 4], []],
    ['ExcludeSpecific', [], [5]],
  ] as const)('sends only the machines of mode %s', (targetMode, specific, excluded) => {
    const payload = buildDeploymentRequestPayload(payloadInput({ targetMode, specificMachineIds: ['3', '4', 'x', '0'], excludedMachineIds: ['5'] }))

    expect([payload.specificMachineIds, payload.excludedMachineIds]).toEqual([specific, excluded])
  })

  it('names the deployment after its environment and converts machine ids for the create command', () => {
    const payload = buildDeploymentRequestPayload(payloadInput({ targetMode: 'IncludeSpecific', specificMachineIds: ['3'], skipActionIds: [9], queueTime: 'q' }))

    expect(toCreateDeploymentCommand(payload)).toEqual({ releaseId: 7, environmentId: 1, name: 'Deploy to TEST', comments: '', forcePackageDownload: false, forcePackageRedeployment: false, useGuidedFailure: false, formValues: {}, queueTime: 'q', queueTimeExpiry: undefined, specificMachineIds: ['3'], excludedMachineIds: [], skipActionIds: [9] })
  })

  it('splits created deployments from failed environments', () => {
    const created = { environmentId: 1, deploymentId: 10, taskId: 100 }
    const settled: PromiseSettledResult<typeof created>[] = [{ status: 'fulfilled', value: created }, { status: 'rejected', reason: new Error('boom') }]

    expect(partitionCreatedDeployments([1, 2], settled)).toEqual({ succeeded: [created], failedEnvironmentIds: [2] })
  })
})

describe('deploy readiness & preview problems', () => {
  it.each([
    [0, false, false, 'Select at least one environment'],
    [1, true, false, 'Checking the deployment preview…'],
    [1, false, false, 'Resolve the preview problems first'],
    [2, false, true, null],
  ])('%i environments, loading %s, passed %s → %j', (environmentCount, previewLoading, previewPassed, expected) => {
    expect(deployDisabledReason({ environmentCount, previewLoading, previewPassed })).toBe(expected)
  })

  it.each([
    [[], [{ environment: 'PRD', reason: 'Deployment preview failed' }]],
    [['No snapshot', 'No targets'], [{ environment: 'PRD', reason: 'No snapshot' }, { environment: 'PRD', reason: 'No targets' }]],
  ])('turns blocking reasons %j into problems', (reasons, expected) => {
    expect(blockingProblems('PRD', reasons)).toEqual(expected)
  })

  it.each([
    [[{ reason: 'Network error' }], 'The deployment preview could not be built'],
    [[{ environment: 'PRD', reason: 'a' }, { environment: 'PRD', reason: 'b' }], "This release can't be deployed to PRD yet"],
    [[{ environment: 'PRD', reason: 'a' }, { environment: 'TEST', reason: 'b' }], "This release can't be deployed to 2 environments yet"],
  ])('headline for %j', (problems, expected) => {
    expect(previewProblemsHeadline(problems)).toBe(expected)
  })
})

describe('preview table', () => {
  it('lists targets matched by applicable steps once, else the environment candidates', () => {
    const matched = preview({ steps: [step({ matchedTargets: [target(1), target(2)] }), step({ matchedTargets: [target(1)] }), step({ isApplicable: false, matchedTargets: [target(3)] })], candidateTargets: [target(9)] })

    expect(availableTargets(matched).map((item) => item.machineId)).toEqual([1, 2])
    expect(availableTargets(preview({ candidateTargets: [target(9), target(9)] })).map((item) => item.machineId)).toEqual([9])
  })

  it.each([
    [undefined, 3, '3 steps'],
    [preview({ steps: [step(), step({ isApplicable: false })] }), 3, '1 step'],
  ])('process label', (result, includedSteps, expected) => {
    expect(processLabel(result, includedSteps)).toBe(expected)
  })

  it.each([
    ['no preview yet', undefined, { tone: 'unknown', label: '–' }],
    ['healthy targets', preview({ candidateTargets: [target(1)] }), { tone: 'healthy', label: '1 available' }],
    ['some unavailable', preview({ candidateTargets: [target(1)], excludedTargets: [target(2)] }), { tone: 'warning', label: '1 available, 1 unavailable' }],
    ['count without names', preview({ availableMachineCount: 4 }), { tone: 'healthy', label: '4 available' }],
    ['no targets needed', preview(), { tone: 'none', label: 'No targets required' }],
    ['blocked without targets', preview({ canDeploy: false, excludedTargets: [target(2)] }), { tone: 'warning', label: 'No available targets, 1 unavailable' }],
  ])('target status: %s', (_, result, expected) => {
    expect(targetStatus(result)).toEqual(expected)
  })

  it.each([
    ['matched', step({ matchedTargets: [target(1), target(2)] }), { tone: 'healthy', label: '2 targets matched' }],
    ['unmatched', step({ requiredRoles: ['web'], reason: 'No targets in role web' }), { tone: 'warning', label: 'No targets in role web' }],
    ['unmatched without reason', step({ requiredRoles: ['web'] }), { tone: 'warning', label: 'No matched targets' }],
    ['needs no roles', step(), { tone: 'none', label: 'No targets required' }],
    ['not applicable', step({ isApplicable: false }), { tone: 'none', label: 'Not applicable' }],
  ])('step status: %s', (_, item, expected) => {
    expect(stepPreviewStatus(item)).toEqual(expected)
  })
})
