import { describe, expect, it } from 'vitest'
import type { PlanOperationSummary } from 'pages/apis/planApproval'
import { formatOperationDisplay, isGenericDeploySummary, type ResolvedTargetLookups } from './approvalTargets'

const LOOKUPS: ResolvedTargetLookups = {
  projects: new Map([[1, 'Web Shop'], [2, 'Billing API']]),
  environments: new Map([[1, 'Development'], [2, 'Staging'], [3, 'Production']]),
  releases: new Map([[2, { version: '1.1.0', projectId: 1 }]]),
}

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
})
