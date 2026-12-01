import React, { useCallback, useEffect, useRef, useState } from 'react'
import { message } from 'antd'
import { getEnvironments } from 'pages/apis/environment'
import { getCertificates } from 'pages/apis/certificate'
import { createTargetTag, getTargetTags } from 'pages/apis/targetTag'
import { getMachinePolicies } from 'pages/apis/machinePolicy'
import { getDeploymentAccounts } from 'pages/apis/deploymentAccount'
import { canonicalTagValues, splitKnownTags } from './addTargetModel'

// The option lists the add-target forms pick from, each loaded once per space.

export interface Option<T = string> {
  value: T
  label: string
}

const byLabel = (a: Option<unknown>, b: Option<unknown>) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' })

function useLoadedList<T>(load: () => Promise<T[]>, deps: React.DependencyList, label: string): { items: T[]; loading: boolean; reload: () => Promise<void> } {
  const [items, setItems] = useState<T[]>([])
  const [loading, setLoading] = useState(false)

  const reload = useCallback(async () => {
    setLoading(true)
    try {
      setItems(await load())
    } catch (error) {
      console.error(`Failed to load ${label}`, error)
      setItems([])
    } finally {
      setLoading(false)
    }
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { void reload() }, [reload])

  return { items, loading, reload }
}

export function useEnvironmentOptions(spaceId: number) {
  const { items, loading } = useLoadedList(async () => (await getEnvironments({ pageSize: 1000, spaceId })).environments ?? [], [spaceId], 'environments')

  return {
    byId: items.map((env): Option<number> => ({ value: env.id, label: env.name })),
    byName: items.map((env): Option => ({ value: env.name, label: env.name })),
    loading,
  }
}

export interface AccountOption extends Option {
  accountType: number
}

export function useDeploymentAccountOptions(spaceId: number) {
  const { items, loading, reload } = useLoadedList(async () => (await getDeploymentAccounts({ pageSize: 1000, spaceId })).deploymentAccounts ?? [], [spaceId], 'deployment accounts')

  return { options: items.map((account): AccountOption => ({ value: String(account.id), label: account.name, accountType: account.accountType })), loading, reload }
}

export function useCertificateOptions(spaceId: number) {
  const { items, loading, reload } = useLoadedList(async () => (await getCertificates({ pageSize: 1000, spaceId })).certificates ?? [], [spaceId], 'certificates')

  return { options: items.map((cert): Option => ({ value: String(cert.id), label: cert.name })), loading, reload }
}

export function useMachinePolicyOptions(spaceId: number) {
  const { items, loading } = useLoadedList(async () => (await getMachinePolicies()).machinePolicies ?? [], [spaceId], 'machine policies')

  const options = items
    .filter((policy) => typeof policy.id === 'number' && Number.isFinite(policy.id))
    .map((policy): Option => ({ value: String(policy.id), label: policy.isDefault ? `${policy.name} (Default)` : policy.name }))
    .sort(byLabel)

  return { options, loading }
}

// ── Target tags: selecting an unknown tag creates it (Octopus behaviour) ─────

export interface TargetTagOptions {
  options: Option[]
  loading: boolean
  change: (values: string[], setValues: React.Dispatch<React.SetStateAction<string[]>>) => Promise<void>
  createFromSearch: (name: string, setValues: React.Dispatch<React.SetStateAction<string[]>>) => Promise<void>
}

function useTagCreation(spaceId: number, options: Option[], setOptions: React.Dispatch<React.SetStateAction<Option[]>>) {
  const creating = useRef(new Set<string>())

  return useCallback(async (rawName: string): Promise<string | null> => {
    const trimmed = rawName.trim()
    const key = trimmed.toLowerCase()
    const existing = options.find((opt) => opt.label.trim().toLowerCase() === key)

    if (!trimmed) return null
    if (existing) return existing.label
    if (creating.current.has(key)) return null

    creating.current.add(key)
    try {
      const created = await createTargetTag({ name: trimmed, spaceId })
      const name = created.name?.trim() || trimmed
      setOptions((prev) => (prev.some((opt) => opt.label.toLowerCase() === name.toLowerCase()) ? prev : [...prev, { value: name, label: name }].sort(byLabel)))
      return name
    } catch (error) {
      console.error('Failed to create target tag', error)
      message.error(`Failed to create target tag "${trimmed}"`)
      return null
    } finally {
      creating.current.delete(key)
    }
  }, [options, setOptions, spaceId])
}

export function useTargetTagOptions(spaceId: number): TargetTagOptions {
  const [options, setOptions] = useState<Option[]>([])
  const loaded = useLoadedList(async () => (await getTargetTags()).targetTags ?? [], [spaceId], 'target tags')
  const createIfNeeded = useTagCreation(spaceId, options, setOptions)

  useEffect(() => setOptions(loaded.items.map((tag): Option => ({ value: tag.name, label: tag.name })).sort(byLabel)), [loaded.items])

  const labels = options.map((opt) => opt.label)

  const addCreated = async (name: string, setValues: React.Dispatch<React.SetStateAction<string[]>>) => {
    const created = await createIfNeeded(name)
    if (created) setValues((prev) => canonicalTagValues([...prev, created], labels))
  }

  const change: TargetTagOptions['change'] = async (values, setValues) => {
    const { known, unknown } = splitKnownTags(canonicalTagValues(values, labels), labels)
    setValues(known)

    for (const tag of unknown) await addCreated(tag, setValues) // eslint-disable-line no-await-in-loop
  }

  const createFromSearch: TargetTagOptions['createFromSearch'] = async (rawName, setValues) => {
    const tagName = canonicalTagValues([rawName], labels)[0]
    if (tagName) await addCreated(tagName, setValues)
  }

  return { options, loading: loaded.loading, change, createFromSearch }
}
