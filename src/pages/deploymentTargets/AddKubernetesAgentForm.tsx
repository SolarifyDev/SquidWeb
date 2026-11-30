import React, { useEffect, useState } from 'react'
import { Select, message } from 'antd'
import { CheckCircleFilled } from '@ant-design/icons'
import { getServerConfiguration } from 'pages/apis/serverConfiguration'
import { generateKubernetesAgentInstallScript, getConnectionStatus, type GenerateKubernetesAgentInstallScriptCommand, type GenerateKubernetesAgentInstallScriptData, type KubernetesAgentStorageType } from 'pages/apis/machine'
import { ActionButton, ExpandableFormCard, FormField, InfoHint, MultiSelectField, SectionHeading, SelectField } from './targetFormFields'
import { AddFormFrame, ScriptBlock, TargetTagsField, WaitingNote, copyText, useSectionToggles } from './AddTargetFormParts'
import { basicsProblem, defaultCommsUrl, deriveCommsUrl, toShellScript, type AddTargetFormProps } from './addTargetModel'
import { findMachineIdByName, useInstallPolling } from './useInstallPolling'
import { useEnvironmentOptions, useTargetTagOptions } from './useTargetFormOptions'

interface AgentDraft {
  name: string
  environments: string[]
  storageType: KubernetesAgentStorageType
  nfsServer: string
  nfsPath: string
  storageClassName: string
  namespace: string
  serverUrl: string
  commsUrl: string
  serverThumbprint: string
}

const STORAGE_OPTIONS: Array<{ value: KubernetesAgentStorageType; label: string }> = [
  { value: 'builtin-nfs', label: 'Built-in NFS (default)' },
  { value: 'external-nfs', label: 'External NFS' },
  { value: 'custom', label: 'Custom PVC' },
]

function initialDraft(): AgentDraft {
  return { name: '', environments: [], storageType: 'builtin-nfs', nfsServer: '', nfsPath: '', storageClassName: '', namespace: '', serverUrl: window.location.origin, commsUrl: defaultCommsUrl(window.location.origin), serverThumbprint: '' }
}

function draftProblem(draft: AgentDraft, tagCount: number): string | null {
  const basics = basicsProblem(draft.name, draft.environments.length, tagCount, 'an agent name')
  if (basics) return basics
  if (draft.storageType === 'external-nfs' && !draft.nfsServer.trim()) return 'Please provide an NFS server for External NFS'
  if (draft.storageType === 'custom' && !draft.storageClassName.trim()) return 'Please provide a storage class name for Custom PVC'
  if (!draft.serverUrl.trim()) return 'Please provide Squid Server URL'
  if (!draft.commsUrl.trim()) return 'Please provide Squid Server Communications URL'

  return null
}

function installCommand(draft: AgentDraft, tags: string[], spaceId: number): GenerateKubernetesAgentInstallScriptCommand {
  const external = draft.storageType === 'external-nfs'

  return {
    agentName: draft.name.trim(),
    serverUrl: draft.serverUrl.trim(),
    serverCommsUrl: draft.commsUrl.trim(),
    serverThumbprint: draft.serverThumbprint.trim(),
    storageType: draft.storageType,
    nfsServer: external ? draft.nfsServer.trim() : undefined,
    nfsPath: external && draft.nfsPath.trim() ? draft.nfsPath.trim() : undefined,
    storageClassName: draft.storageType === 'custom' ? draft.storageClassName.trim() : undefined,
    environments: draft.environments,
    tags,
    spaceId,
    defaultNamespace: draft.namespace.trim() || undefined,
  }
}

