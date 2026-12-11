// Loaders and caches for the External Feed trigger editor and its list/detail summaries.
import { useEffect, useMemo, useState } from 'react'
import { getChannels, type ChannelDto } from 'pages/apis/channel'
import { getPackageReferences, type PackageReferenceItem } from 'pages/apis/deploymentProcess'
import { getExternalFeeds, type ExternalFeedDto } from 'pages/apis/externalFeed'
import { getProjectTrigger, type ProjectTriggerDetail } from 'pages/apis/projectTrigger'
import type { RequestConfig } from 'utils/request'
import { buildExternalFeedCandidates } from './externalFeedTriggerModel'
import { triggerErrorMessage } from './projectTriggerUi'

const OPTION_PAGE_SIZE = 100

export async function loadExternalFeedTriggerChannels(projectId: number, config?: RequestConfig) {
  const channels: ChannelDto[] = []
  const seen = new Set<number>()
  for (let pageIndex = 1; ; pageIndex += 1) {
    const { count, channels: page } = await getChannels({ projectId, pageIndex, pageSize: OPTION_PAGE_SIZE }, config)
    const items = page ?? []
    const fresh = items.filter((channel) => {
      if (seen.has(channel.id)) return false
      seen.add(channel.id)
      return true
    })
    channels.push(...fresh)
    if (!fresh.length || items.length < OPTION_PAGE_SIZE || pageIndex * OPTION_PAGE_SIZE >= count) return channels
  }
}

export async function loadExternalFeedTriggerFeeds(spaceId: number, config?: RequestConfig) {
  const feeds: ExternalFeedDto[] = []
  const seen = new Set<number>()
  for (let pageIndex = 1; ; pageIndex += 1) {
    const { count, externalFeeds } = await getExternalFeeds({ spaceId, pageIndex, pageSize: OPTION_PAGE_SIZE }, config)
    const items = externalFeeds ?? []
    const fresh = items.filter((feed) => {
      if (seen.has(feed.id)) return false
      seen.add(feed.id)
      return true
    })
    feeds.push(...fresh)
    if (!fresh.length || items.length < OPTION_PAGE_SIZE || pageIndex * OPTION_PAGE_SIZE >= count) return feeds
  }
}

export function loadExternalFeedTriggerPackageReferences(
  projectId: number,
  channelId: number,
  config?: RequestConfig,
) {
  return getPackageReferences(projectId, { channelId }, config)
    .then((response) => response.packageReferences ?? [])
}

// Share in-flight requests across summary rows without retaining stale resource data.
const channelRequests = new Map<number, Promise<ChannelDto[]>>()
const feedRequests = new Map<number, Promise<ExternalFeedDto[]>>()
const packageReferenceRequests = new Map<string, Promise<PackageReferenceItem[]>>()
const triggerDetailRequests = new Map<string, Promise<ProjectTriggerDetail>>()

function cached<T>(cache: Map<string | number, Promise<T>>, key: string | number, load: () => Promise<T>) {
  const pending = cache.get(key)
  if (pending) return pending
  const request = load().finally(() => {
    cache.delete(key)
  })
  cache.set(key, request)
  return request
}

export function loadTriggerChannels(projectId: number, config?: RequestConfig) {
  if (config?.signal) return loadExternalFeedTriggerChannels(projectId, config)
  return cached(channelRequests, projectId, () => loadExternalFeedTriggerChannels(projectId))
}

export function loadTriggerFeeds(spaceId: number, config?: RequestConfig) {
  if (config?.signal) return loadExternalFeedTriggerFeeds(spaceId, config)
  return cached(feedRequests, spaceId, () => loadExternalFeedTriggerFeeds(spaceId))
}

export function loadTriggerPackageReferences(projectId: number, channelId: number, config?: RequestConfig) {
  if (config?.signal) return loadExternalFeedTriggerPackageReferences(projectId, channelId, config)
  return cached(
    packageReferenceRequests,
    `${projectId}:${channelId}`,
    () => loadExternalFeedTriggerPackageReferences(projectId, channelId),
  )
}

export function loadTriggerDetail(
  projectId: number,
  spaceId: number,
  triggerId: number,
  revision: number,
  config?: RequestConfig,
) {
  if (config?.signal) return getProjectTrigger({ projectId, spaceId, triggerId }, config)
  return cached(
    triggerDetailRequests,
    `${projectId}:${spaceId}:${triggerId}:${revision}`,
    () => getProjectTrigger({ projectId, spaceId, triggerId }),
  )
}

export function useExternalFeedTriggerOptions(projectId: number, spaceId: number, channelId: number | null) {
  const [channels, setChannels] = useState<ChannelDto[]>([])
  const [feeds, setFeeds] = useState<ExternalFeedDto[]>([])
  const [references, setReferences] = useState<PackageReferenceItem[]>([])
  const [loadingChannels, setLoadingChannels] = useState(true)
  const [channelError, setChannelError] = useState('')
  const [loadingFeeds, setLoadingFeeds] = useState(true)
  const [feedError, setFeedError] = useState('')
  const [loadingReferences, setLoadingReferences] = useState(false)
  const [referenceError, setReferenceError] = useState('')
  const [channelsReload, setChannelsReload] = useState(0)
  const [feedsReload, setFeedsReload] = useState(0)
  const [referencesReload, setReferencesReload] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoadingChannels(true)
    setChannelError('')
    loadExternalFeedTriggerChannels(projectId, { signal: controller.signal })
      .then((items) => { if (!controller.signal.aborted) setChannels(items) })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setChannelError(triggerErrorMessage(error, 'Failed to load channels.'))
      })
      .finally(() => { if (!controller.signal.aborted) setLoadingChannels(false) })
    return () => controller.abort()
  }, [projectId, channelsReload])

  useEffect(() => {
    const controller = new AbortController()
    setLoadingFeeds(true)
    setFeedError('')
    loadExternalFeedTriggerFeeds(spaceId, { signal: controller.signal })
      .then((items) => { if (!controller.signal.aborted) setFeeds(items) })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setFeedError(triggerErrorMessage(error, 'Failed to load external feeds.'))
      })
      .finally(() => { if (!controller.signal.aborted) setLoadingFeeds(false) })
    return () => controller.abort()
  }, [spaceId, feedsReload])

  useEffect(() => {
    setReferences([])
    setReferenceError('')
    if (channelId == null) {
      setLoadingReferences(false)
      return
    }
    const controller = new AbortController()
    setLoadingReferences(true)
    loadExternalFeedTriggerPackageReferences(projectId, channelId, { signal: controller.signal })
      .then((items) => { if (!controller.signal.aborted) setReferences(items) })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setReferenceError(triggerErrorMessage(error, 'Failed to load package references.'))
        }
      })
      .finally(() => { if (!controller.signal.aborted) setLoadingReferences(false) })
    return () => controller.abort()
  }, [projectId, channelId, referencesReload])

  const candidates = useMemo(
    () => buildExternalFeedCandidates(references, feeds),
    [references, feeds],
  )

  return {
    channels,
    candidates,
    loadingChannels,
    channelError,
    loadingFeeds,
    feedError,
    loadingReferences,
    referenceError,
    reloadChannels: () => setChannelsReload((value) => value + 1),
    reloadFeeds: () => setFeedsReload((value) => value + 1),
    reloadReferences: () => setReferencesReload((value) => value + 1),
  }
}
