import React, { useState } from 'react'
import { Input, Radio, message } from 'antd'
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { DeploymentAccountType } from 'pages/apis/deploymentAccount'
import { EndpointResourceType, registerOpenClaw, type RegisterOpenClawCommand } from 'pages/apis/machine'
import { ActionButton, ExpandableFormCard, FormField, NoteBlock, SectionHeading, SelectField } from './targetFormFields'
import { AddFormFrame, TargetBasicsSections, useSectionToggles } from './AddTargetFormParts'
import { basicsProblem, parsePositiveId } from './addTargetModel'
import { useDeploymentAccountOptions, useEnvironmentOptions, useTargetTagOptions } from './useTargetFormOptions'
import type { AddTargetFormProps } from './addTargetModel'

type OpenClawAuthMode = 'account' | 'inline'

interface OpenClawDraft {
  baseUrl: string
  authMode: OpenClawAuthMode
  accountId?: string
  gatewayToken: string
  hooksToken: string
}

type Auth = Pick<RegisterOpenClawCommand, 'resourceReferences' | 'inlineGatewayToken' | 'inlineHooksToken'>

// Account mode sends the account reference; inline mode sends the gateway token (and the hooks token when given).
function openClawAuth(draft: OpenClawDraft): Auth | string {
  if (draft.authMode === 'account') {
    const accountId = parsePositiveId(draft.accountId)
    return accountId ? { resourceReferences: [{ type: EndpointResourceType.AuthenticationAccount, resourceId: accountId }] } : 'Please select an OpenClaw account'
  }

  const gatewayToken = draft.gatewayToken.trim()
  const hooksToken = draft.hooksToken.trim()
  if (!gatewayToken) return 'Please provide an inline gateway token'

  return { inlineGatewayToken: gatewayToken, ...(hooksToken ? { inlineHooksToken: hooksToken } : {}) }
}

