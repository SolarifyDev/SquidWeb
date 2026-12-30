import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { message } from 'antd'
import type { MenuProps } from 'antd'
import { Link, useNavigate, useParams } from 'react-router-dom'
import PageContainer from 'components/PageContainer'
import { DetailHeader, DetailTabs, EmptyState, ListSkeleton, SectionExpandBar, StatusChip, StatusDot, confirmDelete } from 'components/listPage/ListPage'
import { isDirty } from 'components/listPage/listModel'
import { showDeleteFailure } from 'components/deleteFailure'
import DocumentChangeHistory from 'components/changeHistory/DocumentChangeHistory'
import { ExpandAllContext, type ExpandAllSignal } from 'pages/project-detail/step-editors/shared/CollapsibleSection'
import { StepValidationBanner, StepValidationContext, useStepValidation, type StepFieldIssue } from 'pages/project-detail/step-editors/shared/StepValidation'
import { deleteMachines, updateMachine, type GenerateKubernetesAgentUpgradeScriptData, type MachineDto } from 'pages/apis/machine'
import { getEvents } from 'pages/apis/events'
import { getServerHttps } from 'pages/apis/serverHttps'
import { useSpace } from 'contexts/SpaceContext'
import MachineUpgradeLogPanel from './MachineUpgradeLogPanel'
import SettingsTab from './SettingsTab'
import ConnectivityTab from './ConnectivityTab'
import UpgradeEventsTab from './UpgradeEventsTab'
import { HealthChip, TargetTypeIcon, healthTone } from './targetVisuals'
import { UPGRADE_EVENTS_POLL_INTERVAL_MS } from './upgradeEventsModel'
import { buildUpdatePayload, communicationStyleLabel, readEndpoint, resolveConnectivityHealthState, runsApps, settingsFromMachine, type TargetSettingsForm } from './detailModel'
import { effectiveHealth, useKubernetesAgentUpgrade, useTargetDetailData, useTargetHealth, useTentacleUpgrade } from './useTargetDetail'
import { useUpgradeEvents } from './useUpgradeEvents'

type TabKey = 'settings' | 'connectivity' | 'deployments' | 'events'

const TAB_KEYS: TabKey[] = ['settings', 'connectivity', 'deployments', 'events']

function AgentUpgradeBadge({ data, agentVersion }: { data: GenerateKubernetesAgentUpgradeScriptData | null; agentVersion: string | null }) {
  if (!data) return null
  if (data.needsUpgrade) return <StatusChip tone="warning">Update available: {data.latestVersion}</StatusChip>

  return agentVersion ? <StatusChip tone="success">Up to date</StatusChip> : null
}

function PlaceholderTab({ title }: { title: string }) {
  return <EmptyState title={`No ${title.toLowerCase()} yet`} description="Deployments that ran on this target will be listed here." />
}

function useExpandAll() {
  const [signal, setSignal] = useState<ExpandAllSignal | null>(null)
  const expandAll = () => setSignal((prev) => ({ open: true, version: (prev?.version ?? 0) + 1 }))
  const collapseAll = () => setSignal((prev) => ({ open: false, version: (prev?.version ?? 0) + 1 }))
  return { signal, expandAll, collapseAll }
}

function issueForTargetError(errorText: string): StepFieldIssue {
  const lower = errorText.toLowerCase()
  if (lower.includes('name')) return { sectionId: 'target-name', fieldId: 'target-name', label: 'Display Name', message: errorText }
  if (lower.includes('environment')) return { sectionId: 'target-environments', fieldId: 'target-environments', label: 'Environments', message: errorText }
  if (lower.includes('tag') || lower.includes('role')) return { sectionId: 'target-tags', fieldId: 'target-tags', label: 'Target Tags', message: errorText }
  if (lower.includes('url')) return { sectionId: 'target-url', fieldId: 'target-url', label: 'OpenClaw Details', message: errorText }
  if (lower.includes('account') || lower.includes('token') || lower.includes('auth')) return { sectionId: 'target-auth', fieldId: 'target-auth', label: 'Authentication', message: errorText }
  return { sectionId: 'target-name', fieldId: 'target-name', label: 'Target Settings', message: errorText }
}

// Unknown is not a reason to keep somebody from deleting it.
async function hasWebServer(machine: MachineDto) {
  if (!runsApps(readEndpoint(machine)?.CommunicationStyle)) return false

  const https = await getServerHttps(machine.id).catch(() => null)

  return https !== null && https.state !== 'off'
}

