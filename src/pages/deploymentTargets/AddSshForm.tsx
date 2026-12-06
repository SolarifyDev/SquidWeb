import React, { useState } from 'react'
import { message } from 'antd'
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { DeploymentAccountType } from 'pages/apis/deploymentAccount'
import { EndpointResourceType, registerSshConnection, type RegisterSshConnectionCommand } from 'pages/apis/machine'
import { ActionButton, ExpandableFormCard, FormField, NoteBlock, SectionHeading, SelectField } from './targetFormFields'
import { AddFormFrame, TargetBasicsSections, useSectionToggles } from './AddTargetFormParts'
import { SSH_FINGERPRINT_HELP, SSH_FINGERPRINT_PLACEHOLDER } from './detailModel'
import { basicsProblem,parsePort, parsePositiveId, type AddTargetFormProps } from './addTargetModel'
import { useDeploymentAccountOptions, useEnvironmentOptions, useTargetTagOptions } from './useTargetFormOptions'

interface SshDraft {
  host: string
  portText: string
  fingerprint: string
  remoteWorkingDirectory: string
  accountId?: string
}

const SSH_ACCOUNT_TYPES: number[] = [DeploymentAccountType.SshKeyPair, DeploymentAccountType.UsernamePassword]

// The connection part of the command, or the first thing that is missing.
function sshConnection(draft: SshDraft): Omit<RegisterSshConnectionCommand, 'machineName' | 'spaceId' | 'roles' | 'environmentIds'> | string {
  if (!draft.host.trim()) return 'Please enter the SSH host'

  const port = parsePort(draft.portText)
  if (!port) return 'Please enter a valid SSH port (1-65535)'

  const accountId = parsePositiveId(draft.accountId)
  if (!accountId) return 'Please select an SSH account'

  return { host: draft.host.trim(), port, fingerprint: draft.fingerprint.trim(), remoteWorkingDirectory: draft.remoteWorkingDirectory.trim(), resourceReferences: [{ type: EndpointResourceType.AuthenticationAccount, resourceId: accountId }] }
}

function sshSummary(draft: SshDraft): string | undefined {
  return draft.host.trim() ? `${draft.host.trim()}:${draft.portText || '22'}` : undefined
}

export default function AddSshForm({ spaceId, spaceSlug, onCancel, onCreated }: AddTargetFormProps) {
  const toggles = useSectionToggles({ displayName: true, environments: true, targetTags: true, authentication: true, sshDetails: true })
  const environments = useEnvironmentOptions(spaceId)
  const tagOptions = useTargetTagOptions(spaceId)
  const accounts = useDeploymentAccountOptions(spaceId)

  const [name, setName] = useState('')
  const [environmentIds, setEnvironmentIds] = useState<number[]>([])
  const [tags, setTags] = useState<string[]>([])
  const [draft, setDraft] = useState<SshDraft>({ host: '', portText: '22', fingerprint: '', remoteWorkingDirectory: '' })
  const [saving, setSaving] = useState(false)

  const set = (patch: Partial<SshDraft>) => setDraft((prev) => ({ ...prev, ...patch }))
  const accountOptions = accounts.options.filter((account) => SSH_ACCOUNT_TYPES.includes(account.accountType))

  const buildCommand = (): RegisterSshConnectionCommand | string => {
    const problem = basicsProblem(name, environmentIds.length, tags.length)
    if (problem) return problem

    const connection = sshConnection(draft)
    return typeof connection === 'string' ? connection : { machineName: name.trim(), spaceId, roles: tags, environmentIds, ...connection }
  }

  const save = async () => {
    const command = buildCommand()
    if (typeof command === 'string') { message.warning(command); return }

    setSaving(true)
    try {
      const result = await registerSshConnection(command)
      message.success('SSH target added')
      onCreated(result?.machineId)
    } catch {
      message.error('Failed to register SSH target')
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
    <AddFormFrame title="Add SSH Connection" toggles={toggles} footer={footer}>
      <TargetBasicsSections toggles={toggles} name={name} onName={setName} environments={environmentIds} onEnvironments={setEnvironmentIds} environmentOptions={environments.byId} loadingEnvironments={environments.loading} tags={tags} setTags={setTags} tagOptions={tagOptions} />

      <SectionHeading>Communication</SectionHeading>

      <ExpandableFormCard title="Authentication" subtitle="Choose an SSH account for this deployment target." summary={accountOptions.find((account) => account.value === draft.accountId)?.label} expanded={toggles.expanded.authentication} onToggle={() => toggles.toggle('authentication')}>
        <div className="mb-5">
          <div className="flex items-end gap-2">
            <div className="flex-1"><SelectField label="Select SSH account" placeholder="Select an SSH account" value={draft.accountId} onChange={(accountId) => set({ accountId })} options={accountOptions} loading={accounts.loading} /></div>
            <div className="flex items-center gap-1 pb-5">
              <button type="button" className="sq-btn sq-btn-icon" aria-label="Refresh SSH accounts" onClick={() => { void accounts.reload() }}><ReloadOutlined /></button>
              <button type="button" className="sq-btn sq-btn-icon" aria-label="Add SSH account" onClick={() => window.open(`/${spaceSlug}/infrastructure/accounts/create?accountType=2`, '_blank', 'noopener,noreferrer')}><PlusOutlined /></button>
            </div>
          </div>
          <NoteBlock>Only Username/Password and SSH Key Pair accounts can be selected.</NoteBlock>
        </div>
      </ExpandableFormCard>

      <ExpandableFormCard title="SSH Details" subtitle="Configure host and endpoint details for this SSH target." summary={sshSummary(draft)} expanded={toggles.expanded.sshDetails} onToggle={() => toggles.toggle('sshDetails')}>
        <FormField label="Host" value={draft.host} onChange={(host) => set({ host })} placeholder="10.0.0.1 or server.example.com" />
        <FormField label="Port" value={draft.portText} onChange={(portText) => set({ portText })} placeholder="22" />
        <FormField label="Fingerprint" value={draft.fingerprint} onChange={(fingerprint) => set({ fingerprint })} placeholder={SSH_FINGERPRINT_PLACEHOLDER} helper={SSH_FINGERPRINT_HELP} />
        <FormField label="Remote Working Directory" value={draft.remoteWorkingDirectory} onChange={(remoteWorkingDirectory) => set({ remoteWorkingDirectory })} placeholder="/tmp" helper="Optional. Leave empty to use /tmp and append squid-{serverTaskId} automatically." />
      </ExpandableFormCard>
    </AddFormFrame>
  )
}
