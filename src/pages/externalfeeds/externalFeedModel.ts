// Pure logic behind the External Feeds pages: feed-type catalog, the edit form, its summaries and the API commands.
import type { CreateExternalFeedCommand, ExternalFeedDto, UpdateExternalFeedCommand } from 'pages/apis/externalFeed'
import { matchesQuery } from 'components/listPage/listModel'

export type FeedCredentialType = 'Anonymous Access' | 'Username and Password' | 'Token' | 'Google Cloud Json Key'
export type FeedCategory = 'containerRegistry' | 'ecr' | 'nuget' | 'downloadRetry' | 'none'

export const DEFAULT_DOWNLOAD_ATTEMPTS = 5
export const DEFAULT_RETRY_BACKOFF_SECONDS = 10

// ── Feed type catalog ────────────────────────────────────────────────────────

export interface FeedTypeMeta {
  label: string
  abbrev: string
  color: string
}

const DOCKER: FeedTypeMeta = { label: 'Docker Container Registry', abbrev: 'Dk', color: '#2563eb' }
const ECR: FeedTypeMeta = { label: 'AWS Elastic Container Registry', abbrev: 'ECR', color: '#d97706' }
const OCI: FeedTypeMeta = { label: 'OCI Registry Feed', abbrev: 'OCI', color: '#0891b2' }
const GITHUB: FeedTypeMeta = { label: 'GitHub Repository Feed', abbrev: 'GH', color: '#1f2937' }
const HELM: FeedTypeMeta = { label: 'Helm Feed', abbrev: 'Hm', color: '#0891b2' }
const NUGET: FeedTypeMeta = { label: 'NuGet Feed', abbrev: 'Nu', color: '#6366f1' }
const MAVEN: FeedTypeMeta = { label: 'Maven Feed', abbrev: 'Mv', color: '#ea580c' }

const FEED_TYPE_META: Record<string, FeedTypeMeta> = {
  Docker: DOCKER,
  'Docker Container Registry': DOCKER,
  'AWS Elastic Container Registry': ECR,
  'AWS ECR Feed': ECR,
  'Azure Container Registry': { label: 'Azure Container Registry', abbrev: 'ACR', color: '#0284c7' },
  'Google Container Registry': { label: 'Google Container Registry', abbrev: 'GCR', color: '#0ea5e9' },
  'OCI Registry': OCI,
  'OCI Registry Feed': OCI,
  GitHub: GITHUB,
  'GitHub Repository Feed': GITHUB,
  'GitHub Container Registry': GITHUB,
  Helm: HELM,
  'Helm Feed': HELM,
  NuGet: NUGET,
  'NuGet Feed': NUGET,
  Maven: MAVEN,
  'Maven Feed': MAVEN,
  BuiltIn: { label: 'Squid packages', abbrev: 'Sq', color: '#0f766e' },
  'Artifactory Generic Feed': { label: 'Artifactory Generic Feed', abbrev: 'Ar', color: '#9333ea' },
  'AWS S3 Bucket Feed': { label: 'AWS S3 Bucket Feed', abbrev: 'S3', color: '#ca8a04' },
}

export function feedTypeMeta(feedType: string): FeedTypeMeta {
  return FEED_TYPE_META[feedType] ?? { label: feedType, abbrev: feedType.slice(0, 2).toUpperCase(), color: '#6b7280' }
}

export type FeedTypeGroup = 'Container registries' | 'Package repositories'

export interface FeedTypeChoice {
  value: string
  description: string
  group: FeedTypeGroup
}

