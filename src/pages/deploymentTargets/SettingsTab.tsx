import React from 'react'
import { Input, Radio, Select, Switch } from 'antd'
import type { DeploymentAccountDto } from 'pages/apis/deploymentAccount'
import { DeploymentAccountType } from 'pages/apis/deploymentAccount'
import type { EnvironmentDto } from 'pages/apis/environment'
import type { GenerateKubernetesAgentUpgradeScriptData, MachineDto } from 'pages/apis/machine'
import { CollapsibleSection } from 'pages/project-detail/step-editors/shared/CollapsibleSection'
import { SectionGroup } from 'pages/project-detail/step-editors/shared/SectionGroup'
import { StepField, useStepValidationContext } from 'pages/project-detail/step-editors/shared/StepValidation'
import AgentVersionInfo from './AgentVersionInfo'
import KubernetesApiConnectionPanel from './KubernetesApiConnectionPanel'
import { ServerHttpsSection } from './ServerHttpsSection'
import { NoteBlock } from './targetFormFields'
import { SSH_LEARNED_FINGERPRINT_HELP, environmentNamesFor, isOpenClawStyle, normalizeStringArray, readEndpoint, runsApps, slugify, type KubernetesAgentEndpoint, type KubernetesApiEndpoint, type OpenClawAuthMode, type SshEndpoint, type TargetSettingsForm } from './detailModel'

export interface SettingsTabProps {
  machine: MachineDto
  form: TargetSettingsForm
  onChange: (patch: Partial<TargetSettingsForm>) => void
  environments: EnvironmentDto[]
  accounts: DeploymentAccountDto[]
  targetTagOptions: string[]
  agentUpgradeData: GenerateKubernetesAgentUpgradeScriptData | null
  agentUpgradeError: string | null
  spaceId: number
  spaceSlug: string
  onMachineSaved: (machine: MachineDto) => void
}

