import React from 'react'
import { Button, Checkbox, Radio } from 'antd'
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { KubernetesApiProviderType } from 'pages/apis/machine'
import { fieldErrorFor, type ApiFieldError } from 'utils/apiErrors'
import { ExpandableFormCard, FieldError, FormField, NoteBlock, SelectField } from './targetFormFields'
import {
  ACCOUNT_TYPES_BY_AUTH,
  KUBERNETES_API_AUTH_OPTIONS,
  changeAuthType,
  changeClusterCertificate,
  inferEksRegion,
  needsClusterUrl,
  providerTypeFor,
  type KubernetesApiAuthType,
  type KubernetesApiConnectionState,
} from './kubernetesApiConnection'

export type KubernetesApiConnectionSection = 'authentication' | 'kubernetesDetails' | 'proxy'

interface KubernetesApiConnectionFormProps {
  value: KubernetesApiConnectionState
  onChange: (next: KubernetesApiConnectionState) => void
  accounts: { value: string; label: string; accountType: number }[]
  certificates: { value: string; label: string }[]
  loadingAccounts?: boolean
  loadingCertificates?: boolean
  onRefreshAccounts?: () => void
  onRefreshCertificates?: () => void
  /** Local and server validation failures, by the server's field path (ClusterUrl, ProviderConfig.ClusterName, Proxy.Port, …). */
  fieldErrors: ApiFieldError[]
  expanded: Record<KubernetesApiConnectionSection, boolean>
  onToggle: (section: KubernetesApiConnectionSection) => void
  spaceSlug: string
}

const ACCOUNT_PLACEHOLDERS: Partial<Record<KubernetesApiAuthType, string>> = {
  usernamepassword: 'Select a username/password account',
  token: 'Select a token account',
  azureserviceprincipal: 'Select an Azure service principal account',
  azureoidc: 'Select an Azure OIDC account',
  awsaccount: 'Select an AWS account',
  awsoidc: 'Select an AWS OIDC account',
  googlecloud: 'Select a Google Cloud account',
}

/**
 * How Squid reaches a cluster through its API: authentication (account, certificate or the pod's service account), the
 * cloud provider's cluster settings (EKS / AKS / GKE), the cluster address and an optional proxy. Used by both the add
 * dialog and the target's edit page, so the two can never drift apart.
 */
