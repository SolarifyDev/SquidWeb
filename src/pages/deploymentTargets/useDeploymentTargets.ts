import { useCallback, useEffect, useRef, useState } from 'react'
import { message } from 'antd'
import { getMachineUpgradeInfo, getMachines, type UpgradeInfoResponseData } from 'pages/apis/machine'
import { getEnvironments } from 'pages/apis/environment'
import { getTargetTags } from 'pages/apis/targetTag'
import { peekViewCache, writeViewCache } from 'utils/readCache'
import { buildEnvironmentLookup, buildTargetTagLookup, isTentacleAgentStyle, mapMachineToTarget, type DeploymentTarget } from './deploymentTargetsModel'

export interface DeploymentTargetsData {
  loading: boolean
  targets: DeploymentTarget[]
  environmentNames: string[]
  tagNames: string[]
}

const sortNames = (names: string[]) => names.slice().sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))

// Targets plus the environment and tag names the filters offer, loaded together for the space.
export function useDeploymentTargets(spaceId: number): DeploymentTargetsData {
  const cacheKey = `deployment-targets:${spaceId}`
  const initialCached = peekViewCache<Omit<DeploymentTargetsData, 'loading'>>(cacheKey)
  const [data, setData] = useState<DeploymentTargetsData>(() =>
    initialCached
      ? { loading: false, ...initialCached }
      : { loading: true, targets: [], environmentNames: [], tagNames: [] },
  )

  useEffect(() => {
    let mounted = true
    const warm = peekViewCache<Omit<DeploymentTargetsData, 'loading'>>(cacheKey)

    const load = async () => {
      if (warm) {
        setData({ loading: false, ...warm })
      } else {
        setData((prev) => ({ ...prev, loading: true }))
      }

      try {
        const silent = Boolean(warm)
        const [machinesRes, envsRes, tagsRes] = await Promise.all([
          getMachines({ pageSize: 1000, spaceId }),
          getEnvironments({ pageSize: 1000, spaceId }, silent ? { silentLoading: true } : undefined),
          getTargetTags(),
        ])
        if (!mounted) return

        const environments = envsRes.environments ?? []
        const tags = tagsRes.targetTags ?? []
        const envLookup = buildEnvironmentLookup(environments)
        const tagLookup = buildTargetTagLookup(tags)
        const nextSnapshot = {
          targets: (machinesRes.machines ?? []).map((machine) => mapMachineToTarget(machine, envLookup, tagLookup)),
          environmentNames: sortNames(environments.map((env) => env.name)),
          tagNames: sortNames(tags.map((tag) => tag.name)),
        }
        writeViewCache(cacheKey, nextSnapshot)
        setData({ loading: false, ...nextSnapshot })
      } catch {
        if (!mounted) return

        setData((prev) => ({ ...prev, loading: false }))
        if (!warm) message.error('Failed to load deployment targets')
      }
    }

    void load()
    return () => { mounted = false }
  }, [spaceId, cacheKey])

  return data
}

async function probeUpgrade(machineId: number): Promise<[number, UpgradeInfoResponseData | null]> {
  try {
    return [machineId, await getMachineUpgradeInfo(machineId)]
  } catch {
    return [machineId, null]
  }
}

function probeCandidates(targets: DeploymentTarget[], requested: Set<number>): number[] {
  return targets.filter((target) => target.healthState !== 'Disabled' && isTentacleAgentStyle(target.rawCommunicationStyle) && !requested.has(target.id)).map((target) => target.id)
}

// Asks each enabled Tentacle target on screen once whether a newer agent is available, so the row can say so.
export function useTentacleUpgradeInfo(targets: DeploymentTarget[], spaceId: number): Record<number, UpgradeInfoResponseData> {
  const [infoById, setInfoById] = useState<Record<number, UpgradeInfoResponseData>>({})
  const requested = useRef(new Set<number>())

  useEffect(() => {
    requested.current = new Set()
    setInfoById({})
  }, [spaceId])

  const record = useCallback((results: Array<[number, UpgradeInfoResponseData | null]>) => {
    const found = results.filter((result): result is [number, UpgradeInfoResponseData] => result[1] != null)
    if (found.length > 0) setInfoById((prev) => ({ ...prev, ...Object.fromEntries(found) }))
  }, [])

  useEffect(() => {
    const ids = probeCandidates(targets, requested.current)
    if (ids.length === 0) return

    ids.forEach((id) => requested.current.add(id))
    void Promise.all(ids.map(probeUpgrade)).then(record)
  }, [targets, record])

  return infoById
}