function Pills({ values, empty }: { values: string[]; empty: string }) {
  if (values.length === 0) return <span className="text-[13px] italic text-slate-400">{empty}</span>

  return <div className="flex flex-wrap gap-1.5">{values.map((value) => <span key={value} className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[12.5px] text-slate-700">{value}</span>)}</div>
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <label className="mb-1.5 block text-[13px] font-medium text-slate-700">{children}</label>
}

function joinOr(values: string[], empty: string): string {
  return values.length > 0 ? values.join(', ') : empty
}

function OpenClawAuthFields({ form, onChange, accounts }: Pick<SettingsTabProps, 'form' | 'onChange' | 'accounts'>) {
  const accountOptions = accounts.filter((acc) => acc.accountType === DeploymentAccountType.OpenClawGateway).map((acc) => ({ value: String(acc.id), label: acc.name }))

  return (
    <div className="space-y-4">
      <Radio.Group value={form.authMode} onChange={(event) => onChange({ authMode: event.target.value as OpenClawAuthMode })}>
        <Radio value="account">OpenClaw Account</Radio>
        <Radio value="inline">Inline Token</Radio>
      </Radio.Group>
      {form.authMode === 'account' ? (
        <div>
          <Select value={form.accountId} onChange={(accountId) => onChange({ accountId })} options={accountOptions} className="w-full" placeholder="Select OpenClaw account" optionFilterProp="label" allowClear aria-label="OpenClaw account" />
          <NoteBlock>Only OpenClaw Gateway accounts can be selected.</NoteBlock>
        </div>
      ) : (
        <>
          <div>
            <FieldLabel>Inline Gateway Token *</FieldLabel>
            <Input.Password value={form.gatewayToken} onChange={(event) => onChange({ gatewayToken: event.target.value })} placeholder="Required when setting inline auth. Leave empty to keep existing token." />
            <NoteBlock>Used for <code>/tools/invoke</code> and <code>/v1/chat/completions</code>. Get it: <code>openclaw config get gateway.auth.token</code></NoteBlock>
          </div>
          <div>
            <FieldLabel>Inline Hooks Token (Optional)</FieldLabel>
            <Input.Password value={form.hooksToken} onChange={(event) => onChange({ hooksToken: event.target.value })} placeholder="Leave empty to keep existing token" />
            <NoteBlock>Required only for RunAgent and Wake actions (<code>/hooks/*</code>). Get it: <code>openclaw config get hooks.token</code>; set it: <code>openclaw config set hooks.token &lt;value&gt;</code></NoteBlock>
          </div>
        </>
      )}
    </div>
  )
}

function KubernetesAgentDetails({ endpoint, machine, upgradeData, upgradeError }: { endpoint: KubernetesAgentEndpoint; machine: MachineDto; upgradeData: GenerateKubernetesAgentUpgradeScriptData | null; upgradeError: string | null }) {
  return (
    <div className="space-y-3">
      <AgentVersionInfo agentVersion={machine.agentVersion ?? null} upgradeData={upgradeData} upgradeError={upgradeError} />
      {endpoint.Namespace ? <div><div className="text-[13px] font-medium text-slate-700">Namespace</div><div className="text-[13px] text-slate-600">{endpoint.Namespace}</div></div> : null}
      {endpoint.SubscriptionId ? <div><div className="text-[13px] font-medium text-slate-700">Subscription ID</div><div className="break-all font-mono text-xs text-slate-600">{endpoint.SubscriptionId}</div></div> : null}
    </div>
  )
}

function KubernetesApiSummary({ endpoint }: { endpoint: KubernetesApiEndpoint }) {
  if (!endpoint.ClusterUrl) return <span>Cluster address supplied by the cloud provider, or not configured</span>

  return <span>Connecting to cluster at <strong>{endpoint.ClusterUrl}</strong>{endpoint.ClusterCertificatePath ? ' with a custom certificate' : ''}</span>
}

function ScopeSections({ machine, form, onChange, environments, targetTagOptions, isOpenClaw }: SettingsTabProps & { isOpenClaw: boolean }) {
  const validation = useStepValidationContext()
  const environmentNames = environmentNamesFor(isOpenClaw ? form.environmentIds : machine.environmentIds ?? [], environments)
  const tags = isOpenClaw ? form.targetTags : machine.roles ?? []

  return (
    <>
      <CollapsibleSection sectionId="target-environments" required={isOpenClaw} title="Environments" subtitle={isOpenClaw ? 'Choose at least one environment for this OpenClaw target.' : 'The environments this target is deployed to.'} summary={joinOr(environmentNames, 'No environments')}>
        {isOpenClaw ? (
          <StepField fieldId="target-environments" error={validation.fieldError('target-environments')}>
            <Select mode="multiple" value={form.environmentIds} status={validation.fieldError('target-environments') ? 'error' : undefined} onChange={(values) => onChange({ environmentIds: values.map(Number).filter((v) => Number.isFinite(v) && v > 0) })} options={environments.map((env) => ({ value: env.id, label: env.name }))} className="w-full" placeholder="Select environments" optionFilterProp="label" aria-label="Environments" />
          </StepField>
        ) : <Pills values={environmentNames} empty="No environments assigned" />}
      </CollapsibleSection>

      <CollapsibleSection sectionId="target-tags" required={isOpenClaw} title="Target Tags" subtitle={isOpenClaw ? 'At least one target tag is required.' : 'Deployment and runbook steps pick targets by these tags.'} summary={joinOr(tags, 'No target tags')}>
        {isOpenClaw ? (
          <StepField fieldId="target-tags" error={validation.fieldError('target-tags')}>
            <Select mode="tags" value={form.targetTags} status={validation.fieldError('target-tags') ? 'error' : undefined} onChange={(values) => onChange({ targetTags: normalizeStringArray(values) })} options={targetTagOptions.map((tag) => ({ value: tag, label: tag }))} className="w-full" placeholder="Add target tags" tokenSeparators={[',']} aria-label="Target tags" />
          </StepField>
        ) : <Pills values={tags} empty="No target tags" />}
      </CollapsibleSection>
    </>
  )
}

function sshFingerprintSummary(endpoint: SshEndpoint) {
  if (endpoint.Fingerprint) return 'Enforced (fingerprint entered)'
  return endpoint.LearnedFingerprint ? 'Learned on first connection' : 'Will be learned on first connection'
}

function SshHostKeyDetails({ endpoint }: { endpoint: SshEndpoint }) {
  if (endpoint.Fingerprint) return <div><div className="text-[13px] font-medium text-slate-700">Fingerprint</div><div className="break-all font-mono text-xs text-slate-600">{endpoint.Fingerprint}</div></div>
  if (!endpoint.LearnedFingerprint) return <span className="text-[13px] text-slate-500">No fingerprint entered. Squid learns the host key on the first connection.</span>

  return (
    <div data-testid="ssh-learned-fingerprint" className="space-y-1">
      <div className="text-[13px] font-medium text-slate-700">Learned fingerprint</div>
      <div className="break-all font-mono text-xs text-slate-600">{endpoint.LearnedFingerprint}</div>
      <div className="text-[13px] text-slate-500">{SSH_LEARNED_FINGERPRINT_HELP}</div>
    </div>
  )
}

function CommunicationSections(props: SettingsTabProps & { isOpenClaw: boolean }) {
  const { machine, form, onChange, accounts, isOpenClaw } = props
  const validation = useStepValidationContext()
  const endpoint = readEndpoint(machine)
  const style = endpoint?.CommunicationStyle
  const accountId = style === 'KubernetesApi' ? (endpoint as KubernetesApiEndpoint).ResourceReferences?.find((ref) => ref.Type === 1)?.ResourceId : undefined
  const account = accountId ? accounts.find((acc) => acc.id === accountId) ?? null : null

  return (
    <>
      {isOpenClaw || style !== 'KubernetesApi' ? (
        <CollapsibleSection sectionId="target-auth" required={isOpenClaw} title="Authentication" subtitle="How Squid authenticates with this target." summary={isOpenClaw ? (form.authMode === 'account' ? 'OpenClaw Account' : 'Inline Token') : (account?.name ?? 'No account')}>
          {isOpenClaw ? (
            <StepField fieldId="target-auth" error={validation.fieldError('target-auth')}>
              <OpenClawAuthFields form={form} onChange={onChange} accounts={accounts} />
            </StepField>
          ) : <span className="text-[13px] italic text-slate-400">No authentication account configured</span>}
        </CollapsibleSection>
      ) : null}

      {isOpenClaw ? (
        <CollapsibleSection sectionId="target-url" required title="OpenClaw Details" subtitle="Use an absolute URL including port." summary={form.baseUrl || 'Not configured'}>
          <StepField fieldId="target-url" error={validation.fieldError('target-url')}>
            <Input value={form.baseUrl} status={validation.fieldError('target-url') ? 'error' : undefined} onChange={(event) => onChange({ baseUrl: event.target.value })} placeholder="https://claw.example.com:18789" aria-label="OpenClaw URL" />
          </StepField>
        </CollapsibleSection>
      ) : null}

      {style === 'KubernetesApi' ? (
        <CollapsibleSection title="Kubernetes Connection" subtitle="Authentication, cluster details and proxy, with a connection test." summary={<KubernetesApiSummary endpoint={endpoint as KubernetesApiEndpoint} />} fullWidth>
          <KubernetesApiConnectionPanel machine={machine} accounts={accounts} spaceId={props.spaceId} spaceSlug={props.spaceSlug} onSaved={props.onMachineSaved} />
        </CollapsibleSection>
      ) : null}

      {style === 'KubernetesAgent' ? (
        <CollapsibleSection title="Kubernetes Agent Details" subtitle="The agent's version, namespace and subscription." summary={(endpoint as KubernetesAgentEndpoint).Namespace ? <span>Namespace <strong>{(endpoint as KubernetesAgentEndpoint).Namespace}</strong></span> : 'Not configured'}>
          <KubernetesAgentDetails endpoint={endpoint as KubernetesAgentEndpoint} machine={machine} upgradeData={props.agentUpgradeData} upgradeError={props.agentUpgradeError} />
        </CollapsibleSection>
      ) : null}

      {style === 'Ssh' ? (
        <CollapsibleSection title="SSH Host Key" subtitle="The host fingerprint Squid checks on every connection." summary={sshFingerprintSummary(endpoint as SshEndpoint)}>
          <SshHostKeyDetails endpoint={endpoint as SshEndpoint} />
        </CollapsibleSection>
      ) : null}

      <CollapsibleSection title="Container Options" subtitle="Docker run options for container creation." summary="None (default)">
        <span className="text-[13px] text-slate-500">No container options configured.</span>
      </CollapsibleSection>
    </>
  )
}

// Unified grouped settings cards matching Accounts, Lifecycles, and Step Editors.
export default function SettingsTab(props: SettingsTabProps) {
  const { form, onChange } = props
  const validation = useStepValidationContext()
  const isOpenClaw = isOpenClawStyle(readEndpoint(props.machine)?.CommunicationStyle)
  const slug = slugify(form.name)

  return (
    <div className="space-y-4">
      <SectionGroup title="General" description="Identity and availability">
        <CollapsibleSection sectionId="target-name" required title="Display Name" subtitle="A short, memorable, unique name for this deployment target." summary={<span>{form.name} <span className="text-slate-400">{slug}</span></span>}>
          <StepField fieldId="target-name" error={validation.fieldError('target-name')}>
            <Input value={form.name} status={validation.fieldError('target-name') ? 'error' : undefined} onChange={(event) => onChange({ name: event.target.value })} aria-label="Name" />
          </StepField>
          <NoteBlock>Slug: {slug}</NoteBlock>
        </CollapsibleSection>

        <CollapsibleSection title="Enabled" subtitle="Disabled targets are skipped by deployments and health checks." summary={form.enabled ? 'Yes (default)' : 'No'}>
          <label className="flex items-center gap-3 text-[13px] text-slate-700"><Switch checked={form.enabled} onChange={(enabled) => onChange({ enabled })} />{form.enabled ? 'Enabled' : 'Disabled'}</label>
        </CollapsibleSection>
      </SectionGroup>

      <SectionGroup title="Deployment" description="Environment and tag scoping">
        <ScopeSections {...props} isOpenClaw={isOpenClaw} />
      </SectionGroup>

      <SectionGroup title="Communication" description="Authentication and endpoint connectivity">
        <CommunicationSections {...props} isOpenClaw={isOpenClaw} />
      </SectionGroup>

      {runsApps(readEndpoint(props.machine)?.CommunicationStyle) ? <ServerHttpsSection key={props.machine.id} machineId={props.machine.id} machineName={props.machine.name} /> : null}
    </div>
  )
}