// The Settings tab's edits, compared with the loaded target for "dirty"; edits belong to one target id.
function useSettingsForm(machine: MachineDto | null, setMachine: (machine: MachineDto) => void, onSaved: () => void) {
  const [edits, setEdits] = useState<{ id: number; values: TargetSettingsForm } | null>(null)
  const [saving, setSaving] = useState(false)
  const validation = useStepValidation()
  const baseline = useMemo(() => (machine ? settingsFromMachine(machine) : null), [machine])
  const form = machine && edits?.id === machine.id ? edits.values : baseline

  const change = useCallback((patch: Partial<TargetSettingsForm>) => {
    if (!machine || !form) return
    setEdits({ id: machine.id, values: { ...form, ...patch } })
    validation.clearAll()
  }, [form, machine, validation])

  const save = useCallback(async () => {
    if (!machine || !form) return

    const payload = buildUpdatePayload(machine, form)
    if (typeof payload === 'string') {
      validation.reportIssues([issueForTargetError(payload)])
      return
    }
    if (!payload) { setEdits(null); validation.clearAll(); return }

    validation.clearAll()
    setSaving(true)
    try {
      setMachine(await updateMachine(payload))
      setEdits(null)
      onSaved()
      message.success('Saved')
    } catch {
      message.error('Failed to save')
    } finally {
      setSaving(false)
    }
  }, [form, machine, onSaved, setMachine, validation])

  return { form, change, save, saving, validation, dirty: !!form && !!baseline && isDirty(baseline, form) }
}