// The types "Add Feed" offers, in the order Octopus lists them.
export const FEED_TYPE_CHOICES: FeedTypeChoice[] = [
  { value: 'Docker Container Registry', group: 'Container registries', description: 'Docker Hub or any registry that speaks the Docker v2 API.' },
  { value: 'AWS Elastic Container Registry', group: 'Container registries', description: 'Private images in Amazon ECR, signed in with an AWS access key.' },
  { value: 'Azure Container Registry', group: 'Container registries', description: 'Images in an Azure Container Registry.' },
  { value: 'Google Container Registry', group: 'Container registries', description: 'Images in Google Container or Artifact Registry.' },
  { value: 'OCI Registry', group: 'Container registries', description: 'Helm charts and artifacts stored in an OCI registry.' },
  { value: 'NuGet Feed', group: 'Package repositories', description: 'NuGet packages from nuget.org, a private server or a folder.' },
  { value: 'Maven Feed', group: 'Package repositories', description: 'Java artifacts from Maven Central or a private repository.' },
  { value: 'Helm Feed', group: 'Package repositories', description: 'Helm charts from a chart repository.' },
  { value: 'GitHub Repository Feed', group: 'Package repositories', description: 'Release assets and tags from GitHub repositories.' },
  { value: 'Artifactory Generic Feed', group: 'Package repositories', description: 'Files from an Artifactory generic repository.' },
  { value: 'AWS S3 Bucket Feed', group: 'Package repositories', description: 'Files stored in Amazon S3 buckets.' },
]

export function isKnownFeedType(feedType: string | null | undefined): feedType is string {
  return FEED_TYPE_CHOICES.some((choice) => choice.value === feedType)
}

// ── Type predicates ──────────────────────────────────────────────────────────

function isContainerRegistryFeedType(feedType: string): boolean {
  return ['Docker', 'Container Registry', 'OCI', 'ACR', 'GCR'].some((keyword) => feedType.includes(keyword))
}

export function isDockerFeedType(feedType: string): boolean {
  return feedType === 'Docker Container Registry' || feedType === 'Docker'
}

export function isNuGetFeedType(feedType: string): boolean {
  return feedType === 'NuGet Feed' || feedType === 'NuGet'
}

export function isGitHubFeedType(feedType: string): boolean {
  return feedType === 'GitHub Repository Feed' || feedType === 'GitHub' || feedType === 'GitHub Container Registry'
}

export function isAwsEcrFeedType(feedType: string): boolean {
  return feedType === 'AWS Elastic Container Registry' || feedType === 'AWS ECR Feed'
}

export function isAwsS3FeedType(feedType: string): boolean {
  return feedType === 'AWS S3 Bucket Feed'
}

export function feedCategory(feedType: string): FeedCategory {
  if (isAwsEcrFeedType(feedType) || feedType === 'ECR') return 'ecr'
  if (isContainerRegistryFeedType(feedType)) return 'containerRegistry'
  if (isNuGetFeedType(feedType)) return 'nuget'
  if (feedType.includes('Maven') || feedType.includes('GitHub')) return 'downloadRetry'
  return 'none'
}

export function defaultFeedUrl(feedType: string): string {
  if (feedType === 'Docker Container Registry') return 'https://index.docker.io'
  if (feedType === 'AWS Elastic Container Registry') return 'https://{accountId}.dkr.ecr.{region}.amazonaws.com'
  if (feedType === 'Azure Container Registry') return 'https://{name}.azurecr.io'
  if (feedType === 'Google Container Registry') return 'https://gcr.io'
  if (isGitHubFeedType(feedType)) return 'https://api.github.com'
  if (isNuGetFeedType(feedType)) return 'https://api.nuget.org/v3/index.json'
  if (feedType.includes('Maven')) return 'https://repo1.maven.org/maven2'
  return ''
}

export function feedUrlHelp(feedType: string): string {
  if (feedType === 'Azure Container Registry') return 'The registry URL, for example https://myregistry.azurecr.io.'
  if (feedType === 'Google Container Registry') return 'The registry URL, for example https://gcr.io or https://europe-docker.pkg.dev.'
  if (feedType.includes('OCI Registry')) return 'For the public Docker Hub OCI registry, use oci://registry-1.docker.io.'
  if (feedType.includes('Helm')) return 'The URL of your Helm chart repository.'
  if (feedType.includes('Maven')) return 'The same URL as repositories/repository/url in a Maven settings.xml file.'
  if (isNuGetFeedType(feedType)) return 'A feed URL or a folder path.'
  if (isGitHubFeedType(feedType)) return 'For public GitHub, use https://api.github.com.'
  if (isContainerRegistryFeedType(feedType)) return 'For Docker Hub, use https://index.docker.io.'
  return 'Where the feed lives.'
}

// ── Visible sections ─────────────────────────────────────────────────────────

export interface FeedSections {
  url: boolean
  registry: boolean
  retry: boolean
  awsCredentials: boolean
  awsRegion: boolean
  credentials: boolean
  nuget: boolean
}

