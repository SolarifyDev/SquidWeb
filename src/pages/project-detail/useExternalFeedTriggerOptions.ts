// Loaders and caches for the External Feed trigger editor and its list/detail summaries.
import { useEffect, useMemo, useState } from 'react'
import { getChannels, type ChannelDto } from 'pages/apis/channel'
import { getPackageReferences, type PackageReferenceItem } from 'pages/apis/deploymentProcess'
import { getExternalFeeds, type ExternalFeedDto } from 'pages/apis/externalFeed'
import type { RequestConfig } from 'utils/request'
import {
  buildExternalFeedCandidates, buildExternalFeedConfiguration, buildExternalFeedSourceRows,
  disabledExternalFeedSources, externalFeedSourceKey, externalFeedSourceLabel, sameExternalFeedSources,
  validateExternalFeedSources, type ExternalFeedConfigurationRead,
} from './externalFeedTriggerModel'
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

export function useExternalFeedTriggerOptions(
  projectId: number, spaceId: number, channelId: number | null, initial: ExternalFeedConfigurationRead,
) {
  const [selectedKeys, setSelectedKeys] = useState(() => initial.sources.map(externalFeedSourceKey))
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

  const unmatchedSources = useMemo(() => {
    const keys = new Set(candidates.map(externalFeedSourceKey))
    return initial.sources.filter((source) => !keys.has(externalFeedSourceKey(source)))
  }, [candidates, initial.sources])
  const sourcesVerified = !loadingReferences && !loadingFeeds && !referenceError && !feedError
  const sourceRows = useMemo(() => buildExternalFeedSourceRows(
    candidates,
    channelId === initial.channelId ? unmatchedSources : [],
    sourcesVerified ? 'No longer in the deployment process' : null,
  ), [candidates, channelId, initial.channelId, unmatchedSources, sourcesVerified])
  const rowsByKey = useMemo(() => new Map(sourceRows.map((row) => [row.key, row])), [sourceRows])
  useEffect(() => {
    if (loadingReferences || loadingFeeds || referenceError || feedError) return
    setSelectedKeys((previous) => {
      const next = previous.filter((key) => rowsByKey.has(key))
      return next.length === previous.length ? previous : next
    })
  }, [rowsByKey, loadingReferences, loadingFeeds, referenceError, feedError])

  const initialKeys = initial.sources.map(externalFeedSourceKey)
  const sourcesChanged = channelId !== initial.channelId || selectedKeys.length !== initialKeys.length
    || selectedKeys.some((key) => !initialKeys.includes(key))
  const loadingCandidates = loadingChannels || loadingFeeds || loadingReferences
  const sourceOptionsUnavailable = loadingCandidates || !!feedError || !!referenceError || !!channelError

  function prepareConfiguration(
    id: number,
    stored?: Record<string, unknown> | null,
    useDefaultReleaseVersioning = initial.useDefaultReleaseVersioning,
  ) {
    const rows = selectedKeys.map((key) => rowsByKey.get(key))
    const sources = rows.flatMap((row) => row ? [{ actionName: row.actionName, packageReferenceName: row.packageReferenceName }] : [])
    const disabled = disabledExternalFeedSources(sources, candidates)
    const problem = sources.length !== selectedKeys.length ? 'Review the selected package references.'
      : validateExternalFeedSources(sources)
        ?? (disabled.length ? `These steps are disabled: ${disabled.map(externalFeedSourceLabel).join(', ')}. Remove them before saving.` : null)
        ?? rows.find((row) => row && !row.selectable)?.note
    if (problem) return { problem }
    const sameSelection = Boolean(stored && initial.channelId === id && sameExternalFeedSources(sources, initial.sources))
    if (sameSelection && useDefaultReleaseVersioning === initial.useDefaultReleaseVersioning) {
      return { configuration: stored! }
    }
    if (sameSelection && initial.legacy) {
      const next: Record<string, unknown> = { ...stored }
      if (useDefaultReleaseVersioning) next.useDefaultReleaseVersioning = true
      else delete next.useDefaultReleaseVersioning
      return { configuration: next }
    }
    return { configuration: buildExternalFeedConfiguration(id, sources, useDefaultReleaseVersioning) }
  }

  return {
    selectedKeys, setSelectedKeys, sourceRows, unmatchedSources, sourcesChanged, prepareConfiguration,
    loadingCandidates, sourceOptionsUnavailable,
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
