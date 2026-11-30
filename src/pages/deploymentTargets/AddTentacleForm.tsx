import React, { useEffect, useState } from 'react'
import { Radio, message } from 'antd'
import { CheckCircleFilled } from '@ant-design/icons'
import { getServerConfiguration } from 'pages/apis/serverConfiguration'
import { generateTentacleInstallScript, registerTentacleListening, type GenerateTentacleInstallScriptCommand, type GenerateTentacleInstallScriptData, type RegisterTentacleListeningCommand, type TentacleCommunicationMode, type TentacleOperatingSystem } from 'pages/apis/machine'
import { ActionButton, ExpandableFormCard, FormField, NoteBlock, SectionHeading, SelectField } from './targetFormFields'
import { AddFormFrame, TargetBasicsSections, WaitingNote, copyText, useSectionToggles } from './AddTargetFormParts'
import { basicsProblem, normalizeTentacleDownloads, normalizeTentacleInstallScripts, normalizeTentacleUrl, parsePort, parsePositiveId, type AddTargetFormProps } from './addTargetModel'
import { findMachineIdByName, useInstallPolling } from './useInstallPolling'
import { useEnvironmentOptions, useMachinePolicyOptions, useTargetTagOptions, type Option } from './useTargetFormOptions'
import TentacleInstallStep from './TentacleInstallStep'

type RegistrationMode = 'script' | 'manual'
type Step = 'form' | 'script' | 'verify'

interface TentacleDraft {
  name: string
  environmentIds: number[]
  communicationMode: TentacleCommunicationMode
  registrationMode: RegistrationMode
  hostName: string
  portText: string
  serverUrl: string
  serverCommsUrl: string
  machinePolicyId?: string
  thumbprint: string
  tentacleUrl: string
  agentVersion: string
  useProxy: boolean
}

const INITIAL_DRAFT: TentacleDraft = { name: '', environmentIds: [], communicationMode: 'Listening', registrationMode: 'script', hostName: '', portText: '10933', serverUrl: '', serverCommsUrl: '', thumbprint: '', tentacleUrl: '', agentVersion: '', useProxy: false }

const SECTIONS = { displayName: true, environments: true, targetTags: true, policy: true, communicationMode: true, setupMethod: true, serverUrls: true, tentacleUrl: true, thumbprint: true, proxy: true, serverThumbprint: true }

function environmentNames(ids: number[], options: Option<number>[]): string[] {
  return ids.map((id) => options.find((option) => option.value === id)?.label).filter((name): name is string => !!name)
}

function commonProblem(draft: TentacleDraft, tagCount: number, names: string[]): string | null {
  const basics = basicsProblem(draft.name, draft.environmentIds.length, tagCount)
  if (basics) return basics

  return names.length === draft.environmentIds.length ? null : 'Environment metadata is still loading, please try again in a moment'
}

function scriptCommand(draft: TentacleDraft, tags: string[], names: string[], spaceId: number, os: TentacleOperatingSystem): GenerateTentacleInstallScriptCommand | string {
  if (!draft.serverUrl.trim()) return 'Server URL is required'

  const listening = draft.communicationMode === 'Listening'
  const port = listening ? parsePort(draft.portText) : null
  if (listening && !draft.hostName.trim()) return 'Please enter hostname or IP'
  if (listening && !port) return 'Please enter a valid listening port (1-65535)'
  if (!listening && !draft.serverCommsUrl.trim()) return 'Polling mode requires Server Communications URL'

  return {
    machineName: draft.name.trim(), serverUrl: draft.serverUrl.trim(), serverCommsUrl: listening ? undefined : draft.serverCommsUrl.trim(),
    environments: names, tags, machinePolicyId: parsePositiveId(draft.machinePolicyId), spaceId, operatingSystem: os, communicationMode: draft.communicationMode,
    listeningHostName: listening ? draft.hostName.trim() : undefined, listeningPort: port ?? undefined,
  }
}

