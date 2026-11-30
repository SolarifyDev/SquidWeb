import { describe, expect, it } from 'vitest'
import type { ExternalFeedDto } from 'pages/apis/externalFeed'
import { buildCreateCommand, buildUpdateCommand, credentialsSummary, feedMatches, feedProperties, feedSections, isKnownFeedType, nameError, normalizeCredentialType, readFeedForm, registrySummary, resolveFeedUri, resolveUsername, retrySummary, withCredentialType, withWorkerCredentials } from './externalFeedModel'

function feed(overrides: Partial<ExternalFeedDto> = {}): ExternalFeedDto {
  return { id: 7, feedType: 'Docker Container Registry', feedUri: 'https://index.docker.io', username: '', name: 'Docker Hub', slug: 'docker-hub', packageAcquisitionLocationOptions: ['Server'], spaceId: 1, ...overrides }
}

describe('readFeedForm', () => {
  it.each([
    ['Docker Container Registry', 'https://index.docker.io'],
    ['NuGet Feed', 'https://api.nuget.org/v3/index.json'],
    ['Helm Feed', ''],
  ])('newFeed_%s_PrefillsDefaultUrl', (feedType, url) => {
    expect(readFeedForm(feedType).url).toBe(url)
  })

  it.each([
    ['GitHub Repository Feed', { username: '', passwordHasValue: true }, 'Token'],
    ['GitHub Repository Feed', { username: '', passwordHasValue: false }, 'Anonymous Access'],
    ['Docker Container Registry', { username: '_json_key', passwordHasValue: true }, 'Google Cloud Json Key'],
    ['Docker Container Registry', { username: 'admin', passwordHasValue: true }, 'Username and Password'],
    ['Helm Feed', { username: '', passwordHasValue: false }, 'Username and Password'],
  ] as const)('existing_%s_InfersCredentialType', (feedType, credentials, expected) => {
    expect(readFeedForm(feedType, feed({ feedType, ...credentials })).credentialType).toBe(expected)
  })

  it('existing_ReadsPropertiesCaseInsensitively', () => {
    const form = readFeedForm('NuGet Feed', feed({ feedType: 'NuGet Feed', properties: { downloadattempts: '3', DownloadRetryBackoffSeconds: '2', EnhancedMode: 'true' } }))

    expect([form.downloadAttempts, form.downloadRetryBackoff, form.nugetExtended]).toEqual([3, 2, true])
  })

  it('ecr_InfersRegionFromUri', () => {
    expect(readFeedForm('AWS Elastic Container Registry', feed({ feedUri: 'https://1.dkr.ecr.eu-west-2.amazonaws.com' })).awsRegion).toBe('eu-west-2')
  })

  it.each([
    [{ username: '', passwordHasValue: false }, true],
    [{ username: 'AKIA', passwordHasValue: true }, false],
  ])('s3_UsesWorkerCredentialsOnlyWhenNoneStored', (credentials, expected) => {
    expect(readFeedForm('AWS S3 Bucket Feed', feed({ feedType: 'AWS S3 Bucket Feed', ...credentials })).useWorkerCredentials).toBe(expected)
  })
})

describe('feedSections', () => {
  it.each([
    ['Docker Container Registry', { url: true, registry: true, retry: false, awsCredentials: false, awsRegion: false, credentials: true, nuget: false }],
    ['AWS Elastic Container Registry', { url: false, registry: true, retry: false, awsCredentials: true, awsRegion: true, credentials: false, nuget: false }],
    ['AWS S3 Bucket Feed', { url: false, registry: false, retry: false, awsCredentials: true, awsRegion: false, credentials: false, nuget: false }],
    ['NuGet Feed', { url: true, registry: false, retry: true, awsCredentials: false, awsRegion: false, credentials: true, nuget: true }],
    ['Maven Feed', { url: true, registry: false, retry: true, awsCredentials: false, awsRegion: false, credentials: true, nuget: false }],
    ['Helm Feed', { url: true, registry: false, retry: false, awsCredentials: false, awsRegion: false, credentials: true, nuget: false }],
  ])('%s', (feedType, expected) => {
    expect(feedSections(feedType)).toEqual(expected)
  })
})

