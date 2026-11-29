import type { PackageReferenceItem } from 'pages/apis/deploymentProcess'
import type { ReleaseLifecycleProgressionDto, ReleaseLifecycleProgressionEnvironmentDto, ReleaseLifecycleProgressionPhaseDto, ReleaseLifecycleProgressionValue } from 'pages/apis/release'
import type { VariableDto } from 'pages/apis/variableSet'
import {
  buildEnvironmentIdsQuery,
  buildPackageNoteRequests,
  buildPhaseRows,
  buildReleasePackages,
  buildSelectedPackageVersions,
  deployAllLabel,
  filterSnapshotRows,
  formatActionScopeLabel,
  formatDuration,
  formatDurationSeconds,
  formatRelativeTime,
  formatTaskSummaryDate,
  formatUtcOffset,
  formatWhen,
  indexPackageNotes,
  nextDeployEnvIds,
  positiveIds,
  releaseCreatedAt,
  resolveScopeLabel,
  sortSnapshotRows,
  toSnapshotRow,
  variableSetSource,
  type SnapshotSourceLinks,
} from './releaseDetailModel'

function env(environmentId: number, canDeploy: boolean, deployment?: { id: number; state: string; created: string; completed?: string }): ReleaseLifecycleProgressionEnvironmentDto {
  const dto = deployment ? { deploymentId: deployment.id, state: deployment.state, createdDate: deployment.created, completedTime: deployment.completed ?? null } : null

  return { environmentId, environmentName: `Env${environmentId}`, isAutomatic: false, canDeploy, deployment: dto }
}

function phase(phaseId: number, sortOrder: number, progress: ReleaseLifecycleProgressionValue, environments: ReleaseLifecycleProgressionEnvironmentDto[]): ReleaseLifecycleProgressionPhaseDto {
  return { phaseId, phaseName: `Phase ${phaseId}`, sortOrder, isComplete: progress === 'Complete', isOptional: false, progress, environments }
}

function progression(phases: ReleaseLifecycleProgressionPhaseDto[]): ReleaseLifecycleProgressionDto {
  return { releaseId: 1, releaseVersion: '1.0.0', lifecycleId: 1, lifecycleName: 'Default', phases }
}

describe('buildPhaseRows', () => {
  it('orders phases by sort order and maps progress to a phase status', () => {
    const rows = buildPhaseRows(progression([phase(2, 2, 'Pending', []), phase(1, 1, 'Complete', []), phase(3, 1.5, 'Current', [])]))

    expect(rows.map((row) => [row.id, row.status])).toEqual([[1, 'done'], [3, 'current'], [2, 'pending']])
  })

  it('picks the most recently finished deployment across the phase environments', () => {
    const rows = buildPhaseRows(progression([phase(1, 1, 'Complete', [
      env(10, false, { id: 100, state: 'Success', created: '2026-11-01T00:00:00Z', completed: '2026-11-01T00:01:00Z' }),
      env(11, false, { id: 101, state: 'Executing', created: '2026-11-02T00:00:00Z' }),
    ])]))

    expect(rows[0].latestDeployment).toMatchObject({ deploymentId: 101, environmentId: 11, environmentName: 'Env11' })
  })

  it.each([
    ['no deployable environment', [env(10, false)], null],
    ['deployable and never deployed', [env(10, true)], 'deploy'],
    ['deployable and already deployed', [env(10, true, { id: 1, state: 'Success', created: '2026-11-01T00:00:00Z' })], 'redeploy'],
    ['several deployable environments', [env(10, true, { id: 1, state: 'Success', created: '2026-11-01T00:00:00Z' }), env(11, true)], 'deploy'],
  ])('offers the right row action when %s', (_, environments, expected) => {
    expect(buildPhaseRows(progression([phase(1, 1, 'Current', environments)]))[0].action).toBe(expected)
  })

  it('returns no rows without a progression', () => {
    expect(buildPhaseRows(null)).toEqual([])
  })
})

describe('nextDeployEnvIds', () => {
  it('lists deployable environments once, in phase order', () => {
    const result = nextDeployEnvIds(progression([phase(2, 2, 'Pending', [env(30, true), env(10, true)]), phase(1, 1, 'Current', [env(10, true), env(20, false)])]))

    expect(result).toEqual([10, 30])
  })
})

describe('deployAllLabel', () => {
  it.each([
    [2, 'Deploy to both environments…'],
    [3, 'Deploy to all environments…'],
  ])('labels %i environments', (count, expected) => {
    expect(deployAllLabel(count)).toBe(expected)
  })
})

