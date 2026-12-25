import { useEffect, useState } from 'react'
import { getChannels } from 'pages/apis/channel'
import { getEnvironments, type EnvironmentDto } from 'pages/apis/environment'
import { getMachines, type MachineDto } from 'pages/apis/machine'
import type { RequestConfig } from 'utils/request'
import { triggerErrorMessage } from './projectTriggerUi'

const pendingEnvironmentNames = new Map<number, Promise<Map<number, string>>>()
const pendingChannelNames = new Map<number, Promise<Map<number, string>>>()

export async function loadPages<T>(fetchPage: (pageIndex: number, pageSize: number) => Promise<{ count: number; items: T[] }>) {
  const items: T[] = []
  const pageSize = 100
  for (let pageIndex = 1; ; pageIndex += 1) {
    const page = await fetchPage(pageIndex, pageSize)
    items.push(...page.items)
    if (!page.items.length || pageIndex * pageSize >= page.count) return items
  }
}

export function loadTriggerEnvironments(spaceId: number, config?: RequestConfig) {
  return loadPages(async (pageIndex, pageSize) => {
    const { count, environments } = await getEnvironments({ spaceId, pageIndex, pageSize }, config)
    return { count, items: environments }
  })
}

export function loadTriggerEnvironmentNames(spaceId: number) {
  const pending = pendingEnvironmentNames.get(spaceId)
  if (pending) return pending

  const request = loadTriggerEnvironments(spaceId, { silentLoading: true })
    .then((environments) => new Map(environments.map(({ id, name }) => [id, name])))
    .finally(() => pendingEnvironmentNames.delete(spaceId))
  pendingEnvironmentNames.set(spaceId, request)
  return request
}

export function loadTriggerChannelNames(projectId: number) {
  const pending = pendingChannelNames.get(projectId)
  if (pending) return pending

  const request = loadPages(async (pageIndex, pageSize) => {
    const result = await getChannels({ projectId, pageIndex, pageSize }, { silentLoading: true })
    return { count: result.count, items: result.channels }
  })
    .then((channels) => new Map(channels.map(({ id, name }) => [id, name])))
    .finally(() => pendingChannelNames.delete(projectId))
  pendingChannelNames.set(projectId, request)
  return request
}

export function useTriggerTargets(spaceId: number, includeMachines: boolean, enabled = true) {
  const [environments, setEnvironments] = useState<EnvironmentDto[]>([])
  const [machines, setMachines] = useState<MachineDto[]>([])
  const [loadingEnvironments, setLoadingEnvironments] = useState(true)
  const [environmentError, setEnvironmentError] = useState('')

  useEffect(() => {
    if (!enabled) {
      setEnvironments([])
      setEnvironmentError('')
      setLoadingEnvironments(false)
      return
    }
    const controller = new AbortController()
    setLoadingEnvironments(true)
    setEnvironmentError('')
    setEnvironments([])
    loadTriggerEnvironments(spaceId, { signal: controller.signal })
      .then((items) => { if (!controller.signal.aborted) setEnvironments(items) })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setEnvironmentError(triggerErrorMessage(err, 'Failed to load environments.'))
      })
      .finally(() => { if (!controller.signal.aborted) setLoadingEnvironments(false) })
    return () => controller.abort()
  }, [spaceId, enabled])

  useEffect(() => {
    setMachines([])
    if (!enabled || !includeMachines) return
    const controller = new AbortController()
    loadPages(async (pageIndex, pageSize) => {
      const { count, machines } = await getMachines({ spaceId, pageIndex, pageSize }, { signal: controller.signal })
      return { count, items: machines }
    })
      .then((items) => { if (!controller.signal.aborted) setMachines(items) })
      .catch(() => {})
    return () => controller.abort()
  }, [spaceId, includeMachines, enabled])

  return { environments, machines, loadingEnvironments, environmentError }
}