export default function KubernetesApiConnectionForm({ value, onChange, accounts, certificates, loadingAccounts, loadingCertificates, onRefreshAccounts, onRefreshCertificates, fieldErrors, expanded, onToggle, spaceSlug }: KubernetesApiConnectionFormProps) {
  const set = (patch: Partial<KubernetesApiConnectionState>) => onChange({ ...value, ...patch })
  const errorFor = (...fields: string[]) => fieldErrorFor(fieldErrors, ...fields)
  const authType = value.authType
  const provider = providerTypeFor(authType)
  const accountTypes = authType ? ACCOUNT_TYPES_BY_AUTH[authType] : undefined
  const accountOptions = accounts.filter((account) => accountTypes?.includes(account.accountType)).map(({ value: id, label }) => ({ value: id, label }))
  const showsAccount = !!accountTypes && !(authType === 'awsaccount' && value.awsUseInstanceRole)
  const inferredRegion = inferEksRegion(value.clusterUrl)
  const withClusterUrl = needsClusterUrl(authType)

  const accountSelect = showsAccount && (
    <div className="mb-5">
      <div className="flex items-end gap-3">
        <div className="flex-1">
          <SelectField
            label="Select account"
            placeholder={ACCOUNT_PLACEHOLDERS[authType!]}
            value={value.accountId}
            onChange={(accountId) => set({ accountId })}
            options={accountOptions}
            loading={loadingAccounts}
            error={errorFor('ResourceReferences')}
          />
        </div>
        {onRefreshAccounts && (
          <div className="flex items-center gap-1 pb-5">
            <Button icon={<ReloadOutlined />} aria-label="Refresh accounts" loading={loadingAccounts} onClick={onRefreshAccounts} />
            <Button
              icon={<PlusOutlined />}
              aria-label="Add account"
              onClick={() => window.open(`/${spaceSlug}/infrastructure/accounts/create?accountType=${accountTypes![0]}`, '_blank', 'noopener,noreferrer')}
            />
          </div>
        )}
      </div>
    </div>
  )

  return (
    <>
      <ExpandableFormCard
        title="Authentication"
        subtitle="Select the account or certificate that identifies the Kubernetes user."
        expanded={expanded.authentication}
        onToggle={() => onToggle('authentication')}
      >
        <SelectField
          label="Select an authentication type"
          placeholder="Select an authentication type"
          value={authType}
          onChange={(next) => onChange(changeAuthType(value, next as KubernetesApiAuthType))}
          options={KUBERNETES_API_AUTH_OPTIONS}
          error={errorFor('AuthenticationType', 'ProviderType')}
        />

        {authType === 'awsaccount' && (
          <div className="mb-5">
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Execute using the AWS service role for an EC2 instance</label>
            <Radio.Group value={value.awsUseInstanceRole ? 'yes' : 'no'} onChange={(event) => set({ awsUseInstanceRole: event.target.value === 'yes', accountId: undefined })}>
              <Radio value="yes">Yes</Radio>
              <Radio value="no">No</Radio>
            </Radio.Group>
          </div>
        )}

        {accountSelect}

        {authType === 'certificate' && (
          <SelectField
            label="Select certificate"
            placeholder="Select a client certificate"
            value={value.clientCertificateId}
            onChange={(clientCertificateId) => set({ clientCertificateId })}
            options={certificates}
            loading={loadingCertificates}
            error={errorFor('ResourceReferences')}
          />
        )}

        {authType === 'podserviceaccount' && (
          <NoteBlock>
            Squid authenticates with the service account of the pod it runs in (the token and CA mounted at
            <code> /var/run/secrets/kubernetes.io/serviceaccount</code>). No account is needed.
          </NoteBlock>
        )}

        {provider === KubernetesApiProviderType.AwsEks && (
          <>
            <div className="mb-5">
              <label className="block text-sm font-medium text-gray-700 mb-1.5">Assume a different AWS service role</label>
              <Radio.Group value={value.awsAssumeRole ? 'yes' : 'no'} onChange={(event) => set({ awsAssumeRole: event.target.value === 'yes' })}>
                <Radio value="yes">Yes</Radio>
                <Radio value="no">No</Radio>
              </Radio.Group>
            </div>

            {value.awsAssumeRole && (
              <>
                <FormField label="AWS service role ARN" placeholder="arn:aws:iam::123456789012:role/MyRole" value={value.awsAssumeRoleArn} onChange={(awsAssumeRoleArn) => set({ awsAssumeRoleArn })} error={errorFor('ProviderConfig.AssumeRoleArn')} />
                <FormField label="Assume role session duration (seconds)" placeholder="3600" value={value.awsAssumeRoleSessionDuration} onChange={(awsAssumeRoleSessionDuration) => set({ awsAssumeRoleSessionDuration })} error={errorFor('ProviderConfig.AssumeRoleSessionDuration')} />
                <FormField label="Assume role external ID" placeholder="optional-external-id" value={value.awsAssumeRoleExternalId} onChange={(awsAssumeRoleExternalId) => set({ awsAssumeRoleExternalId })} error={errorFor('ProviderConfig.AssumeRoleExternalId')} />
              </>
            )}

            <FormField label="EKS cluster name" value={value.eksClusterName} onChange={(eksClusterName) => set({ eksClusterName })} error={errorFor('ProviderConfig.ClusterName')} />
            <FormField
              label="AWS region"
              placeholder={inferredRegion ?? 'us-west-2'}
              value={value.awsRegion}
              onChange={(awsRegion) => set({ awsRegion })}
              error={errorFor('ProviderConfig.Region')}
              helper={inferredRegion
                ? <>Optional: leave blank to use <strong>{inferredRegion}</strong>, read from the cluster URL.</>
                : 'Required unless the cluster URL is the cluster\'s *.eks.amazonaws.com address, which names the region.'}
            />
          </>
        )}

        {provider === KubernetesApiProviderType.AzureAks && (
          <>
            <FormField label="AKS cluster name" value={value.aksClusterName} onChange={(aksClusterName) => set({ aksClusterName })} error={errorFor('ProviderConfig.ClusterName')} />
            <FormField label="AKS resource group name" value={value.aksResourceGroup} onChange={(aksResourceGroup) => set({ aksResourceGroup })} error={errorFor('ProviderConfig.ResourceGroup')} />
            <div className="mb-5">
              <Checkbox checked={value.aksUseAdminCredentials} onChange={(event) => set({ aksUseAdminCredentials: event.target.checked })}>
                <span className="text-base text-gray-700">Login with administrator credentials.</span>
              </Checkbox>
              <NoteBlock>
                Passes the <code>--admin</code> flag to <code>az aks get-credentials</code>. Useful for AKS clusters with Azure Active Directory integration.
              </NoteBlock>
            </div>
          </>
        )}

        {provider === KubernetesApiProviderType.GcpGke && (
          <>
            <FormField label="GKE cluster name" value={value.gkeClusterName} onChange={(gkeClusterName) => set({ gkeClusterName })} error={errorFor('ProviderConfig.ClusterName')} />
            <FormField label="Google Cloud project" value={value.gkeProject} onChange={(gkeProject) => set({ gkeProject })} error={errorFor('ProviderConfig.Project')} />
            <FormField label="Zone" placeholder="us-central1-a" helper="For a zonal cluster." value={value.gkeZone} onChange={(gkeZone) => set({ gkeZone })} error={errorFor('ProviderConfig.Zone')} />
            <FormField label="Region" placeholder="us-central1" helper="For a regional cluster." value={value.gkeRegion} onChange={(gkeRegion) => set({ gkeRegion })} error={errorFor('ProviderConfig.Region')} />
            <div className="mb-5">
              <Checkbox checked={value.gkeUseClusterInternalIp} onChange={(event) => set({ gkeUseClusterInternalIp: event.target.checked })}>
                <span className="text-base text-gray-700">Use the cluster&apos;s internal IP address</span>
              </Checkbox>
            </div>
          </>
        )}
      </ExpandableFormCard>

      <ExpandableFormCard
        title="Kubernetes Details"
        subtitle={withClusterUrl ? 'Enter the Kubernetes cluster details.' : 'Set the default namespace for Kubernetes operations.'}
        expanded={expanded.kubernetesDetails}
        onToggle={() => onToggle('kubernetesDetails')}
      >
        {withClusterUrl ? (
          <>
            <FormField
              label="Kubernetes cluster URL"
              value={value.clusterUrl}
              onChange={(clusterUrl) => set({ clusterUrl })}
              error={errorFor('ClusterUrl')}
              helper={<>Must be an absolute URL. e.g. <em>https://kubernetes.example.com</em></>}
            />

            <div className="mt-4 mb-5">
              <div className="flex items-end gap-3">
                <div className="flex-1">
                  <SelectField
                    label="Select cluster certificate"
                    placeholder="Select certificate"
                    value={value.clusterCertificateId}
                    onChange={(id) => onChange(changeClusterCertificate(value, id))}
                    options={certificates}
                    loading={loadingCertificates}
                  />
                </div>
                <div className="flex items-center gap-1 pb-5">
                  {value.clusterCertificateId && <Button onClick={() => onChange(changeClusterCertificate(value, undefined))}>Remove</Button>}
                  {onRefreshCertificates && <Button icon={<ReloadOutlined />} aria-label="Refresh certificates" loading={loadingCertificates} onClick={onRefreshCertificates} />}
                </div>
              </div>
              <NoteBlock>The optional cluster certificate authority.</NoteBlock>
            </div>

            <div className="mb-4">
              <Checkbox checked={value.skipTlsVerification} onChange={(event) => set({ skipTlsVerification: event.target.checked })}>
                <span className="text-base text-gray-700">Skip TLS verification</span>
              </Checkbox>
              <NoteBlock>Turned on when no cluster certificate is selected, and off when one is.</NoteBlock>
            </div>
          </>
        ) : authType && (
          <NoteBlock>
            {provider === KubernetesApiProviderType.AzureAks ? 'The Azure CLI' : 'The Google Cloud CLI'} supplies the cluster address and certificate, so no cluster URL is needed.
          </NoteBlock>
        )}

        <FormField
          label="Default Kubernetes namespace"
          placeholder="default"
          value={value.namespace}
          onChange={(namespace) => set({ namespace })}
          error={errorFor('Namespace')}
          helper="Provide an optional default namespace that can be overridden by your step configuration and YAML."
        />
      </ExpandableFormCard>

      <ExpandableFormCard
        title="Proxy"
        subtitle="Reach the cluster's API through an HTTP proxy."
        expanded={expanded.proxy}
        onToggle={() => onToggle('proxy')}
      >
        <div className="mb-4">
          <Checkbox checked={value.useProxy} onChange={(event) => set({ useProxy: event.target.checked })}>
            <span className="text-base text-gray-700">Connect through a proxy</span>
          </Checkbox>
          <FieldError error={errorFor('Proxy')} />
        </div>
        {value.useProxy && (
          <>
            <FormField label="Proxy host" placeholder="proxy.example.com" value={value.proxyHost} onChange={(proxyHost) => set({ proxyHost })} error={errorFor('Proxy.Host')} />
            <FormField label="Proxy port" placeholder="8080" value={value.proxyPort} onChange={(proxyPort) => set({ proxyPort })} error={errorFor('Proxy.Port')} />
            <FormField label="Proxy username" value={value.proxyUsername} onChange={(proxyUsername) => set({ proxyUsername })} error={errorFor('Proxy.Username')} />
            <FormField
              label="Proxy password"
              type="password"
              placeholder={value.proxyPasswordStored ? 'Unchanged — leave blank to keep' : ''}
              value={value.proxyPassword}
              onChange={(proxyPassword) => set({ proxyPassword })}
              error={errorFor('Proxy.Password')}
            />
          </>
        )}
      </ExpandableFormCard>
    </>
  )
}