describe('buildEnvironmentIdsQuery', () => {
  it('encodes each environment as an Environments-N token', () => {
    expect(buildEnvironmentIdsQuery([1, 2])).toBe('environmentIds=Environments-1&environmentIds=Environments-2')
  })
})

describe('formatDurationSeconds', () => {
  it.each([
    [0, '0 seconds'],
    [1, '1 second'],
    [52, '52 seconds'],
    [65, '1m 05s'],
    [3599, '59m 59s'],
    [3720, '1h 02m'],
  ])('formats %i seconds as %s', (seconds, expected) => {
    expect(formatDurationSeconds(seconds)).toBe(expected)
  })
})

describe('formatDuration', () => {
  it.each([
    ['2026-11-27T07:48:00Z', '2026-11-27T07:48:52Z', '52 seconds'],
    ['2026-11-27T07:48:00Z', '2026-11-27T07:49:05Z', '1m 05s'],
    ['2026-11-27T07:48:00Z', null, ''],
    [null, '2026-11-27T07:48:00Z', ''],
    ['2026-11-27T07:49:00Z', '2026-11-27T07:48:00Z', ''],
    ['not a date', '2026-11-27T07:48:00Z', ''],
  ])('from %s to %s is "%s"', (start, end, expected) => {
    expect(formatDuration(start, end)).toBe(expected)
  })
})

describe('formatUtcOffset', () => {
  it.each([
    [480, '+08:00'],
    [0, '+00:00'],
    [-300, '-05:00'],
    [330, '+05:30'],
  ])('formats %i minutes as %s', (minutes, expected) => {
    expect(formatUtcOffset(minutes)).toBe(expected)
  })
})

describe('formatWhen', () => {
  it('reads as a full local date, time and UTC offset', () => {
    expect(formatWhen('2026-11-27T07:49:00Z')).toMatch(/^[A-Z][a-z]+day, November 2[67], 2026 \d{1,2}:\d{2} (AM|PM) [+-]\d{2}:\d{2}$/)
  })

  it('is empty without a date', () => {
    expect(formatWhen(null)).toBe('')
  })
})

describe('formatTaskSummaryDate', () => {
  it.each([
    [1, '1st'],
    [2, '2nd'],
    [3, '3rd'],
    [4, '4th'],
    [11, '11th'],
    [12, '12th'],
    [13, '13th'],
    [21, '21st'],
    [22, '22nd'],
    [23, '23rd'],
  ])('uses the %i ordinal suffix', (day, ordinal) => {
    expect(formatTaskSummaryDate(new Date(2026, 9, day, 12).toISOString())).toBe(`October ${ordinal} 2026`)
  })
})

describe('formatRelativeTime', () => {
  const now = Date.parse('2026-11-29T12:00:00Z')

  it.each([
    ['2026-11-29T11:59:30Z', 'just now'],
    ['2026-11-29T11:55:00Z', '5 minutes ago'],
    ['2026-11-29T09:00:00Z', '3 hours ago'],
    ['2026-11-28T12:00:00Z', 'yesterday'],
    ['2026-11-25T12:00:00Z', '4 days ago'],
    ['2026-09-29T12:00:00Z', '2 months ago'],
    ['2024-11-29T12:00:00Z', '2 years ago'],
    [null, ''],
  ])('describes %s as "%s"', (iso, expected) => {
    expect(formatRelativeTime(iso, now)).toBe(expected)
  })
})

function reference(actionName: string, packageReferenceName: string, packageId: string, feedId = 1): PackageReferenceItem {
  return { actionName, packageReferenceName, packageId, feedId, feedName: 'Builtin', published: null }
}

describe('buildReleasePackages', () => {
  it('sorts by step, reference and package, and resolves each version from the release selection', () => {
    const versions = buildSelectedPackageVersions([
      { actionName: 'Deploy web', packageReferenceName: '', version: '2.4.0', feedId: 1, packageId: 'web' },
      { actionName: 'Other', packageReferenceName: 'x', version: '9.9.9', feedId: 1, packageId: 'api' },
    ])

    const rows = buildReleasePackages([reference('Deploy web', '', 'web'), reference('Deploy api', 'main', 'api')], versions)

    expect(rows.map((row) => [row.displayName, row.version, row.noteLookupKey])).toEqual([
      ['Deploy api:main(api)', '9.9.9', '1::api::9.9.9'],
      ['Deploy web:web', '2.4.0', '1::web::2.4.0'],
    ])
  })

  it('leaves the version empty and asks for no notes when the release selected nothing', () => {
    const [row] = buildReleasePackages([reference('Deploy', '', 'web')], buildSelectedPackageVersions([]))

    expect([row.version, row.noteLookupKey]).toEqual(['', ''])
  })
})

