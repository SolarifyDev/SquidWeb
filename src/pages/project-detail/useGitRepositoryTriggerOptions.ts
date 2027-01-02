import { useEffect, useState } from 'react'
import { getChannels, type ChannelDto } from 'pages/apis/channel'
import {
  DeploymentAccountType, getDeploymentAccounts, type DeploymentAccountDto,
} from 'pages/apis/deploymentAccount'
import { getDeploymentProcess, getDeploymentStep, getDeploymentSteps, type DeploymentStepDto } from 'pages/apis/deploymentProcess'
import { getLifecycles, type LifecycleDto } from 'pages/apis/lifecycle'
import { getProject } from 'pages/apis/project'
import { getProjectGitTriggerSources, type ProjectTriggerScope } from 'pages/apis/projectTrigger'
import {
  gitRepositorySourcesFromApi,
  inspectGitRepositoryTriggers,
  type GitRepositorySourceOption,
} from './gitRepositoryTriggerModel'
import { triggerErrorCode, triggerErrorMessage } from './projectTriggerUi'
import { loadPages } from './useTriggerTargets'

/**
 * The paged step list is the cheapest way to discover the deployment process, but not every backend includes the
 * actions (and therefore the Git repository properties) in it. Try the whole-process snapshot next, then read each
 * step individually, so a Git source is never reported as missing just because the list was trimmed.
 */
async function loadProcessSteps(processId: number): Promise<DeploymentStepDto[]> {
  const paged = await loadPages(async (pageIndex, pageSize) => {
    const page = await getDeploymentSteps({ processId, pageIndex, pageSize })
    return { count: page.count, items: page.steps }
  })
  if (paged.some((step) => step.actions?.length)) return paged

  try {
    const process = await getDeploymentProcess(processId)
    if (process?.steps?.some((step) => step.actions?.length)) return process.steps
  } catch {
    // Fall through to the per-step reads.
  }

  return Promise.all(paged.map(async (step) => {
    if (step.actions?.length) return step
    try {
      const detail = await getDeploymentStep(processId, step.id)
      return { ...step, actions: detail?.actions ?? [], properties: detail?.properties ?? step.properties ?? [] }
    } catch {
      return step
    }
  }))
}

export interface GitRepositoryTriggerOptions {
  channels: ChannelDto[]
  sources: GitRepositorySourceOption[]
  knownSources: GitRepositorySourceOption[]
  completeSourceList: boolean
  lifecycles: LifecycleDto[]
  accounts: DeploymentAccountDto[]
  loadingChannels: boolean
  loadingSources: boolean
  loadingLifecycles: boolean
  loadingAccounts: boolean
  channelError: string
  sourceError: string
  lifecycleError: string
  accountError: string
  retryChannels: () => void
  retrySources: () => void
  retryLifecycles: () => void
  retryAccounts: () => void
}

/**
 * Loads the three lists the Git repository trigger editor needs: the project's channels, the Git repositories
 * referenced by its deployment process (the trigger source inventory), and the space's lifecycles for the preview.
 */
