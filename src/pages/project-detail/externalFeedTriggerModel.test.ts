import { expect, it } from 'vitest'
import type { PackageReferenceItem } from 'pages/apis/deploymentProcess'
import type { ExternalFeedDto } from 'pages/apis/externalFeed'
import {
  buildExternalFeedCandidates,
  buildExternalFeedConfiguration,
  buildExternalFeedSourceRows,
  disabledExternalFeedSources,
  externalFeedKind,
  filterExternalFeedSourceRows,
  readExternalFeedConfiguration,
  sameExternalFeedSources,
  validateExternalFeedSources,
} from './externalFeedTriggerModel'

function feed(overrides: Partial<ExternalFeedDto>): ExternalFeedDto {
  return {
    id: 1,
    feedType: 'Docker Container Registry',
    feedUri: 'https://index.docker.io',
    username: '',
    name: 'Docker Hub',
    slug: 'docker-hub',
    packageAcquisitionLocationOptions: [],
    spaceId: 1,
    ...overrides,
  }
}

function reference(overrides: Partial<PackageReferenceItem>): PackageReferenceItem {
  return {
    actionName: 'Deploy API',
    packageReferenceName: 'api',
    packageId: 'api',
    feedId: 1,
    feedName: 'Docker Hub',
    ...overrides,
  }
}

it('classifies container registries and Helm feeds ignoring case without treating other feeds as candidates', () => {
  expect(externalFeedKind('Docker Container Registry')).toBe('container')
  expect(externalFeedKind('AWS Elastic Container Registry')).toBe('container')
  expect(externalFeedKind('oci registry feed')).toBe('container')
  expect(externalFeedKind('Helm Feed')).toBe('helm')
  expect(externalFeedKind('HELM FEED')).toBe('helm')
  expect(externalFeedKind('NuGet Feed')).toBeNull()
  expect(externalFeedKind(null)).toBeNull()
})

it('reads the multi-source configuration and the legacy single-source shape', () => {
  expect(readExternalFeedConfiguration({
    schemaVersion: 1,
    channelId: 7,
    sources: [
      { actionName: 'Deploy API', packageReferenceName: 'api' },
      { actionName: 'Deploy Chart', packageReferenceName: '' },
    ],
  })).toEqual({
    channelId: 7,
    legacy: false,
    useDefaultReleaseVersioning: false,
    sources: [
      { actionName: 'Deploy API', packageReferenceName: 'api' },
      { actionName: 'Deploy Chart', packageReferenceName: '' },
    ],
  })

  expect(readExternalFeedConfiguration({
    schemaVersion: 1,
    channelId: 7,
    actionName: 'Deploy API',
    packageReferenceName: 'api',
    useDefaultReleaseVersioning: true,
  })).toEqual({
    channelId: 7,
    legacy: true,
    useDefaultReleaseVersioning: true,
    sources: [{ actionName: 'Deploy API', packageReferenceName: 'api' }],
  })

  expect(readExternalFeedConfiguration(null)).toEqual({
    channelId: null,
    sources: [],
    useDefaultReleaseVersioning: false,
    legacy: false,
  })
})

it('validates required sources, name lengths and case-insensitive duplicates', () => {
  expect(validateExternalFeedSources([])).toBe('Select at least one package reference to monitor.')
  expect(validateExternalFeedSources([{ actionName: ' ', packageReferenceName: 'api' }]))
    .toBe('Each package reference needs an action name.')
  expect(validateExternalFeedSources([{ actionName: 'x'.repeat(201), packageReferenceName: 'api' }]))
    .toBe('Action names must be 200 characters or fewer.')
  expect(validateExternalFeedSources([
    { actionName: 'Deploy API', packageReferenceName: 'api' },
    { actionName: 'deploy api', packageReferenceName: 'API' },
  ])).toBe('Each action and package reference pair can be selected only once.')
  expect(validateExternalFeedSources([
    { actionName: 'Deploy API', packageReferenceName: 'api' },
    { actionName: 'Deploy API', packageReferenceName: '' },
  ])).toBeNull()
})

it('only keeps container and Helm bindings and groups duplicate names case-insensitively', () => {
  const candidates = buildExternalFeedCandidates(
    [
      reference({}),
      reference({ actionName: 'deploy api', packageReferenceName: 'API' }),
      reference({ actionName: 'Deploy Chart', packageReferenceName: 'platform-chart', packageId: 'platform-chart', feedId: 2, feedName: 'Charts' }),
      reference({ actionName: 'Deploy NuGet', packageReferenceName: 'pkg', feedId: 3, feedName: 'NuGet' }),
    ],
    [feed({ id: 1 }), feed({ id: 2, feedType: 'Helm Feed', name: 'Charts' }), feed({ id: 3, feedType: 'NuGet Feed', name: 'NuGet' })],
  )

  expect(candidates).toEqual([
    expect.objectContaining({ actionName: 'Deploy API', packageReferenceName: 'api', kind: 'container' }),
    expect.objectContaining({ actionName: 'Deploy Chart', packageReferenceName: 'platform-chart', kind: 'helm' }),
  ])
})