function InlineTokenFields({ draft, set }: { draft: OpenClawDraft; set: (patch: Partial<OpenClawDraft>) => void }) {
  return (
    <>
      <div className="mb-5">
        <label className="block text-[13px] font-medium text-slate-700 mb-1.5">Inline Gateway Token *</label>
        <Input.Password placeholder="dev-gw-token" value={draft.gatewayToken} onChange={(event) => set({ gatewayToken: event.target.value })} />
        <NoteBlock>Required. Used for <code>/tools/invoke</code> and <code>/v1/chat/completions</code>. Get it: <code>openclaw config get gateway.auth.token</code></NoteBlock>
      </div>
      <div className="mb-5">
        <label className="block text-[13px] font-medium text-slate-700 mb-1.5">Inline Hooks Token (Optional)</label>
        <Input.Password placeholder="dev-hooks-token" value={draft.hooksToken} onChange={(event) => set({ hooksToken: event.target.value })} />
        <NoteBlock>Required only for RunAgent and Wake actions — OpenClaw uses a separate token for <code>/hooks/*</code> endpoints. Get it: <code>openclaw config get hooks.token</code>; set it: <code>openclaw config set hooks.token &lt;value&gt;</code></NoteBlock>
      </div>
      <NoteBlock>Account tokens take precedence over inline tokens when both are provided.</NoteBlock>
    </>
  )
}

function AccountPicker({ value, onChange, spaceSlug, accounts }: { value?: string; onChange: (id: string) => void; spaceSlug: string; accounts: ReturnType<typeof useDeploymentAccountOptions> }) {
  const options = accounts.options.filter((account) => account.accountType === DeploymentAccountType.OpenClawGateway)

  return (
    <div className="mb-5">
      <div className="flex items-end gap-2">
        <div className="flex-1"><SelectField label="Select OpenClaw account" placeholder="Select an OpenClaw account" value={value} onChange={onChange} options={options} loading={accounts.loading} /></div>
        <div className="flex items-center gap-1 pb-5">
          <button type="button" className="sq-btn sq-btn-icon" aria-label="Refresh OpenClaw accounts" onClick={() => { void accounts.reload() }}><ReloadOutlined /></button>
          <button type="button" className="sq-btn sq-btn-icon" aria-label="Add OpenClaw account" onClick={() => window.open(`/${spaceSlug}/infrastructure/accounts/create?accountType=12`, '_blank', 'noopener,noreferrer')}><PlusOutlined /></button>
        </div>
      </div>
      <NoteBlock>Only OpenClaw Gateway accounts can be selected.</NoteBlock>
    </div>
  )
}

export default function AddOpenClawForm({ spaceId, spaceSlug, onCancel, onCreated }: AddTargetFormProps) {
  const toggles = useSectionToggles({ displayName: true, environments: true, targetTags: true, authentication: true, openClawDetails: true })
  const environments = useEnvironmentOptions(spaceId)
  const tagOptions = useTargetTagOptions(spaceId)
  const accounts = useDeploymentAccountOptions(spaceId)

  const [name, setName] = useState('')
  const [environmentIds, setEnvironmentIds] = useState<number[]>([])
  const [tags, setTags] = useState<string[]>([])
  const [draft, setDraft] = useState<OpenClawDraft>({ baseUrl: '', authMode: 'account', gatewayToken: '', hooksToken: '' })
  const [saving, setSaving] = useState(false)

  const set = (patch: Partial<OpenClawDraft>) => setDraft((prev) => ({ ...prev, ...patch }))

  // Switching mode clears the other mode's values, so a hidden token or account is never sent.
  const setAuthMode = (authMode: OpenClawAuthMode) => set(authMode === 'account' ? { authMode, gatewayToken: '', hooksToken: '' } : { authMode, accountId: undefined })

  const buildCommand = (): RegisterOpenClawCommand | string => {
    const problem = basicsProblem(name, environmentIds.length, tags.length) ?? (draft.baseUrl.trim() ? null : 'Please enter the OpenClaw URL')
    if (problem) return problem

    const auth = openClawAuth(draft)
    if (typeof auth === 'string') return auth

    return { machineName: name.trim(), spaceId, roles: tags, environmentIds, baseUrl: draft.baseUrl.trim(), ...auth }
  }

  const save = async () => {
    const command = buildCommand()
    if (typeof command === 'string') { message.warning(command); return }

    setSaving(true)
    try {
      const result = await registerOpenClaw(command)
      message.success('OpenClaw target added')
      onCreated(result?.machineId)
    } catch {
      message.error('Failed to register OpenClaw target')
    } finally {
      setSaving(false)
    }
  }

  const footer = (
    <>
      <ActionButton onClick={onCancel}>Cancel</ActionButton>
      <ActionButton variant="primary" busy={saving} busyLabel="Saving…" onClick={() => { void save() }}>Save</ActionButton>
    </>
  )

  return (
    <AddFormFrame title="Add OpenClaw Target" toggles={toggles} footer={footer}>
      <TargetBasicsSections toggles={toggles} name={name} onName={setName} environments={environmentIds} onEnvironments={setEnvironmentIds} environmentOptions={environments.byId} loadingEnvironments={environments.loading} tags={tags} setTags={setTags} tagOptions={tagOptions} />

      <SectionHeading>Communication</SectionHeading>

      <ExpandableFormCard title="Authentication" subtitle="Choose authentication via OpenClaw account or inline token." summary={draft.authMode === 'account' ? 'OpenClaw account' : 'Inline token'} expanded={toggles.expanded.authentication} onToggle={() => toggles.toggle('authentication')}>
        <div className="mb-5">
          <label className="block text-[13px] font-medium text-slate-700 mb-1.5">Authentication mode</label>
          <Radio.Group value={draft.authMode} onChange={(event) => setAuthMode(event.target.value as OpenClawAuthMode)}>
            <Radio value="account">OpenClaw Account</Radio>
            <Radio value="inline">Inline Token</Radio>
          </Radio.Group>
        </div>
        {draft.authMode === 'account' ? <AccountPicker value={draft.accountId} onChange={(accountId) => set({ accountId })} spaceSlug={spaceSlug} accounts={accounts} /> : <InlineTokenFields draft={draft} set={set} />}
      </ExpandableFormCard>

      <ExpandableFormCard title="OpenClaw Details" subtitle="Enter endpoint settings for this OpenClaw target." summary={draft.baseUrl.trim() || undefined} expanded={toggles.expanded.openClawDetails} onToggle={() => toggles.toggle('openClawDetails')}>
        <FormField label="OpenClaw URL" value={draft.baseUrl} onChange={(baseUrl) => set({ baseUrl })} placeholder="https://claw.example.com:18789" helper="Use an absolute URL including port." />
      </ExpandableFormCard>
    </AddFormFrame>
  )
}