export function useGitRepositoryTriggerOptions(
  scope: ProjectTriggerScope,
  keyword = '',
): GitRepositoryTriggerOptions {
  const [channels, setChannels] = useState<ChannelDto[]>([])
  const [sources, setSources] = useState<GitRepositorySourceOption[]>([])
  const [searchedSources, setSearchedSources] = useState<GitRepositorySourceOption[]>([])
  const [knownSources, setKnownSources] = useState<GitRepositorySourceOption[]>([])
  const [completeSourceList, setCompleteSourceList] = useState(false)
  const [sourceApiAvailable, setSourceApiAvailable] = useState(false)
  const [searchingSources, setSearchingSources] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [lifecycles, setLifecycles] = useState<LifecycleDto[]>([])
  const [accounts, setAccounts] = useState<DeploymentAccountDto[]>([])
  const [loadingChannels, setLoadingChannels] = useState(true)
  const [loadingSources, setLoadingSources] = useState(true)
  const [loadingLifecycles, setLoadingLifecycles] = useState(true)
  const [loadingAccounts, setLoadingAccounts] = useState(true)
  const [channelError, setChannelError] = useState('')
  const [sourceError, setSourceError] = useState('')
  const [lifecycleError, setLifecycleError] = useState('')
  const [accountError, setAccountError] = useState('')
  const [channelAttempt, setChannelAttempt] = useState(0)
  const [sourceAttempt, setSourceAttempt] = useState(0)
  const [lifecycleAttempt, setLifecycleAttempt] = useState(0)
  const [accountAttempt, setAccountAttempt] = useState(0)
  const [debouncedKeyword, setDebouncedKeyword] = useState(keyword.trim())

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedKeyword(keyword.trim()), 250)
    return () => clearTimeout(timer)
  }, [keyword])

  useEffect(() => {
    const controller = new AbortController()
    setLoadingChannels(true)
    setChannelError('')
    loadPages(async (pageIndex, pageSize) => {
      const page = await getChannels({ projectId: scope.projectId, pageIndex, pageSize }, {
        signal: controller.signal, silentLoading: true,
      })
      return { count: page.count, items: page.channels }
    }).then((items) => {
      if (controller.signal.aborted) return
      setChannels(items.filter((channel) => channel.spaceId === scope.spaceId && channel.projectId === scope.projectId))
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setChannelError(triggerErrorMessage(err, 'Failed to load channels.'))
    }).finally(() => {
      if (!controller.signal.aborted) setLoadingChannels(false)
    })
    return () => controller.abort()
  }, [scope.projectId, scope.spaceId, channelAttempt])

  useEffect(() => {
    const controller = new AbortController()
    setLoadingSources(true)
    setSourceError('')
    setSourceApiAvailable(false)
    setCompleteSourceList(false)
    setSources([])
    setKnownSources([])
    setSearchedSources([])
    async function load() {
      try {
        const page = await getProjectGitTriggerSources(
          { projectId: scope.projectId, take: 500 },
          { signal: controller.signal, silentLoading: true },
        )
        if (controller.signal.aborted) return
        const items = gitRepositorySourcesFromApi(page.items)
        setSources(items)
        setKnownSources(items)
        setCompleteSourceList(page.items.length >= page.totalCount)
        setSourceApiAvailable(true)
        return
      } catch (error) {
        if (controller.signal.aborted) return
        if (![404, 405, 501].includes(triggerErrorCode(error) ?? 0)) throw error
      }
      const project = await getProject(scope.projectId)
      if (controller.signal.aborted) return
      if (!project?.deploymentProcessId) throw new Error('The project deployment process is unavailable.')
      const steps = await loadProcessSteps(project.deploymentProcessId)
      if (controller.signal.aborted) return
      const items = inspectGitRepositoryTriggers(steps).sources
      setSources(items)
      setKnownSources(items)
      setCompleteSourceList(true)
    }
    load().catch((err: unknown) => {
      if (!controller.signal.aborted) setSourceError(triggerErrorMessage(err, 'Failed to load Git repository sources.'))
    }).finally(() => {
      if (!controller.signal.aborted) setLoadingSources(false)
    })
    return () => controller.abort()
  }, [scope.projectId, sourceAttempt])

  useEffect(() => {
    setSearchError('')
    setSearchedSources([])
    if (!sourceApiAvailable || completeSourceList || !debouncedKeyword) {
      setSearchingSources(false)
      return
    }
    const controller = new AbortController()
    setSearchingSources(true)
    getProjectGitTriggerSources(
      { projectId: scope.projectId, keyword: debouncedKeyword, take: 500 },
      { signal: controller.signal, silentLoading: true },
    ).then((page) => {
      if (controller.signal.aborted) return
      const matches = gitRepositorySourcesFromApi(page.items)
      setSearchedSources(matches)
      setKnownSources((current) => {
        const byId = new Map(current.map((source) => [source.id, source]))
        for (const match of matches) byId.set(match.id, byId.get(match.id) ?? match)
        return [...byId.values()]
      })
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setSearchError(triggerErrorMessage(err, 'Failed to search Git repository sources.'))
    }).finally(() => {
      if (!controller.signal.aborted) setSearchingSources(false)
    })
    return () => controller.abort()
  }, [scope.projectId, sourceApiAvailable, completeSourceList, debouncedKeyword, sourceAttempt])

  useEffect(() => {
    const controller = new AbortController()
    setLoadingLifecycles(true)
    setLifecycleError('')
    loadPages(async (pageIndex, pageSize) => {
      const { count, lifecycles } = await getLifecycles({ pageIndex, pageSize }, { signal: controller.signal, silentLoading: true })
      return { count, items: lifecycles }
    })
      .then((items) => {
        if (!controller.signal.aborted) setLifecycles(items)
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setLifecycleError(triggerErrorMessage(err, 'Failed to load lifecycles.'))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingLifecycles(false)
      })
    return () => controller.abort()
  }, [scope.spaceId, lifecycleAttempt])

  useEffect(() => {
    const controller = new AbortController()
    setLoadingAccounts(true)
    setAccountError('')
    loadPages(async (pageIndex, pageSize) => {
      const { count, deploymentAccounts } = await getDeploymentAccounts(
        { spaceId: scope.spaceId, pageIndex, pageSize },
        { signal: controller.signal, silentLoading: true },
      )
      return { count, items: deploymentAccounts }
    }).then((items) => {
      if (controller.signal.aborted) return
      // Git credentials must belong to this space and be usable before an environment is chosen.
      setAccounts(items.filter((account) => (
        account.spaceId === scope.spaceId
        && (account.accountType === DeploymentAccountType.UsernamePassword || account.accountType === DeploymentAccountType.Token)
        && (account.environmentIds?.length ?? 0) === 0
      )))
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setAccountError(triggerErrorMessage(err, 'Failed to load deployment accounts.'))
    }).finally(() => {
      if (!controller.signal.aborted) setLoadingAccounts(false)
    })
    return () => controller.abort()
  }, [scope.spaceId, accountAttempt])

  return {
    channels,
    sources: debouncedKeyword && searchedSources.length > 0
      ? [...new Map([...sources, ...searchedSources].map((source) => [source.id, source])).values()]
      : sources,
    knownSources,
    completeSourceList,
    lifecycles,
    accounts,
    loadingChannels,
    loadingSources: loadingSources || searchingSources,
    loadingLifecycles,
    loadingAccounts,
    channelError,
    sourceError: sourceError || searchError,
    lifecycleError,
    accountError,
    retryChannels: () => setChannelAttempt((value) => value + 1),
    retrySources: () => setSourceAttempt((value) => value + 1),
    retryLifecycles: () => setLifecycleAttempt((value) => value + 1),
    retryAccounts: () => setAccountAttempt((value) => value + 1),
  }
}