const DeploymentTargetDetailPage: React.FC = () => {
  const navigate = useNavigate()
  const { space } = useSpace()
  const { targetId, tab } = useParams<{ targetId: string; tab?: string }>()
  const activeTab: TabKey = TAB_KEYS.includes(tab as TabKey) ? (tab as TabKey) : 'settings'
  const machineId = Number(targetId)
  const listPath = `/${space.slug}/deployment/targets`

  const data = useTargetDetailData(machineId, space.id)
  const machine = data.machine
  const agentUpgrade = useKubernetesAgentUpgrade(machine)
  const health = useTargetHealth(machine)
  const events = useUpgradeEvents(machine?.id ?? null, activeTab === 'events')
  const [historyVersion, setHistoryVersion] = useState(0)
  const bumpHistory = useCallback(() => setHistoryVersion((version) => version + 1), [])
  const settings = useSettingsForm(machine, data.setMachine, bumpHistory)
  const { signal, expandAll, collapseAll } = useExpandAll()

  const showTab = useCallback((key: TabKey) => navigate(`${listPath}/${targetId}/${key}`, { replace: true }), [listPath, navigate, targetId])
  const showEvents = useCallback(() => showTab('events'), [showTab])
  const tentacle = useTentacleUpgrade({ machine, refreshMachine: data.refreshMachine, checkHealth: health.check, events, showEvents })

  // Machine events have always carried the machine id, so filtering on it (rather than the newer document id) keeps the edits recorded before document ids existed.
  const loadMachineHistoryPage = useCallback((beforeId?: number) => getEvents({ machineId: machine?.id, documentType: 'Machine', beforeId, take: 50 }), [machine?.id])

  useEffect(() => {
    if (Number.isFinite(machineId)) return

    message.error('Invalid target ID')
    navigate(listPath)
  }, [machineId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (data.loading) return <PageContainer><div className="sq-list-card"><ListSkeleton rows={6} /></div></PageContainer>

  if (!machine || !settings.form) {
    return <PageContainer><div className="sq-list-card"><EmptyState title="Deployment target not found" description="It may have been deleted, or it belongs to another space." action={<Link to={listPath} className="sq-btn sq-btn-secondary">Back to Deployment Targets</Link>} /></div></PageContainer>
  }

  const typeLabel = communicationStyleLabel(readEndpoint(machine)?.CommunicationStyle || 'Unknown')
  const healthData = effectiveHealth(machine, health.manual, health.checkError)
  const connectivityState = resolveConnectivityHealthState(machine, healthData)

  const remove = async () => confirmDelete({
    kind: 'deployment target',
    name: machine.name,
    consequence: <>Deployments and runbooks will no longer run on it. Its settings and history are removed; this cannot be undone.{await hasWebServer(machine) ? <strong className="mt-2 block">Squid’s web server stays on it and keeps ports 80 and 443. To free them, first choose “Give back ports 80 and 443” in its settings.</strong> : null}</>,
    onConfirm: async () => {
      try {
        const result = await deleteMachines({ ids: [machine.id] })
        if ((result.failIds ?? []).includes(machine.id)) { message.error('Failed to delete deployment target'); return }

        message.success('Deployment target deleted')
        navigate(listPath)
      } catch (error) {
        showDeleteFailure(error, 'Failed to delete deployment target')
      }
    },
  })

  const menu: MenuProps['items'] = [
    { key: 'toggle-enabled', label: settings.form.enabled ? 'Disable' : 'Enable', onClick: () => settings.change({ enabled: !settings.form?.enabled }) },
    { key: 'add-another', label: <Link to={`${listPath}/add`}>Add another target</Link> },
    { key: 'audit-trail', label: <a href={`#/${space.slug}/configuration/audit?regardingAny=Machines-${machine.id}`}>Audit Trail</a> },
    { type: 'divider' },
    { key: 'delete', label: 'Delete', danger: true, onClick: () => void remove() },
  ]

  const tabs = [
    { key: 'settings' as const, label: 'Settings' },
    { key: 'connectivity' as const, label: 'Connectivity', extra: <StatusDot tone={healthTone(connectivityState)} label={connectivityState} /> },
    { key: 'deployments' as const, label: 'Deployments' },
    { key: 'events' as const, label: 'Events' },
  ]

  return (
    <PageContainer>
      <DetailHeader
        backTo={listPath}
        backLabel="Deployment Targets"
        title={machine.name}
        icon={<TargetTypeIcon type={typeLabel} disabled={machine.isDisabled} />}
        badges={<><StatusChip tone="neutral" dot={false}>{typeLabel}</StatusChip><HealthChip state={connectivityState} /><AgentUpgradeBadge data={readEndpoint(machine)?.CommunicationStyle === 'KubernetesAgent' ? agentUpgrade.data : null} agentVersion={machine.agentVersion} /></>}
        dirty={settings.dirty}
        saving={settings.saving}
        onSave={() => { void settings.save() }}
        menu={menu}
      />

      <DetailTabs tabs={tabs} active={activeTab} onChange={showTab} label="Deployment target sections" />

      {activeTab === 'settings' && (
        <StepValidationContext.Provider value={settings.validation.contextValue}>
          <ExpandAllContext.Provider value={signal}>
            <SectionExpandBar onExpandAll={expandAll} onCollapseAll={collapseAll} />
            <StepValidationBanner issues={settings.validation.issues} onJump={settings.validation.jumpToIssue} />
            <SettingsTab machine={machine} form={settings.form} onChange={settings.change} environments={data.environments} accounts={data.accounts} targetTagOptions={data.targetTagOptions} agentUpgradeData={agentUpgrade.data} agentUpgradeError={agentUpgrade.error} spaceId={space.id} spaceSlug={space.slug} onMachineSaved={(updated) => { data.setMachine(updated); bumpHistory() }} />
          </ExpandAllContext.Provider>
        </StepValidationContext.Provider>
      )}

      {activeTab === 'connectivity' && (
        <ConnectivityTab
          machine={machine}
          healthCheckData={healthData}
          healthState={connectivityState}
          healthCheckLoading={health.checking}
          tentacleUpgradeInfo={tentacle.info}
          tentacleUpgradeInfoLoading={tentacle.infoLoading}
          tentacleUpgradeLoading={tentacle.upgrading}
          onCheckHealth={() => { void health.check() }}
          onUpgradeToLatest={() => { void tentacle.upgrade() }}
          connectionTestLoading={health.testing}
          connectionTestResult={health.testResult}
          connectionTestError={health.testError}
          onTestConnection={() => { void health.test() }}
        />
      )}

      {activeTab === 'deployments' && <div className="sq-list-card"><PlaceholderTab title="Deployments" /></div>}

      {activeTab === 'events' && (
        <div className="space-y-6">
          <section>
            <h2 className="m-0 mb-3 text-[15px] font-semibold text-slate-900">Change history</h2>
            <DocumentChangeHistory key={historyVersion} loadPage={loadMachineHistoryPage} emptyText="No changes to this target have been recorded yet." />
          </section>
          <UpgradeEventsTab machineName={machine.name} events={events.events} loading={events.loading} active={events.active} stalled={events.stalled} error={events.error} legacyFallback={events.legacyFallback} targetVersion={events.targetVersion} pollIntervalMs={UPGRADE_EVENTS_POLL_INTERVAL_MS} lastPolledAt={events.lastPolledAt} pollCount={events.pollCount} live={events.liveLog != null} />
          <MachineUpgradeLogPanel machineId={machine.id} active={events.active} liveLog={events.liveLog} />
        </div>
      )}
    </PageContainer>
  )
}

export default DeploymentTargetDetailPage
