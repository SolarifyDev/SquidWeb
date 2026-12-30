import { useCallback, useEffect, useRef, useState } from 'react'
import { message } from 'antd'
import { checkMachineHealth, generateKubernetesAgentUpgradeScript, getLatestKubernetesAgentVersion, getMachineUpgradeInfo, getMachines, MachineUpgradeStatus, testMachineConnection, upgradeMachine, type GenerateKubernetesAgentUpgradeScriptData, type MachineDto, type MachineHealthCheckData, type UpgradeMachineResponseData, type UpgradeInfoResponseData } from 'pages/apis/machine'
import { getEnvironments, type EnvironmentDto } from 'pages/apis/environment'
import { getDeploymentAccounts, type DeploymentAccountDto } from 'pages/apis/deploymentAccount'
import { getTargetTags } from 'pages/apis/targetTag'
import type { ConnectionTestResult } from 'pages/apis/connectionTest'
import { apiErrorMessage } from 'utils/apiErrors'
import { buildLegacyUpgradeData, isNotFoundError, isTentacleAgentStyle, readEndpoint, type KubernetesAgentEndpoint } from './detailModel'

// ── Load the target and the lists its settings refer to ──────────────────────

export interface TargetDetailData {
  loading: boolean
  machine: MachineDto | null
  environments: EnvironmentDto[]
  accounts: DeploymentAccountDto[]
  targetTagOptions: string[]
}

async function loadTargetDetail(machineId: number, spaceId: number): Promise<TargetDetailData> {
  const [machinesData, envData, accountData, tagData] = await Promise.all([getMachines({ pageSize: 1000, spaceId }), getEnvironments({ pageSize: 1000, spaceId }), getDeploymentAccounts({ pageSize: 1000, spaceId }), getTargetTags()])

  return {
    loading: false,
    machine: machinesData.machines.find((m) => m.id === machineId) ?? null,
    environments: envData.environments ?? [],
    accounts: accountData.deploymentAccounts ?? [],
    targetTagOptions: (tagData.targetTags ?? []).map((tag) => tag.name).filter(Boolean).sort((a, b) => a.localeCompare(b)),
  }
}

export function useTargetDetailData(machineId: number, spaceId: number) {
  const [data, setData] = useState<TargetDetailData>({ loading: true, machine: null, environments: [], accounts: [], targetTagOptions: [] })

  useEffect(() => {
    if (!Number.isFinite(machineId)) return

    let mounted = true
    setData((prev) => ({ ...prev, loading: true }))

    loadTargetDetail(machineId, spaceId)
      .then((loaded) => {
        if (!mounted) return
        if (!loaded.machine) message.error('Deployment target not found')
        setData(loaded)
      })
      .catch(() => {
        if (!mounted) return
        message.error('Failed to load deployment target')
        setData((prev) => ({ ...prev, loading: false }))
      })

    return () => { mounted = false }
  }, [machineId, spaceId])

  const setMachine = useCallback((machine: MachineDto) => setData((prev) => ({ ...prev, machine })), [])

  const refreshMachine = useCallback(async (id: number) => {
    const found = (await getMachines({ pageSize: 1000, spaceId })).machines.find((m) => m.id === id) ?? null
    if (found) setMachine(found)
    return found
  }, [setMachine, spaceId])

  return { ...data, setMachine, refreshMachine }
}

// ── Kubernetes agent upgrade command ─────────────────────────────────────────

async function loadAgentUpgrade(machine: MachineDto, endpoint: KubernetesAgentEndpoint): Promise<{ data: GenerateKubernetesAgentUpgradeScriptData | null; error: string | null }> {
  try {
    return { data: await generateKubernetesAgentUpgradeScript({ machineId: machine.id }), error: null }
  } catch (err) {
    const latest = isNotFoundError(err) ? await getLatestKubernetesAgentVersion().catch(() => null) : null
    if (latest?.latestVersion) return { data: buildLegacyUpgradeData(machine, endpoint, latest.latestVersion), error: 'Backend upgrade API not available; showing compatibility command.' }

    return { data: null, error: err instanceof Error ? err.message : 'Failed to generate upgrade command' }
  }
}

