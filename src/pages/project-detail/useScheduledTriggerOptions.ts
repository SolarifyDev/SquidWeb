import { useEffect, useState } from 'react'
import { getChannels, type ChannelDto } from 'pages/apis/channel'
import type { EnvironmentDto } from 'pages/apis/environment'
import { getLifecycles, type LifecycleDto } from 'pages/apis/lifecycle'
import { getProjectTriggerTypes, getTriggerTimeZones, type ProjectTriggerScope, type ProjectTriggerType, type TriggerTimeZone } from 'pages/apis/projectTrigger'
import { loadPages, loadTriggerEnvironments } from './useTriggerTargets'
import { triggerErrorMessage } from './projectTriggerUi'

interface ScheduledOptions {
  types: ProjectTriggerType[]
  zones: TriggerTimeZone[]
  channels: ChannelDto[]
  channelError: string
  environments: EnvironmentDto[]
}

export function useScheduledTriggerOptions(scope: ProjectTriggerScope, availableTypes: ProjectTriggerType[] | undefined, needsLifecycle: boolean) {
  const [options, setOptions] = useState<ScheduledOptions>()
  const [lifecycles, setLifecycles] = useState<LifecycleDto[]>()
  const [error, setError] = useState('')
  const [lifecycleError, setLifecycleError] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const config = { signal: controller.signal }
    setError('')
    setOptions(undefined)
    Promise.all([
      availableTypes ?? getProjectTriggerTypes(scope, config),
      getTriggerTimeZones(scope, config),
      loadPages(async (pageIndex, pageSize) => {
        const { channels, count } = await getChannels({ projectId: scope.projectId, pageIndex, pageSize }, config)
        return { count, items: channels }
      }).then((channels) => ({ channels, channelError: '' })).catch((err: unknown) => ({
        channels: [], channelError: triggerErrorMessage(err, 'Failed to load channels.'),
      })),
      loadTriggerEnvironments(scope.spaceId, config),
    ]).then(([types, zones, channelOptions, environments]) => {
      if (!controller.signal.aborted) setOptions({ types, zones, ...channelOptions, environments })
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setError(triggerErrorMessage(err, 'Failed to load scheduled trigger options.'))
    })
    return () => controller.abort()
  }, [scope, availableTypes, reload])

  useEffect(() => {
    if (!needsLifecycle) return
    const controller = new AbortController()
    setLifecycleError('')
    setLifecycles(undefined)
    loadPages(async (pageIndex, pageSize) => {
      const { count, lifecycles } = await getLifecycles({ pageIndex, pageSize }, { signal: controller.signal })
      return { count, items: lifecycles }
    }).then((items) => {
      if (!controller.signal.aborted) setLifecycles(items)
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setLifecycleError(triggerErrorMessage(err, 'Failed to load lifecycles.'))
    })
    return () => controller.abort()
  }, [scope.spaceId, needsLifecycle, reload])

  return { options, lifecycles, error: error || (needsLifecycle ? lifecycleError : ''), retry: () => setReload((n) => n + 1) }
}