export function feedSections(feedType: string): FeedSections {
  const category = feedCategory(feedType)
  const aws = isAwsEcrFeedType(feedType) || isAwsS3FeedType(feedType)

  return {
    url: !aws,
    registry: category === 'containerRegistry' || category === 'ecr',
    retry: category === 'downloadRetry' || category === 'nuget',
    awsCredentials: aws,
    awsRegion: isAwsEcrFeedType(feedType),
    credentials: !aws,
    nuget: category === 'nuget',
  }
}

// ── Credentials ──────────────────────────────────────────────────────────────

export function credentialChoices(feedType: string): FeedCredentialType[] {
  if (isGitHubFeedType(feedType)) return ['Anonymous Access', 'Username and Password', 'Token']
  if (isDockerFeedType(feedType)) return ['Anonymous Access', 'Username and Password', 'Google Cloud Json Key']
  return []
}

export function hasCredentialChoice(feedType: string): boolean {
  return credentialChoices(feedType).length > 0
}

export const CREDENTIAL_LABEL: Record<FeedCredentialType, string> = {
  'Anonymous Access': 'Anonymous',
  'Username and Password': 'Username and password',
  Token: 'Token',
  'Google Cloud Json Key': 'Google Cloud JSON key',
}

// Feeds without a choice always use username + password; a choice the type does not offer falls back to anonymous.
export function normalizeCredentialType(feedType: string, type: FeedCredentialType): FeedCredentialType {
  const choices = credentialChoices(feedType)

  if (choices.length === 0) return 'Username and Password'

  return choices.includes(type) ? type : 'Anonymous Access'
}

function inferCredentialType(feedType: string, feed?: ExternalFeedDto): FeedCredentialType {
  if (!feed) return 'Anonymous Access'

  const username = feed.username?.trim() ?? ''

  if (isGitHubFeedType(feedType) && !username) return feed.passwordHasValue ? 'Token' : 'Anonymous Access'
  if (isDockerFeedType(feedType) && username === '_json_key') return 'Google Cloud Json Key'
  if (!username) return feed.passwordHasValue ? 'Username and Password' : 'Anonymous Access'

  return 'Username and Password'
}

// ── Form ─────────────────────────────────────────────────────────────────────

export interface FeedForm {
  feedType: string
  name: string
  url: string
  awsRegion: string
  useWorkerCredentials: boolean
  registryPath: string
  apiVersion: string
  downloadAttempts: number
  downloadRetryBackoff: number
  credentialType: FeedCredentialType
  username: string
  // A new secret to store; blank keeps the stored one.
  password: string
  nugetExtended: boolean
}

export function feedProperty(feed: ExternalFeedDto | undefined, key: string): string {
  if (!feed?.properties) return ''
  if (feed.properties[key] != null) return String(feed.properties[key])

  const match = Object.entries(feed.properties).find(([propertyKey]) => propertyKey.toLowerCase() === key.toLowerCase())
  return match ? String(match[1]) : ''
}