export function useKubernetesAgentUpgrade(machine: MachineDto | null) {
  const [state, setState] = useState<{ data: GenerateKubernetesAgentUpgradeScriptData | null; error: string | null }>({ data: null, error: null })
  const machineId = machine?.id

  useEffect(() => {
    setState({ data: null, error: null })

    const endpoint = machine ? readEndpoint(machine) : null
    if (!machine || endpoint?.CommunicationStyle !== 'KubernetesAgent') return

    let mounted = true
    void loadAgentUpgrade(machine, endpoint as KubernetesAgentEndpoint).then((result) => { if (mounted) setState(result) })
    return () => { mounted = false }
  }, [machineId]) // eslint-disable-line react-hooks/exhaustive-deps

  return state
}

// ── Health check + connection test ───────────────────────────────────────────

function healthCheckErrorText(error: unknown): string {
  const response = (error as { response?: { status?: number; data?: unknown } })?.response
  const data = response?.data as Record<string, unknown> | string | undefined
  const detailed = typeof data === 'string' ? data.trim() : (data?.message ?? data?.error ?? data?.detail ?? data?.title ?? null)
  const text = typeof detailed === 'string' ? detailed.trim() : ''

  if (text) return text
  if (response?.status) return `Health check failed (${response.status})`

  return error instanceof Error ? error.message : 'Health check failed'
}

export function useTargetHealth(machine: MachineDto | null) {
  const [manual, setManual] = useState<MachineHealthCheckData | null>(null)
  const [checkError, setCheckError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null)
  const [testError, setTestError] = useState<string | null>(null)

  useEffect(() => {
    setManual(null)
    setCheckError(null)
    setChecking(false)
  }, [machine?.id])

  const check = useCallback(async () => {
    if (!machine) return

    setChecking(true)
    setCheckError(null)
    try {
      setManual((await checkMachineHealth(machine.id)) ?? null)
    } catch (error) {
      setCheckError(healthCheckErrorText(error))
    } finally {
      setChecking(false)
    }
  }, [machine])

  // Like a manual health check, the test records the target's health; it also says why a connection fails.
  const test = useCallback(async () => {
    if (!machine) return

    setTesting(true)
    setTestResult(null)
    setTestError(null)
    try {
      setTestResult(await testMachineConnection(machine.id))
    } catch (error) {
      setTestError(apiErrorMessage(error, 'The connection test could not be run'))
    } finally {
      setTesting(false)
    }
  }, [machine])

  return { manual, checkError, checking, check, testing, testResult, testError, test }
}

// Saved health, overridden by a manual check (or its failure).
export function effectiveHealth(machine: MachineDto, manual: MachineHealthCheckData | null, checkError: string | null): MachineHealthCheckData {
  const saved: MachineHealthCheckData = { HealthStatus: machine.HealthStatus ?? machine.healthStatus ?? null, HealthDetail: machine.HealthDetail ?? machine.healthDetail ?? null, HealthLastChecked: machine.HealthLastChecked ?? machine.healthLastChecked ?? null }

  if (checkError) return { ...saved, HealthStatus: 'Unavailable', HealthDetail: checkError }

  return manual ?? saved
}

// ── Tentacle self-upgrade ────────────────────────────────────────────────────

interface TentacleUpgradeDeps {
  machine: MachineDto | null
  refreshMachine: (id: number) => Promise<MachineDto | null>
  checkHealth: () => Promise<void>
  events: { active: boolean; start: (id: number, targetVersion?: string | null) => void; stop: () => void; setTargetVersion: (version: string | null) => void }
  showEvents: () => void
}