it('rejects ambiguous channel bindings and Helm OCI while allowing HTTP Helm charts', () => {
  const rows = buildExternalFeedSourceRows(buildExternalFeedCandidates([
    reference({}),
    reference({ actionName: 'deploy api', packageId: 'other' }),
    reference({ actionName: 'OCI', feedId: 2 }),
    reference({ actionName: 'HTTP', feedId: 3 }),
  ], [
    feed({}),
    feed({ id: 2, feedType: 'Helm Feed', feedUri: '  OCI://registry.example.com/charts' }),
    feed({ id: 3, feedType: 'Helm Feed', feedUri: 'https://charts.example.com' }),
  ]))

  expect(rows).toMatchObject([
    { selectable: false, note: expect.stringContaining('Multiple package references') },
    { selectable: false, note: expect.stringContaining('Helm OCI') },
    { selectable: true },
  ])
})

it('builds the wire configuration with the package references sorted as selected and without trimming', () => {
  const configuration = buildExternalFeedConfiguration(7, [
    { actionName: ' Deploy API ', packageReferenceName: 'api' },
    { actionName: 'Deploy Chart', packageReferenceName: '' },
  ])

  expect(configuration).toEqual({
    schemaVersion: 1,
    channelId: 7,
    sources: [
      { actionName: ' Deploy API ', packageReferenceName: 'api' },
      { actionName: 'Deploy Chart', packageReferenceName: '' },
    ],
  })
  expect('useDefaultReleaseVersioning' in configuration).toBe(false)

  expect(buildExternalFeedConfiguration(7, [{ actionName: 'Deploy API', packageReferenceName: 'api' }], true)).toEqual({
    schemaVersion: 1,
    channelId: 7,
    sources: [{ actionName: 'Deploy API', packageReferenceName: 'api' }],
    useDefaultReleaseVersioning: true,
  })
})

it('compares source lists case-insensitively and ignores order', () => {
  expect(sameExternalFeedSources(
    [{ actionName: 'Deploy API', packageReferenceName: 'api' }],
    [{ actionName: 'deploy api', packageReferenceName: 'API' }],
  )).toBe(true)
  expect(sameExternalFeedSources(
    [
      { actionName: 'Deploy API', packageReferenceName: 'api' },
      { actionName: 'Deploy Chart', packageReferenceName: 'chart' },
    ],
    [
      { actionName: 'Deploy Chart', packageReferenceName: 'chart' },
      { actionName: 'Deploy API', packageReferenceName: 'api' },
    ],
  )).toBe(true)
  expect(sameExternalFeedSources(
    [{ actionName: 'Deploy API', packageReferenceName: 'api' }],
    [{ actionName: 'Deploy API', packageReferenceName: 'api-v2' }],
  )).toBe(false)
})

it('builds Octopus-style source rows, disabling packages with unresolved ids and keeping unmatched sources', () => {
  const candidates = buildExternalFeedCandidates(
    [
      reference({}),
      reference({ actionName: 'Deploy Dynamic', packageReferenceName: 'dynamic', packageId: '#{Package.Id}' }),
    ],
    [feed({ id: 1 })],
  )
  const rows = buildExternalFeedSourceRows(candidates, [
    { actionName: 'Retired', packageReferenceName: 'gone' },
  ])

  expect(rows[0]).toEqual(expect.objectContaining({
    packageLabel: 'api',
    actionName: 'Deploy API',
    selectable: true,
    kind: 'container',
  }))
  expect(rows[1]).toEqual(expect.objectContaining({
    packageLabel: 'dynamic',
    selectable: false,
    note: 'The package ID is not a concrete value.',
  }))
  expect(rows[2]).toEqual(expect.objectContaining({
    packageLabel: 'gone',
    selectable: true,
    note: 'No longer in the deployment process',
  }))
})

it('marks sources from disabled steps as unselectable', () => {
  const candidates = buildExternalFeedCandidates(
    [reference({ actionName: 'Deploy Legacy', packageReferenceName: 'legacy', stepIsDisabled: true })],
    [feed({ id: 1 })],
  )

  expect(buildExternalFeedSourceRows(candidates)[0]).toEqual(expect.objectContaining({
    actionName: 'Deploy Legacy',
    selectable: false,
    note: 'This step is disabled.',
  }))
  expect(disabledExternalFeedSources([{ actionName: 'Deploy Legacy', packageReferenceName: 'legacy' }], candidates))
    .toHaveLength(1)
  expect(disabledExternalFeedSources([{ actionName: 'Deploy API', packageReferenceName: 'api' }], candidates))
    .toHaveLength(0)
})

it('filters source rows by step, package name or feed name', () => {
  const rows = buildExternalFeedSourceRows(
    buildExternalFeedCandidates(
      [reference({}), reference({ actionName: 'Deploy Chart', packageReferenceName: 'platform-chart', feedId: 2, feedName: 'Charts' })],
      [feed({ id: 1 }), feed({ id: 2, feedType: 'Helm Feed', name: 'Charts' })],
    ),
  )

  expect(filterExternalFeedSourceRows(rows, 'chart').map((row) => row.actionName)).toEqual(['Deploy Chart'])
  expect(filterExternalFeedSourceRows(rows, 'docker')).toHaveLength(1)
  expect(filterExternalFeedSourceRows(rows, '   ')).toHaveLength(2)
})