describe('buildPackageNoteRequests', () => {
  it('asks for each package version once, selected packages first', () => {
    const versions = buildSelectedPackageVersions([{ actionName: 'Deploy', packageReferenceName: '', version: '1.0.0', feedId: 1, packageId: 'web' }])
    const packages = buildReleasePackages([reference('Deploy', '', 'web'), reference('Deploy', 'b', 'web', 2)], buildSelectedPackageVersions([{ actionName: 'Deploy', packageReferenceName: 'b', version: '3.0.0' }]))

    expect(buildPackageNoteRequests([...versions.directRequests, ...versions.directRequests], packages)).toEqual([
      { feedId: 1, packageId: 'web', version: '1.0.0' },
      { feedId: 2, packageId: 'web', version: '3.0.0' },
    ])
  })
})

describe('indexPackageNotes', () => {
  it('keys usable notes by feed, trimmed package and version, and drops incomplete ones', () => {
    const notes = indexPackageNotes([
      { feedId: 1, packageId: ' web ', version: ' 1.0.0 ', succeeded: true, notes: 'n', failureReason: null, published: null },
      { feedId: 0, packageId: 'web', version: '1.0.0', succeeded: true, notes: 'n', failureReason: null, published: null },
    ])

    expect(Array.from(notes.keys())).toEqual(['1::web::1.0.0'])
  })
})

const links: SnapshotSourceLinks = { projectVariableSetId: 5, projectName: 'Checkout', projectVariablesHref: '/p/variables', libraryHref: (id) => `/lib/${id}` }

function variable(name: string, value = ''): VariableDto {
  return { id: 1, variableSetId: 5, name, value, description: '', type: 0 as VariableDto['type'], isSensitive: false, sortOrder: 0, lastModifiedOn: null, lastModifiedBy: '', scopes: [] }
}

describe('variableSetSource', () => {
  it.each([
    [5, 'ignored', { label: 'Checkout', href: '/p/variables', kind: 'project' }],
    [7, ' Shared ', { label: 'Shared', href: '/lib/7', kind: 'library' }],
    [7, null, { label: 'Variable Set #7', href: '/lib/7', kind: 'library' }],
  ])('labels set %i', (setId, name, expected) => {
    expect(variableSetSource(setId, name, links)).toEqual(expected)
  })
})

describe('snapshot rows', () => {
  const project = variableSetSource(5, null, links)
  const shared = variableSetSource(7, 'Shared', links)
  const rows = [toSnapshotRow(7, variable('b', 'blue'), 0, shared, []), toSnapshotRow(5, variable('A', 'x'), 1, project, []), toSnapshotRow(5, variable('b', 'y'), 2, project, [])]

  it('sorts by name, then by source', () => {
    expect(sortSnapshotRows(rows).map((row) => `${row.name}/${row.source.label}`)).toEqual(['A/Checkout', 'b/Checkout', 'b/Shared'])
  })

  it.each([
    ['', 3],
    ['BLUE', 1],
    ['shared', 1],
    ['nothing', 0],
  ])('filtering by "%s" keeps %i rows', (text, count) => {
    expect(filterSnapshotRows(rows, text)).toHaveLength(count)
  })
})

describe('positiveIds', () => {
  it('keeps distinct positive ids', () => {
    expect(positiveIds([5, 0, null, 7, 5, undefined, -1])).toEqual([5, 7])
  })
})

describe('formatActionScopeLabel', () => {
  it.each([
    [1, 'Deploy', 'Deploy', 9, '1. Deploy'],
    [2, 'Deploy', 'Run script', 9, '2. Deploy / Run script'],
    [0, '', 'Run script', 9, 'Run script'],
    [0, '', '', 9, 'Action #9'],
  ])('step %i "%s" action "%s"', (order, step, action, id, expected) => {
    expect(formatActionScopeLabel(order, step, action, id)).toBe(expected)
  })
})

describe('resolveScopeLabel', () => {
  const labels = new Map([['3', 'Production']])

  it.each([
    ['3', 'Production'],
    ['Environments-3', 'Production'],
    ['Environments-4', 'Environments-4'],
    ['  ', ''],
  ])('resolves "%s"', (raw, expected) => {
    expect(resolveScopeLabel(raw, labels)).toBe(expected)
  })
})

describe('releaseCreatedAt', () => {
  it.each([
    [{ assembled: 'a', createdDate: 'c' }, 'a'],
    [{ assembled: '', createdDate: 'c' }, 'c'],
    [{ assembled: '' }, undefined],
  ])('reads %o', (release, expected) => {
    expect(releaseCreatedAt(release)).toBe(expected)
  })
})
