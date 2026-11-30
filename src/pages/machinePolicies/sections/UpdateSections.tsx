import React, { useEffect, useState } from 'react'
import { Select } from 'antd'
import { getDeploymentAccounts } from 'pages/apis/deploymentAccount'
import { SectionGroup } from 'pages/project-detail/step-editors/shared/SectionGroup'
import { Empty } from 'pages/project-detail/step-editors/shared/Summary'
import { CALAMARI_OPTIONS, KUBERNETES_UPDATE_OPTIONS, POLICY_DEFAULTS, TENTACLE_UPDATE_OPTIONS, optionLabel } from '../machinePolicyModel'
import { PolicySection, RadioOptions, SummaryValue, type PolicySectionProps } from './sectionKit'

const DEFAULT_UPDATES = POLICY_DEFAULTS.machineUpdatePolicy
const USERNAME_PASSWORD_ACCOUNT_TYPE = 1

interface AccountOption {
  value: number
  label: string
}

// Only Username/Password accounts can authenticate Tentacle updates.
function useUsernamePasswordAccounts(spaceId: number): AccountOption[] {
  const [accounts, setAccounts] = useState<AccountOption[]>([])

  useEffect(() => {
    let mounted = true

    getDeploymentAccounts({ pageSize: 1000, spaceId })
      .then((response) => {
        if (mounted) setAccounts((response.deploymentAccounts ?? []).filter((account) => account.accountType === USERNAME_PASSWORD_ACCOUNT_TYPE).map((account) => ({ value: account.id, label: account.name })))
      })
      .catch(() => undefined)

    return () => { mounted = false }
  }, [spaceId])

  return accounts
}

// Calamari, Tentacle and Kubernetes agent update behaviour.
export function UpdateSections({ draft, patch }: PolicySectionProps) {
  const updates = draft.machineUpdatePolicy
  const accounts = useUsernamePasswordAccounts(draft.spaceId)
  const accountName = accounts.find((account) => account.value === updates.tentacleUpdateAccountId)?.label ?? (updates.tentacleUpdateAccountId != null ? `Account ${updates.tentacleUpdateAccountId}` : null)

  return (
    <SectionGroup title="Machine Updates">
      <PolicySection title="Calamari" subtitle="When to update Calamari on targets." summary={<SummaryValue text={optionLabel(CALAMARI_OPTIONS, updates.calamariUpdateBehavior)} isDefault={updates.calamariUpdateBehavior === DEFAULT_UPDATES.calamariUpdateBehavior} />}>
        <RadioOptions value={updates.calamariUpdateBehavior} options={CALAMARI_OPTIONS} onChange={(calamariUpdateBehavior) => patch('machineUpdatePolicy', { calamariUpdateBehavior })} />
      </PolicySection>

      <PolicySection title="Tentacle" subtitle="How Tentacle gets updated." summary={<SummaryValue text={optionLabel(TENTACLE_UPDATE_OPTIONS, updates.tentacleUpdateBehavior)} isDefault={updates.tentacleUpdateBehavior === DEFAULT_UPDATES.tentacleUpdateBehavior} />}>
        <RadioOptions value={updates.tentacleUpdateBehavior} options={TENTACLE_UPDATE_OPTIONS} onChange={(tentacleUpdateBehavior) => patch('machineUpdatePolicy', { tentacleUpdateBehavior })} />
      </PolicySection>

      <PolicySection title="Tentacle Update Account" subtitle="Optional. The Username/Password account used to update Tentacle." summary={accountName ? <SummaryValue text={accountName} isDefault={false} /> : <Empty>None (default)</Empty>}>
        <Select className="w-full max-w-[360px]" allowClear showSearch optionFilterProp="label" placeholder="No account" value={updates.tentacleUpdateAccountId ?? undefined} options={accounts} notFoundContent="No Username/Password accounts" aria-label="Tentacle update account" onChange={(value?: number) => patch('machineUpdatePolicy', { tentacleUpdateAccountId: value ?? null })} />
      </PolicySection>

      <PolicySection title="Kubernetes Agent" subtitle="How the Kubernetes agent gets updated." summary={<SummaryValue text={optionLabel(KUBERNETES_UPDATE_OPTIONS, updates.kubernetesAgentUpdateBehavior)} isDefault={updates.kubernetesAgentUpdateBehavior === DEFAULT_UPDATES.kubernetesAgentUpdateBehavior} />}>
        <RadioOptions value={updates.kubernetesAgentUpdateBehavior} options={KUBERNETES_UPDATE_OPTIONS} onChange={(kubernetesAgentUpdateBehavior) => patch('machineUpdatePolicy', { kubernetesAgentUpdateBehavior })} />
      </PolicySection>
    </SectionGroup>
  )
}