describe('credentials', () => {
  it.each([
    ['Helm Feed', 'Anonymous Access', 'Username and Password'],
    ['Docker Container Registry', 'Token', 'Anonymous Access'],
    ['GitHub Repository Feed', 'Google Cloud Json Key', 'Anonymous Access'],
    ['GitHub Repository Feed', 'Token', 'Token'],
  ] as const)('normalize_%s_%s', (feedType, type, expected) => {
    expect(normalizeCredentialType(feedType, type)).toBe(expected)
  })

  it('switchToAnonymous_ClearsTypedCredentials', () => {
    const form = { ...readFeedForm('Docker Container Registry'), username: 'u', password: 'p' }

    expect(withCredentialType(form, 'Anonymous Access')).toMatchObject({ username: '', password: '' })
  })

  it('switchToWorkerCredentials_ClearsAccessKey', () => {
    const form = { ...readFeedForm('AWS S3 Bucket Feed'), useWorkerCredentials: false, username: 'AKIA', password: 'secret' }

    expect(withWorkerCredentials(form, true)).toMatchObject({ useWorkerCredentials: true, username: '', password: '' })
  })

  it.each([
    ['Anonymous Access', '', '', false, 'Anonymous (default)'],
    ['Token', '', '', true, 'Token set'],
    ['Token', '', '', false, 'Token not set'],
    ['Username and Password', 'admin', '', true, 'admin · password set'],
    ['Username and Password', '', '', false, 'None — anonymous access (default)'],
  ] as const)('summary_%s', (credentialType, username, password, stored, expected) => {
    const form = { ...readFeedForm('GitHub Repository Feed'), credentialType, username, password }

    expect(credentialsSummary(form, stored)).toBe(expected)
  })

  it.each([
    ['Anonymous Access', ''],
    ['Token', ''],
    ['Google Cloud Json Key', '_json_key'],
    ['Username and Password', 'admin'],
  ] as const)('username_%s', (credentialType, expected) => {
    const form = { ...readFeedForm('Docker Container Registry'), credentialType, username: ' admin ' }

    expect(resolveUsername(form)).toBe(expected)
  })
})

describe('summaries', () => {
  it.each([
    [5, 10, '5 attempts, 10s apart (default)'],
    [1, 0, '1 attempt, 0s apart'],
  ])('retry_%i_%i', (attempts, backoff, expected) => {
    expect(retrySummary({ ...readFeedForm('Maven Feed'), downloadAttempts: attempts, downloadRetryBackoff: backoff })).toBe(expected)
  })

  it.each([
    ['', '', 'Auto-detect API version (default)'],
    ['v2', '', 'API v2'],
    ['', 'localhost:5000', 'Auto-detect API version · path localhost:5000'],
  ])('registry_%s_%s', (apiVersion, registryPath, expected) => {
    expect(registrySummary({ ...readFeedForm('Docker Container Registry'), apiVersion, registryPath })).toBe(expected)
  })

  it.each([['', true], ['  ', true], ['Hub', false]])('nameError_%s', (name, hasError) => {
    expect(!!nameError({ ...readFeedForm('Helm Feed'), name })).toBe(hasError)
  })
})

describe('commands', () => {
  it.each([
    ['eu-west-1', 'https://{accountId}.dkr.ecr.eu-west-1.amazonaws.com'],
    ['', 'https://{accountId}.dkr.ecr.{region}.amazonaws.com'],
  ])('ecrUri_%s', (awsRegion, expected) => {
    expect(resolveFeedUri({ ...readFeedForm('AWS Elastic Container Registry'), awsRegion })).toBe(expected)
  })

  it.each([
    ['Docker Container Registry', { ApiVersion: '', RegistryPath: '' }],
    ['NuGet Feed', { EnhancedMode: 'false', DownloadAttempts: '5', DownloadRetryBackoffSeconds: '10' }],
    ['Maven Feed', { DownloadAttempts: '5', DownloadRetryBackoffSeconds: '10' }],
    ['Helm Feed', null],
  ])('properties_%s', (feedType, expected) => {
    expect(feedProperties(readFeedForm(feedType))).toEqual(expected)
  })

  it('create_BuildsSlugAndKeepsPassword', () => {
    const form = { ...readFeedForm('Helm Feed'), name: ' ACME Charts ', url: 'https://charts.acme.io', username: 'bot', password: 'pw' }

    expect(buildCreateCommand(form, 3)).toEqual({ feedType: 'Helm Feed', feedUri: 'https://charts.acme.io', username: 'bot', password: 'pw', name: 'ACME Charts', slug: 'acme-charts', packageAcquisitionLocationOptions: [], properties: null, spaceId: 3 })
  })

  it.each([
    ['', 'Username and Password', undefined],
    ['new', 'Username and Password', 'new'],
    ['new', 'Anonymous Access', ''],
  ] as const)('update_Password_%s_%s', (password, credentialType, expected) => {
    const existing = feed({ username: 'admin', passwordHasValue: true })
    const form = { ...readFeedForm(existing.feedType, existing), password, credentialType }

    expect(buildUpdateCommand(form, existing, 1).passwordNewValue).toBe(expected)
  })

  it('update_KeepsAcquisitionOptions', () => {
    const existing = feed()

    expect(buildUpdateCommand(readFeedForm(existing.feedType, existing), existing, 1).packageAcquisitionLocationOptions).toEqual(['Server'])
  })
})

describe('list', () => {
  it.each([['docker', true], ['index.docker', true], ['container registry', true], ['maven', false]])('matches_%s', (query, expected) => {
    expect(feedMatches(feed(), query)).toBe(expected)
  })

  it.each([['Helm Feed', true], ['BuiltIn', false], [null, false]])('isKnownFeedType_%s', (type, expected) => {
    expect(isKnownFeedType(type)).toBe(expected)
  })
})