function toNumber(value: string, fallback: number): number {
  if (!value.trim()) return fallback

  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function parseBoolean(value: string, fallback: boolean): boolean {
  const normalized = value.trim().toLowerCase()

  if (normalized === 'true') return true
  if (normalized === 'false') return false
  return fallback
}

export function inferEcrRegion(feed: ExternalFeedDto | undefined): string {
  if (!feed) return ''

  const fromProperties = feedProperty(feed, 'Region').trim()
  if (fromProperties) return fromProperties

  return feed.feedUri?.trim().match(/\.ecr\.([a-z0-9-]+)\.amazonaws\.com/i)?.[1] ?? ''
}

function readsWorkerCredentials(feedType: string, feed?: ExternalFeedDto): boolean {
  return isAwsS3FeedType(feedType) && !feed?.username?.trim() && !(feed?.passwordHasValue ?? false)
}

function readRegistryPath(feed?: ExternalFeedDto): string {
  return feedProperty(feed, 'RegistryPath') || (feed as { registryPath?: string } | undefined)?.registryPath || ''
}

function readNuGetExtended(feed?: ExternalFeedDto): boolean {
  const legacyExtended = ((feed as { apiVersion?: string } | undefined)?.apiVersion ?? '') === 'Extended'
  return parseBoolean(feedProperty(feed, 'EnhancedMode'), legacyExtended)
}

// The form for a feed being edited, or the defaults for a new feed of the given type.
export function readFeedForm(feedType: string, feed?: ExternalFeedDto): FeedForm {
  return {
    feedType,
    name: feed?.name ?? '',
    url: feed?.feedUri?.trim() || defaultFeedUrl(feedType),
    awsRegion: inferEcrRegion(feed),
    useWorkerCredentials: readsWorkerCredentials(feedType, feed),
    registryPath: readRegistryPath(feed),
    apiVersion: feedProperty(feed, 'ApiVersion'),
    downloadAttempts: toNumber(feedProperty(feed, 'DownloadAttempts'), DEFAULT_DOWNLOAD_ATTEMPTS),
    downloadRetryBackoff: toNumber(feedProperty(feed, 'DownloadRetryBackoffSeconds'), DEFAULT_RETRY_BACKOFF_SECONDS),
    credentialType: normalizeCredentialType(feedType, inferCredentialType(feedType, feed)),
    username: feed?.username ?? '',
    password: '',
    nugetExtended: readNuGetExtended(feed),
  }
}

// Switching to anonymous drops any typed credentials; token and JSON key carry no username.
export function withCredentialType(form: FeedForm, credentialType: FeedCredentialType): FeedForm {
  if (credentialType === 'Anonymous Access') return { ...form, credentialType, username: '', password: '' }
  if (credentialType === 'Username and Password') return { ...form, credentialType }

  return { ...form, credentialType, username: '' }
}

export function withWorkerCredentials(form: FeedForm, useWorkerCredentials: boolean): FeedForm {
  return useWorkerCredentials ? { ...form, useWorkerCredentials, username: '', password: '' } : { ...form, useWorkerCredentials }
}

export function showsUsername(form: FeedForm): boolean {
  return !hasCredentialChoice(form.feedType) || form.credentialType === 'Username and Password'
}

export function showsSecret(form: FeedForm): boolean {
  return !hasCredentialChoice(form.feedType) || form.credentialType !== 'Anonymous Access'
}

export function showsAwsKeys(form: FeedForm): boolean {
  return isAwsEcrFeedType(form.feedType) || (isAwsS3FeedType(form.feedType) && !form.useWorkerCredentials)
}

export function secretLabel(form: FeedForm): string {
  if (form.credentialType === 'Token' && isGitHubFeedType(form.feedType)) return 'Token'
  if (form.credentialType === 'Google Cloud Json Key' && isDockerFeedType(form.feedType)) return 'Google Cloud JSON key'
  return 'Password'
}

export function nameError(form: FeedForm): string | undefined {
  return form.name.trim() ? undefined : 'Give the feed a name, for example “ACME Builds”.'
}

// ── Summaries (shown on collapsed sections) ──────────────────────────────────

export function urlSummary(form: FeedForm): string {
  return form.url.trim() || 'Not set'
}

export function registrySummary(form: FeedForm): string {
  const api = form.apiVersion ? `API ${form.apiVersion}` : 'Auto-detect API version'
  const path = form.registryPath.trim()

  if (!form.apiVersion && !path) return `${api} (default)`

  return path ? `${api} · path ${path}` : api
}

export function retrySummary(form: FeedForm): string {
  const attempts = `${form.downloadAttempts} attempt${form.downloadAttempts === 1 ? '' : 's'}, ${form.downloadRetryBackoff}s apart`
  const isDefault = form.downloadAttempts === DEFAULT_DOWNLOAD_ATTEMPTS && form.downloadRetryBackoff === DEFAULT_RETRY_BACKOFF_SECONDS

  return isDefault ? `${attempts} (default)` : attempts
}

export function nugetSummary(form: FeedForm): string {
  return form.nugetExtended ? 'Extended API on' : 'Extended API off (default)'
}

export function regionSummary(form: FeedForm): string {
  return form.awsRegion.trim() || 'Not set'
}

export function awsCredentialsSummary(form: FeedForm): string {
  if (isAwsS3FeedType(form.feedType) && form.useWorkerCredentials) return 'Credentials on the worker (default)'

  return form.username.trim() ? `Access key ${form.username.trim()}` : 'Access key not set'
}

function secretSet(form: FeedForm, hasStoredSecret: boolean): boolean {
  return form.password.length > 0 || hasStoredSecret
}

export function credentialsSummary(form: FeedForm, hasStoredSecret: boolean): string {
  const stored = secretSet(form, hasStoredSecret)

  if (form.credentialType === 'Anonymous Access') return 'Anonymous (default)'
  if (form.credentialType === 'Token') return stored ? 'Token set' : 'Token not set'
  if (form.credentialType === 'Google Cloud Json Key') return stored ? 'Google Cloud JSON key set' : 'Google Cloud JSON key not set'

  const username = form.username.trim()

  if (!username && !stored) return 'None — anonymous access (default)'

  return `${username || 'No username'} · password ${stored ? 'set' : 'not set'}`
}

// ── API commands ─────────────────────────────────────────────────────────────

export function toFeedSlug(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'external-feed'
}

function credentialsCleared(form: FeedForm): boolean {
  const anonymous = hasCredentialChoice(form.feedType) && form.credentialType === 'Anonymous Access'
  return anonymous || (isAwsS3FeedType(form.feedType) && form.useWorkerCredentials)
}

export function resolveUsername(form: FeedForm): string {
  if (credentialsCleared(form)) return ''
  if (!hasCredentialChoice(form.feedType)) return form.username.trim()
  if (form.credentialType === 'Token') return ''
  if (form.credentialType === 'Google Cloud Json Key') return '_json_key'

  return form.username.trim()
}

export function resolveFeedUri(form: FeedForm): string {
  if (!isAwsEcrFeedType(form.feedType)) return form.url.trim()

  const region = form.awsRegion.trim()
  return region ? `https://{accountId}.dkr.ecr.${region}.amazonaws.com` : defaultFeedUrl(form.feedType)
}

export function feedProperties(form: FeedForm): Record<string, string> | null {
  const retry = { DownloadAttempts: String(form.downloadAttempts), DownloadRetryBackoffSeconds: String(form.downloadRetryBackoff) }
  const registry = { ApiVersion: form.apiVersion.trim(), RegistryPath: form.registryPath.trim() }

  switch (feedCategory(form.feedType)) {
    case 'containerRegistry': return registry
    case 'ecr': return { Region: form.awsRegion.trim(), ...registry }
    case 'nuget': return { EnhancedMode: String(form.nugetExtended), ...retry }
    case 'downloadRetry': return retry
    default: return null
  }
}

export function buildCreateCommand(form: FeedForm, spaceId: number): CreateExternalFeedCommand {
  return {
    feedType: form.feedType,
    feedUri: resolveFeedUri(form),
    username: resolveUsername(form),
    password: credentialsCleared(form) ? '' : form.password,
    name: form.name.trim(),
    slug: toFeedSlug(form.name),
    packageAcquisitionLocationOptions: [],
    properties: feedProperties(form),
    spaceId,
  }
}

// A blank secret keeps the stored one; anonymous / worker credentials clear it.
export function passwordNewValue(form: FeedForm): string | undefined {
  if (credentialsCleared(form)) return ''

  return form.password.length > 0 ? form.password : undefined
}

export function buildUpdateCommand(form: FeedForm, feed: ExternalFeedDto, spaceId: number): UpdateExternalFeedCommand {
  return {
    id: feed.id,
    feedType: form.feedType,
    feedUri: resolveFeedUri(form),
    username: resolveUsername(form),
    passwordNewValue: passwordNewValue(form),
    name: form.name.trim(),
    slug: toFeedSlug(form.name),
    packageAcquisitionLocationOptions: feed.packageAcquisitionLocationOptions ?? [],
    properties: feedProperties(form),
    spaceId,
  }
}

// ── List ─────────────────────────────────────────────────────────────────────

export function feedMatches(feed: ExternalFeedDto, query: string): boolean {
  return matchesQuery(query, feed.name, feed.feedUri, feedTypeMeta(feed.feedType).label)
}

export function sortFeeds(feeds: ExternalFeedDto[]): ExternalFeedDto[] {
  return feeds.slice().sort((a, b) => a.name.localeCompare(b.name))
}