function manualCommand(draft: TentacleDraft, tags: string[], names: string[], spaceId: number): RegisterTentacleListeningCommand | string {
  if (!draft.thumbprint.trim()) return 'Please enter a thumbprint'
  if (!draft.tentacleUrl.trim()) return 'Please enter a Tentacle URL'

  const url = normalizeTentacleUrl(draft.tentacleUrl)
  if ('problem' in url) return url.problem

  return { machineName: draft.name.trim(), spaceId, roles: tags.join(','), environments: names.join(','), machinePolicyId: parsePositiveId(draft.machinePolicyId), uri: url.url, thumbprint: draft.thumbprint.trim(), agentVersion: draft.agentVersion.trim() || undefined }
}

function canContinue(draft: TentacleDraft, tagCount: number): boolean {
  const basics = !!draft.name.trim() && draft.environmentIds.length > 0 && tagCount > 0
  if (draft.registrationMode === 'manual') return basics && !!draft.thumbprint.trim() && !!draft.tentacleUrl.trim()
  if (draft.communicationMode === 'Listening') return basics && !!draft.serverUrl.trim() && !!draft.hostName.trim() && !!draft.portText.trim()

  return basics && !!draft.serverUrl.trim() && !!draft.serverCommsUrl.trim()
}

function useServerConfiguration(set: (patch: Partial<TentacleDraft>) => void, setThumbprint: (thumbprint: string) => void) {
  useEffect(() => {
    let mounted = true

    getServerConfiguration()
      .then((config) => {
        if (!mounted) return

        const serverUrl = String(config.serverUrl ?? '').trim()
        const serverCommsUrl = String(config.commsUrl ?? '').trim()
        set({ ...(serverUrl ? { serverUrl } : {}), ...(serverCommsUrl ? { serverCommsUrl } : {}) })
        setThumbprint(String(config.serverThumbprint ?? '').trim())
      })
      .catch((error) => {
        if (!mounted) return

        console.error('Failed to load server configuration for listening tentacle', error)
        set({ serverUrl: '', serverCommsUrl: '' })
        setThumbprint('')
      })

    return () => { mounted = false }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
}

export default function AddTentacleForm({ spaceId, onCancel, onCreated, operatingSystem }: AddTargetFormProps & { operatingSystem: TentacleOperatingSystem }) {
  const label = operatingSystem === 'Windows' ? 'Windows Tentacle' : 'Linux Tentacle'
  const toggles = useSectionToggles(SECTIONS)
  const environments = useEnvironmentOptions(spaceId)
  const tagOptions = useTargetTagOptions(spaceId)
  const policies = useMachinePolicyOptions(spaceId)
  const polling = useInstallPolling()

  const [draft, setDraft] = useState<TentacleDraft>(INITIAL_DRAFT)
  const [tags, setTags] = useState<string[]>([])
  const [serverThumbprint, setServerThumbprint] = useState('')
  const [step, setStep] = useState<Step>('form')
  const [generated, setGenerated] = useState<GenerateTentacleInstallScriptData | null>(null)
  const [busy, setBusy] = useState(false)
  const [registeredId, setRegisteredId] = useState<number | null>(null)

  const set = (patch: Partial<TentacleDraft>) => setDraft((prev) => ({ ...prev, ...patch }))
  const card = (key: keyof typeof SECTIONS) => ({ expanded: toggles.expanded[key], onToggle: () => toggles.toggle(key) })
  const names = environmentNames(draft.environmentIds, environments.byId)

  useServerConfiguration(set, setServerThumbprint)

  // Polling Tentacles must be installed by script: the agent has to phone home with the server URL and API key.
  const setCommunicationMode = (communicationMode: TentacleCommunicationMode) => set(communicationMode === 'Polling' ? { communicationMode, registrationMode: 'script' } : { communicationMode })

  const saveManual = async () => {
    const command = commonProblem(draft, tags.length, names) ?? manualCommand(draft, tags, names, spaceId)
    if (typeof command === 'string') { message.warning(command); return }

    setBusy(true)
    try {
      const result = await registerTentacleListening(command)
      message.success(`${label} added`)
      onCreated(result?.machineId)
    } catch {
      message.error(`Failed to register ${label} target`)
    } finally {
      setBusy(false)
    }
  }

  const generate = async () => {
    const command = commonProblem(draft, tags.length, names) ?? scriptCommand(draft, tags, names, spaceId, operatingSystem)
    if (typeof command === 'string') { message.warning(command); return }

    setBusy(true)
    try {
      const data = await generateTentacleInstallScript(command)
      const thumbprint = String(data.serverThumbprint ?? '').trim()
      if (thumbprint) setServerThumbprint(thumbprint)
      setGenerated(data)
      setStep('script')
    } catch (error) {
      console.error(`Failed to generate ${label} install script`, error)
      message.error('Failed to generate install script')
    } finally {
      setBusy(false)
    }
  }

  const verify = () => {
    if (!draft.name.trim()) { message.warning('Please enter a display name'); return }

    setStep('verify')
    polling.start(async () => {
      const id = await findMachineIdByName(spaceId, draft.name)
      if (id) setRegisteredId(id)
      return id != null
    }, true)
  }

  const backToScript = () => {
    polling.reset()
    setStep('script')
  }

  if (step === 'verify' && polling.state === 'done') {
    return (
      <AddFormFrame title={`${label} Registered`} footer={<><ActionButton onClick={onCancel}>Close</ActionButton><ActionButton variant="primary" onClick={() => onCreated(registeredId)}>View Deployment Target</ActionButton></>}>
        <div className="flex flex-col items-center py-10 text-center">
          <CheckCircleFilled className="mb-4 text-5xl text-emerald-600" />
          <p className="m-0 text-[14px] text-slate-600"><strong>{draft.name}</strong> is registered and now appears in your deployment targets.</p>
        </div>
      </AddFormFrame>
    )
  }

  if (step === 'verify') {
    const footer = <><ActionButton onClick={backToScript}>Back</ActionButton><ActionButton onClick={onCancel}>Cancel</ActionButton>{polling.state === 'timedOut' ? <ActionButton variant="primary" onClick={verify}>Retry</ActionButton> : null}</>

    return (
      <AddFormFrame title={`Verify ${label}`} footer={footer}>
        <WaitingNote timedOut={polling.state === 'timedOut'} waiting={`Waiting for the ${label} to register…`} timeout={`Connection timed out. Check whether the ${label} is running, then retry.`} />
      </AddFormFrame>
    )
  }

  if (step === 'script' && generated) {
    const nothingToInstall = operatingSystem === 'Windows' ? normalizeTentacleInstallScripts(generated).length === 0 && normalizeTentacleDownloads(generated).length === 0 : normalizeTentacleInstallScripts(generated).length === 0
    const footer = <><ActionButton onClick={onCancel}>Cancel</ActionButton><ActionButton onClick={() => setStep('form')}>Back</ActionButton><ActionButton variant="primary" disabled={nothingToInstall} onClick={verify}>Next</ActionButton></>

    return (
      <AddFormFrame title={`Install ${label}`} intro="Run the script on your target machine, then continue to verify registration." footer={footer}>
        <TentacleInstallStep generated={generated} serverThumbprint={serverThumbprint} />
      </AddFormFrame>
    )
  }

  const footer = (
    <>
      <ActionButton onClick={onCancel}>Cancel</ActionButton>
      {draft.registrationMode === 'manual'
        ? <ActionButton variant="primary" busy={busy} busyLabel="Saving…" disabled={!canContinue(draft, tags.length)} onClick={() => { void saveManual() }}>Save</ActionButton>
        : <ActionButton variant="primary" busy={busy} busyLabel="Generating…" disabled={!canContinue(draft, tags.length)} onClick={() => { void generate() }}>Next</ActionButton>}
    </>
  )

  return (
    <AddFormFrame title={`Add ${label}`} toggles={toggles} footer={footer}>
      <TargetBasicsSections toggles={toggles} name={draft.name} onName={(name) => set({ name })} environments={draft.environmentIds} onEnvironments={(environmentIds) => set({ environmentIds })} environmentOptions={environments.byId} loadingEnvironments={environments.loading} tags={tags} setTags={setTags} tagOptions={tagOptions} between={<SectionHeading>Deployment</SectionHeading>} />

      <ExpandableFormCard title="Policy" subtitle="Select the machine policy." summary={policies.options.find((option) => option.value === draft.machinePolicyId)?.label ?? 'Default policy (default)'} {...card('policy')}>
        <SelectField label="Machine policy" value={draft.machinePolicyId} onChange={(machinePolicyId) => set({ machinePolicyId })} options={policies.options} placeholder="Select machine policy (optional)" loading={policies.loading} />
      </ExpandableFormCard>

      <SectionHeading>Communication</SectionHeading>

      <ExpandableFormCard title="Communication Mode" subtitle={`Choose how the ${label} will communicate with Squid Server.`} summary={draft.communicationMode} {...card('communicationMode')}>
        <div className="mb-5">
          <Radio.Group className="flex flex-col gap-2" value={draft.communicationMode} onChange={(event) => setCommunicationMode(event.target.value as TentacleCommunicationMode)}>
            <Radio className="!block" value="Listening">Listening — server connects to a Tentacle you have already installed.</Radio>
            <Radio className="!block" value="Polling">Polling — generate an install script for a new Tentacle to call back.</Radio>
          </Radio.Group>
        </div>
      </ExpandableFormCard>

      {draft.communicationMode === 'Polling' ? <PollingSections draft={draft} set={set} card={card} /> : <ListeningSections draft={draft} set={set} card={card} />}

      <ExpandableFormCard title="Server Thumbprint" subtitle="Configure this in the Tentacle agent's ServerCertificate setting." summary={serverThumbprint || '(unavailable)'} {...card('serverThumbprint')}>
        <NoteBlock>Please ensure the Tentacle is configured to trust a Squid Server with your server thumbprint.</NoteBlock>
        <div className="mt-2 mb-4 inline-flex max-w-full items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          <span className="break-all font-mono text-[12px] leading-5 text-slate-700">{serverThumbprint || '(unavailable)'}</span>
          <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" disabled={!serverThumbprint} onClick={() => { void copyText(serverThumbprint, 'Server thumbprint copied', 'Server thumbprint is unavailable') }}>Copy</button>
        </div>
      </ExpandableFormCard>
    </AddFormFrame>
  )
}

type CardProps = (key: keyof typeof SECTIONS) => { expanded: boolean; onToggle: () => void }

interface SectionsProps {
  draft: TentacleDraft
  set: (patch: Partial<TentacleDraft>) => void
  card: CardProps
}

function PollingSections({ draft, set, card }: SectionsProps) {
  return (
    <ExpandableFormCard title="Server URLs" subtitle="The URLs the Tentacle will phone home to." summary={draft.serverCommsUrl || undefined} {...card('serverUrls')}>
      <FormField label="Squid Server URL" value={draft.serverUrl} onChange={(serverUrl) => set({ serverUrl })} placeholder="https://squid.example.com:7078" helper="Usually auto-filled from server configuration." />
      <FormField label="Squid Server Communications URL" value={draft.serverCommsUrl} onChange={(serverCommsUrl) => set({ serverCommsUrl })} placeholder="https://squid.example.com:10943" helper="Required for polling mode." />
    </ExpandableFormCard>
  )
}

// Listening: either Squid generates a one-liner that installs and registers the Tentacle (no thumbprint needed up front),
// or the operator already runs a Tentacle and enters its URL and thumbprint (Octopus's "Enter details manually").
function ListeningSections({ draft, set, card }: SectionsProps) {
  return (
    <>
      <ExpandableFormCard title="Setup method" subtitle="Pick how this Tentacle should be set up." summary={draft.registrationMode === 'script' ? 'Install and register for me (default)' : 'Enter details manually'} {...card('setupMethod')}>
        <div className="mb-4">
          <Radio.Group className="flex flex-col gap-2" value={draft.registrationMode} onChange={(event) => set({ registrationMode: event.target.value as RegistrationMode })}>
            <Radio className="!block" value="script">Install + register for me — generate a one-liner I run on the target. No thumbprint needed.</Radio>
            <Radio className="!block" value="manual">Enter details manually — I already have a running Tentacle and its thumbprint.</Radio>
          </Radio.Group>
        </div>
      </ExpandableFormCard>

      {draft.registrationMode === 'script' ? <ScriptSetupSections draft={draft} set={set} card={card} /> : <ManualSetupSections draft={draft} set={set} card={card} />}
    </>
  )
}

function ScriptSetupSections({ draft, set, card }: SectionsProps) {
  return (
    <>
      <ExpandableFormCard title="Server URL" subtitle="The Squid Server URL the agent will register against." summary={draft.serverUrl || undefined} {...card('serverUrls')}>
        <FormField label="Squid Server URL" value={draft.serverUrl} onChange={(serverUrl) => set({ serverUrl })} placeholder="https://squid.example.com:7078" helper="Usually auto-filled from server configuration." />
      </ExpandableFormCard>
      <ExpandableFormCard title="Tentacle Listening Address" subtitle="Where the Tentacle will listen on the target machine." summary={draft.hostName ? `${draft.hostName}:${draft.portText}` : undefined} {...card('tentacleUrl')}>
        <FormField label="Hostname / IP" value={draft.hostName} onChange={(hostName) => set({ hostName })} placeholder="192.168.1.100" helper="The address other machines will use to reach the Tentacle." />
        <FormField label="Port" value={draft.portText} onChange={(portText) => set({ portText })} placeholder="10933" />
      </ExpandableFormCard>
    </>
  )
}

function ManualSetupSections({ draft, set, card }: SectionsProps) {
  return (
    <>
      <ExpandableFormCard title="Tentacle URL" subtitle="The network address at which the Tentacle can be reached." summary={draft.tentacleUrl || undefined} {...card('tentacleUrl')}>
        <FormField label="Tentacle URL" value={draft.tentacleUrl} onChange={(tentacleUrl) => set({ tentacleUrl })} placeholder="https://10.0.0.5:10933/" helper="The hostname/IP and port the Tentacle is listening on (default port 10933)." />
        <FormField label="Agent Version" value={draft.agentVersion} onChange={(agentVersion) => set({ agentVersion })} placeholder="1.0.0" helper="Optional. Leave empty to let the server infer the current version." />
      </ExpandableFormCard>
      <ExpandableFormCard title="Thumbprint" subtitle="The X509 certificate thumbprint that securely identifies the Tentacle." summary={draft.thumbprint || undefined} {...card('thumbprint')}>
        <FormField label="Thumbprint" value={draft.thumbprint} onChange={(thumbprint) => set({ thumbprint })} helper="Run `squid-tentacle show-thumbprint` on the target machine to get this value." />
        <NoteBlock>You can confirm the validity of the thumbprint by opening the Tentacle administration tool on the discovered Tentacle.</NoteBlock>
      </ExpandableFormCard>
      <ExpandableFormCard title="Proxy" subtitle="Select whether to use a proxy to connect to this Tentacle." summary={draft.useProxy ? 'Through a proxy server' : 'Directly (default)'} {...card('proxy')}>
        <div className="mb-4">
          <label className="block text-[13px] font-medium text-slate-700 mb-1.5">Connection method</label>
          <Radio.Group className="flex flex-col gap-2" value={draft.useProxy ? 'proxy' : 'direct'} onChange={(event) => set({ useProxy: event.target.value === 'proxy' })}>
            <Radio className="!block" value="direct">Connect to this Tentacle directly (default)</Radio>
            <Radio className="!block" value="proxy">Connect to this Tentacle through a proxy server</Radio>
          </Radio.Group>
        </div>
      </ExpandableFormCard>
    </>
  )
}