function upgradeFailureMessage(error: unknown): { text: string; keepStreaming: boolean; warning?: boolean } {
  const response = (error as { response?: { status?: number; data?: { msg?: string } } })?.response

  if (response?.status === 409) return { text: 'Another operator is already upgrading this machine. Refreshing progress...', keepStreaming: true, warning: true }
  if (response?.status === 403) return { text: 'Insufficient permissions to upgrade this machine.', keepStreaming: false }
  if (response?.status === 404) return { text: 'Machine not found.', keepStreaming: false }
  if (response?.status === 400) return { text: response.data?.msg || 'Invalid upgrade request.', keepStreaming: false }

  return { text: 'Upgrade request failed. Please retry.', keepStreaming: false }
}

async function loadUpgradeInfo(machine: MachineDto | null): Promise<UpgradeInfoResponseData | null> {
  if (!machine || !isTentacleAgentStyle(readEndpoint(machine)?.CommunicationStyle)) return null

  return getMachineUpgradeInfo(machine.id).catch(() => null)
}

export function useTentacleUpgrade({ machine, refreshMachine, checkHealth, events, showEvents }: TentacleUpgradeDeps) {
  const [info, setInfo] = useState<UpgradeInfoResponseData | null>(null)
  const [infoLoading, setInfoLoading] = useState(false)
  const [upgrading, setUpgrading] = useState(false)
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const reloadInfo = useCallback(async (target: MachineDto | null) => {
    setInfoLoading(!!target && isTentacleAgentStyle(readEndpoint(target)?.CommunicationStyle))
    setInfo(await loadUpgradeInfo(target))
    setInfoLoading(false)
  }, [])

  const clearTimer = useCallback(() => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current)
    refreshTimer.current = null
  }, [])

  // Read again when an upgrade ends: in the middle of one that goes back the agent answers with the new version for a while.
  useEffect(() => { void reloadInfo(machine) }, [machine?.id, machine?.endpoint, events.active]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => clearTimer, [machine?.id, clearTimer])

  const verify = useCallback(async (target: MachineDto) => {
    await checkHealth()
    await reloadInfo((await refreshMachine(target.id)) ?? target)
  }, [checkHealth, refreshMachine, reloadInfo])

  const applyResult = useCallback(async (target: MachineDto, result: UpgradeMachineResponseData) => {
    events.setTargetVersion(result.targetVersion || null)

    if (result.status === MachineUpgradeStatus.Upgraded) { message.success(result.detail || `Upgraded to ${result.targetVersion}`); await verify(target); return }
    if (result.status === MachineUpgradeStatus.Initiated) { message.info(result.detail || 'Upgrade initiated. Verifying in 30 seconds.'); refreshTimer.current = setTimeout(() => { void verify(target) }, 30_000); return }
    if (result.status === MachineUpgradeStatus.AlreadyUpToDate) { message.info(result.detail || 'Already up to date.'); events.stop(); await reloadInfo((await refreshMachine(target.id)) ?? target); return }
    if (result.status === MachineUpgradeStatus.NotSupported) { message.warning(result.detail || 'This deployment target does not support direct agent upgrade.'); events.stop(); return }

    message.error(result.detail || 'Agent upgrade failed.')
  }, [events, refreshMachine, reloadInfo, verify])

  const upgrade = useCallback(async () => {
    if (!machine) return

    setUpgrading(true)
    clearTimer()
    events.start(machine.id, null)
    showEvents()
    try {
      await applyResult(machine, await upgradeMachine(machine.id, { targetVersion: null, allowDowngrade: false }))
    } catch (error) {
      const failure = upgradeFailureMessage(error)
      if (!failure.keepStreaming) events.stop()
      if (failure.warning) message.warning(failure.text)
      else message.error(failure.text)
    } finally {
      setUpgrading(false)
    }
  }, [applyResult, clearTimer, events, machine, showEvents])

  return { info, infoLoading, upgrading, upgrade }
}
