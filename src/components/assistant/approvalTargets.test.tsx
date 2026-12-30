import { render, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as environmentApi from 'pages/apis/environment'
import * as projectApi from 'pages/apis/project'
import * as releaseApi from 'pages/apis/release'
import type { PlanConfirmation, PlanOperationSummary } from 'pages/apis/planApproval'
import ApprovalCard from './ApprovalCard'
import {
  formatOperationDisplay,
  isGenericDeploySummary,
  normalizeResourceKind,
  useResolvedApprovalTargets,
  type ResolvedTargetLookups,
} from './approvalTargets'

vi.mock('pages/apis/environment', () => ({ getEnvironments: vi.fn() }))
vi.mock('pages/apis/project', () => ({ getProjects: vi.fn() }))
vi.mock('pages/apis/release', () => ({ getRelease: vi.fn() }))

const LOOKUPS: ResolvedTargetLookups = {
  projects: new Map([[1, 'Web Shop'], [2, 'Billing API']]),
  environments: new Map([[1, 'Development'], [2, 'Staging'], [3, 'Production']]),
  releases: new Map([[2, { version: '1.1.0', projectId: 1 }]]),
}

describe('normalizeResourceKind', () => {
  it('mapsNumericRestResourceKindsAndPreservesStrings', () => {
    expect(normalizeResourceKind(1)).toBe('Project')
    expect(normalizeResourceKind(3)).toBe('Environment')
    expect(normalizeResourceKind(4)).toBe('Release')
    expect(normalizeResourceKind(5)).toBe('Deployment')
    expect(normalizeResourceKind('4')).toBe('Release')
    expect(normalizeResourceKind('Environment')).toBe('Environment')
    expect(normalizeResourceKind(null)).toBe('Target')
    expect(normalizeResourceKind(undefined)).toBe('Target')
  })
})

describe('isGenericDeploySummary', () => {
  it('recognizesGenericSummariesAndKeepsSpecificOnes', () => {
    expect(isGenericDeploySummary('Deploy a release to an environment.')).toBe(true)
    expect(isGenericDeploySummary('Deploy release Web Shop 1.1.0 to Development')).toBe(false)
    expect(isGenericDeploySummary('Delete project Shop')).toBe(false)
  })
})

describe('formatOperationDisplay', () => {
  it('enrichesGenericDeploySummaryUsingServerVerifiedTargetIds', () => {
    const op: PlanOperationSummary = {
      ref: 'op',
      operationId: 'Deployment_CreateDeployment',
      summary: 'Deploy a release to an environment.',
      risk: 3,
      targets: [
        { kind: 'Release', id: 2, placements: [{ projectId: 1 }] },
        { kind: 'Environment', id: 1 },
      ],
    }

    const display = formatOperationDisplay(op, LOOKUPS)

    expect(display.headline).toBe('Deploy Web Shop 1.1.0 to Development')
    expect(display.targetBadges).toEqual([
      { kind: 'Project', value: 'Web Shop' },
      { kind: 'Release', value: '1.1.0' },
      { kind: 'Environment', value: 'Development' },
    ])
  })

  it('usesServerProvidedTargetNamesDirectlyWhenPresent', () => {
    const op: PlanOperationSummary = {
      ref: 'op',
      operationId: 'Deployment_CreateDeployment',
      summary: 'Deploy a release to an environment.',
      targets: [
        { kind: 'Project', id: 9, name: 'Payments' },
        { kind: 'Release', id: 99, name: '3.4.0' },
        { kind: 'Environment', id: 4, name: 'QA' },
      ],
    }

    const display = formatOperationDisplay(op, { projects: new Map(), environments: new Map(), releases: new Map() })

    expect(display.headline).toBe('Deploy Payments 3.4.0 to QA')
    expect(display.targetBadges).toEqual([
      { kind: 'Project', value: 'Payments' },
      { kind: 'Release', value: '3.4.0' },
      { kind: 'Environment', value: 'QA' },
    ])
  })

  it('fallsBackGracefullyToIdsWhenLookupsAreUnavailable', () => {
    const op: PlanOperationSummary = {
      ref: 'op',
      operationId: 'Deployment_CreateDeployment',
      summary: 'Deploy a release to an environment.',
      targets: [
        { kind: 'Release', id: 2 },
        { kind: 'Environment', id: 1 },
      ],
    }

    const display = formatOperationDisplay(op, { projects: new Map(), environments: new Map(), releases: new Map() })

    expect(display.headline).toBe('Deploy Release #2 to Environment #1')
    expect(display.targetBadges).toEqual([
      { kind: 'Release', value: '#2' },
      { kind: 'Environment', value: '#1' },
    ])
  })

  it('preservesRicherServerSummaryVerbatim', () => {
    const op: PlanOperationSummary = {
      ref: 'op1',
      operationId: 'Deployment_CreateDeployment',
      summary: 'Deploy release Web 1.0.0 to Development',
      details: ['2 deployment targets in Development'],
    }

    const display = formatOperationDisplay(op, LOOKUPS)

    expect(display.headline).toBe('Deploy release Web 1.0.0 to Development')
    expect(display.targetBadges).toEqual([])
  })

  it('handlesNumericRestTargetKindsWithoutCrashing', () => {
    const op: PlanOperationSummary = {
      ref: 'op',
      operationId: 'Deployment_CreateDeployment',
      summary: 'Deploy a release to an environment.',
      risk: 3,
      targets: [
        { kind: 4, id: 2, placements: [{ projectId: 1 }] },
        { kind: 3, id: 1 },
      ],
    }

    const display = formatOperationDisplay(op, LOOKUPS)

    expect(display.headline).toBe('Deploy Web Shop 1.1.0 to Development')
    expect(display.targetBadges).toEqual([
      { kind: 'Project', value: 'Web Shop' },
      { kind: 'Release', value: '1.1.0' },
      { kind: 'Environment', value: 'Development' },
    ])
  })

  it('prefersServerDetailsFirstLineAsHeadlineAndShowsRemainingDetailsAsListForGenericDeploySummary', () => {
    const op: PlanOperationSummary = {
      ref: 'op',
      operationId: 'Deployment_CreateDeployment',
      summary: 'Deploy a release to an environment.',
      risk: 2,
      targets: [
        { kind: 4, id: 2, placements: [{ projectId: 1 }] },
        { kind: 3, id: 2 },
      ],
      details: [
        'Deploy release 1.1.0 of project "Web Shop" (#1) to environment "Staging" (#2)',
        'Runs on the Squid server; no deployment targets',
        'Steps: 1 will run (Run script)',
        'Currently in Staging: 1.0.0',
      ],
    }

    const display = formatOperationDisplay(op, LOOKUPS)

    expect(display.headline).toBe('Deploy release 1.1.0 of project "Web Shop" (#1) to environment "Staging" (#2)')
    expect(display.detailLines).toEqual([
      'Runs on the Squid server; no deployment targets',
      'Steps: 1 will run (Run script)',
      'Currently in Staging: 1.0.0',
    ])
    expect(display.targetBadges).toEqual([])
  })

  it('keepsSpecificSummaryAsHeadlineAndAllDetailsInList', () => {
    const op: PlanOperationSummary = {
      ref: 'op1',
      operationId: 'DeleteProject',
      summary: 'Delete project Shop',
      details: ['Removes 2 releases'],
    }

    const display = formatOperationDisplay(op, LOOKUPS)

    expect(display.headline).toBe('Delete project Shop')
    expect(display.detailLines).toEqual(['Removes 2 releases'])
  })
})

describe('useResolvedApprovalTargets and ApprovalCard server preference', () => {
  afterEach(() => {
    vi.resetAllMocks()
    document.body.innerHTML = ''
  })

  it('rendersApprovalCardWithNumericRestTargetKindsAndDetailsWithoutRunningLookups', () => {
    const confirmation: PlanConfirmation = {
      planId: 'plan-rest-1',
      risk: 2,
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
      operations: [{
        ref: 'op1',
        operationId: 'Deployment_CreateDeployment',
        summary: 'Deploy a release to an environment.',
        risk: 2,
        targets: [{ kind: 4, id: 2, placements: [{ projectId: 1 }] }, { kind: 3, id: 2 }],
        details: [
          'Deploy release 1.1.0 of project "Web Shop" (#1) to environment "Staging" (#2)',
          'Runs on the Squid server; no deployment targets',
        ],
      }],
    }

    render(
      <ul>
        <ApprovalCard
          approval={{ confirmation, expiresAt: confirmation.expiresAt }}
          spaceId={1}
          now={Date.now()}
          busy={false}
          onApprove={vi.fn()}
          onReject={vi.fn()}
        />
      </ul>,
    )

    expect(screen.getByText('Deploy release 1.1.0 of project "Web Shop" (#1) to environment "Staging" (#2)')).toBeInTheDocument()
    expect(screen.getByText('Runs on the Squid server; no deployment targets')).toBeInTheDocument()
    expect(screen.queryByText('Deploy a release to an environment.')).toBeNull()
    expect(environmentApi.getEnvironments).not.toHaveBeenCalled()
    expect(projectApi.getProjects).not.toHaveBeenCalled()
    expect(releaseApi.getRelease).not.toHaveBeenCalled()
  })

  it('doesNotRefetchLookupsWhenPollDeliversANewConfirmationObjectWithSameUnnamedTargets', async () => {
    vi.mocked(environmentApi.getEnvironments).mockResolvedValue({ environments: [{ id: 1, name: 'Development' }], count: 1 } as never)
    vi.mocked(projectApi.getProjects).mockResolvedValue({ projects: [{ id: 1, name: 'Web Shop' }], count: 1 } as never)
    vi.mocked(releaseApi.getRelease).mockResolvedValue({ id: 99, version: '2.0.0', projectId: 1 } as never)

    const makeConfirmation = (): PlanConfirmation => ({
      planId: 'plan-legacy',
      risk: 2,
      expiresAt: '2026-12-20T10:00:00Z',
      operations: [{
        ref: 'op1',
        operationId: 'Deployment_CreateDeployment',
        summary: 'Deploy a release to an environment.',
        targets: [{ kind: 4, id: 99, placements: [{ projectId: 1 }] }, { kind: 3, id: 1 }],
      }],
    })

    const { rerender } = renderHook(
      ({ confirmation }) => useResolvedApprovalTargets(1, confirmation),
      { initialProps: { confirmation: makeConfirmation() } },
    )

    await waitFor(() => expect(environmentApi.getEnvironments).toHaveBeenCalledTimes(1))
    expect(projectApi.getProjects).toHaveBeenCalledTimes(1)

    // Simulate 15 s poll creating a fresh PlanConfirmation object with identical targets
    rerender({ confirmation: makeConfirmation() })
    rerender({ confirmation: makeConfirmation() })

    await waitFor(() => expect(environmentApi.getEnvironments).toHaveBeenCalledTimes(1))
    expect(projectApi.getProjects).toHaveBeenCalledTimes(1)
  })
})