// Server URL, comms URL and thumbprint from the server's own configuration, when it has them.
function useServerDefaults(set: (patch: Partial<AgentDraft>) => void) {
  useEffect(() => {
    let mounted = true

    getServerConfiguration()
      .then((config) => {
        if (!mounted) return

        const serverUrl = String(config.serverUrl ?? '').trim()
        const commsUrl = deriveCommsUrl(serverUrl, String(config.commsUrl ?? '').trim(), config.pollingPort)
        set({ ...(serverUrl ? { serverUrl } : {}), ...(commsUrl ? { commsUrl } : {}), serverThumbprint: String(config.serverThumbprint ?? '').trim() })
      })
      .catch((error) => console.error('Failed to load server configuration', error))

    return () => { mounted = false }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
}

function AgentScriptStep({ data, timedOut }: { data: GenerateKubernetesAgentInstallScriptData; timedOut: boolean }) {
  const [shell, setShell] = useState<'bash' | 'powershell'>('bash')
  const nfsDriverRequired = Boolean(data.nfsCsiDriverRequired ?? data.nfsCsiDriverScript)
  const nfsScript = toShellScript(data.nfsCsiDriverScript, shell)
  const agentScript = toShellScript(data.agentInstallScript, shell)

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Select size="small" value={shell} onChange={setShell} options={[{ value: 'bash', label: 'Bash' }, { value: 'powershell', label: 'PowerShell' }]} style={{ width: 120 }} aria-label="Shell" />
      </div>
      {nfsDriverRequired && data.nfsCsiDriverScript ? <ScriptBlock label="1. Install NFS CSI Driver (one-time setup)" script={nfsScript} onCopy={() => { void copyText(nfsScript) }} /> : null}
      <ScriptBlock label={`${nfsDriverRequired ? 2 : 1}. Install Squid Agent`} script={agentScript} onCopy={() => { void copyText(agentScript) }} />
      <WaitingNote timedOut={timedOut} waiting="Waiting for the agent to connect…" timeout="Connection timed out. Check that the agent is running and try again." />
    </div>
  )
}

export default function AddKubernetesAgentForm({ spaceId, onCancel, onCreated }: AddTargetFormProps) {
  const toggles = useSectionToggles({ displayName: true, environments: true, targetTags: true, storage: true, connection: true })
  const environments = useEnvironmentOptions(spaceId)
  const tagOptions = useTargetTagOptions(spaceId)
  const polling = useInstallPolling()

  const [draft, setDraft] = useState<AgentDraft>(initialDraft)
  const [tags, setTags] = useState<string[]>([])
  const [generating, setGenerating] = useState(false)
  const [script, setScript] = useState<GenerateKubernetesAgentInstallScriptData | null>(null)
  const [opening, setOpening] = useState(false)

  const set = (patch: Partial<AgentDraft>) => setDraft((prev) => ({ ...prev, ...patch }))
  const card = (key: keyof typeof toggles.expanded) => ({ expanded: toggles.expanded[key], onToggle: () => toggles.toggle(key) })

  useServerDefaults(set)

  const generate = async () => {
    const problem = draftProblem(draft, tags.length)
    if (problem) { message.warning(problem); return }

    setGenerating(true)
    try {
      const data = await generateKubernetesAgentInstallScript(installCommand(draft, tags, spaceId))
      setScript(data)
      polling.start(async () => (await getConnectionStatus(data.subscriptionId, { silentLoading: true })).connected)
    } catch {
      message.error('Failed to generate install script')
    } finally {
      setGenerating(false)
    }
  }

  const backToForm = () => {
    polling.reset()
    setScript(null)
  }

  const openTarget = async () => {
    setOpening(true)
    onCreated(await findMachineIdByName(spaceId, draft.name).catch(() => null))
  }

  if (script && polling.state === 'done') {
    return (
      <AddFormFrame title="Agent Connected" footer={<ActionButton variant="primary" busy={opening} busyLabel="Opening…" onClick={() => { void openTarget() }}>View Deployment Target</ActionButton>}>
        <div className="flex flex-col items-center py-10 text-center">
          <CheckCircleFilled className="mb-4 text-5xl text-emerald-600" />
          <p className="m-0 max-w-[460px] text-[14px] leading-6 text-slate-600">The Kubernetes agent <strong>{draft.name}</strong> is registered and polling for work.</p>
        </div>
      </AddFormFrame>
    )
  }

  if (script) {
    return (
      <AddFormFrame title="Install Kubernetes Agent" intro="Run these commands against your cluster. This page moves on by itself once the agent connects." footer={<><ActionButton onClick={backToForm}>Back</ActionButton><ActionButton onClick={onCancel}>Close</ActionButton></>}>
        <AgentScriptStep data={script} timedOut={polling.state === 'timedOut'} />
      </AddFormFrame>
    )
  }

  const footer = (
    <>
      <ActionButton onClick={onCancel}>Cancel</ActionButton>
      <ActionButton variant="primary" busy={generating} busyLabel="Generating…" onClick={() => { void generate() }}>Next</ActionButton>
    </>
  )

  return (
    <AddFormFrame title="Add New Kubernetes Agent" intro="The agent runs inside your cluster and polls Squid for work — no firewall changes or extra credentials, and it keeps itself up to date during health checks." toggles={toggles} footer={footer}>
      <ExpandableFormCard title="Name" subtitle="You can use the same name as your Kubernetes cluster." summary={draft.name.trim() || undefined} {...card('displayName')}>
        <FormField label="Name" value={draft.name} onChange={(name) => set({ name })} />
      </ExpandableFormCard>

      <ExpandableFormCard title="Environments" subtitle="Select at least one environment." summary={draft.environments.join(', ') || undefined} {...card('environments')}>
        <MultiSelectField label="Environments" options={environments.byName} loading={environments.loading} value={draft.environments} onChange={(values) => set({ environments: values })} />
      </ExpandableFormCard>

      <ExpandableFormCard title={<span className="inline-flex items-center gap-1">Target Tags <InfoHint /></span>} subtitle="Add at least one target tag." summary={tags.join(', ') || undefined} {...card('targetTags')}>
        <TargetTagsField tags={tags} setTags={setTags} tagOptions={tagOptions} />
      </ExpandableFormCard>

      <SectionHeading>Cluster</SectionHeading>

      <ExpandableFormCard title="Storage" subtitle="Choose how agent storage should be provisioned." summary={STORAGE_OPTIONS.find((option) => option.value === draft.storageType)?.label} {...card('storage')}>
        <SelectField label="Storage type" options={STORAGE_OPTIONS} value={draft.storageType} onChange={(value) => set({ storageType: value as KubernetesAgentStorageType })} />
        {draft.storageType === 'external-nfs' ? <FormField label="NFS Server IP/Host" helper="Required for External NFS mode." value={draft.nfsServer} onChange={(nfsServer) => set({ nfsServer })} /> : null}
        {draft.storageType === 'external-nfs' ? <FormField label="NFS Path" placeholder="/export/path" helper="Optional. Leave empty to use backend default." value={draft.nfsPath} onChange={(nfsPath) => set({ nfsPath })} /> : null}
        {draft.storageType === 'custom' ? <FormField label="Storage class name" helper="Required for Custom PVC mode." value={draft.storageClassName} onChange={(storageClassName) => set({ storageClassName })} /> : null}
      </ExpandableFormCard>

      <ExpandableFormCard title="Connection" subtitle="Optional: the default namespace and where the agent reaches Squid." summary={draft.namespace.trim() ? `Namespace ${draft.namespace.trim()} · ${draft.commsUrl}` : `default namespace · ${draft.commsUrl}`} {...card('connection')}>
        <FormField label="Default Kubernetes namespace" placeholder="default" helper="Default namespace can be overridden by your step configuration and YAML" value={draft.namespace} onChange={(namespace) => set({ namespace })} />
        <FormField label="Squid Server URL" placeholder="https://squid.example.com" helper="Provide the full URL to your Squid instance." value={draft.serverUrl} onChange={(serverUrl) => set({ serverUrl })} />
        <FormField label="Squid Server Communications URL" placeholder="https://squid.example.com:10943" helper="The URL of the Squid Server that the Agent will poll for work." value={draft.commsUrl} onChange={(commsUrl) => set({ commsUrl })} />
      </ExpandableFormCard>
    </AddFormFrame>
  )
}
