import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Button, message } from 'antd'
import { Link } from 'react-router-dom'
import { getCertificates, type CertificateDto } from 'pages/apis/certificate'
import type { ConnectionTestResult } from 'pages/apis/connectionTest'
import type { DeploymentAccountDto } from 'pages/apis/deploymentAccount'
import { KubernetesApiProviderType, testKubernetesApiConnection, testMachineConnection, updateMachine, type MachineDto } from 'pages/apis/machine'
import { ConnectionFailure, ConnectionTestResultView } from 'components/connectionTest/ConnectionTestResultView'
import { apiErrorMessage, readFieldErrors, unmatchedFieldErrors, type ApiFieldError } from 'utils/apiErrors'
import KubernetesApiConnectionForm, { type KubernetesApiConnectionSection } from './KubernetesApiConnectionForm'
import {
  KUBERNETES_API_AUTH_OPTIONS,
  KUBERNETES_API_FORM_FIELDS,
  buildKubernetesApiConnection,
  inferEksRegion,
  needsClusterUrl,
  readKubernetesApiEndpoint,
  type KubernetesApiConnectionState,
} from './kubernetesApiConnection'

const PROVIDER_LABELS: Record<number, string> = {
  [KubernetesApiProviderType.None]: 'None',
  [KubernetesApiProviderType.AwsEks]: 'Amazon EKS',
  [KubernetesApiProviderType.AzureAks]: 'Azure AKS',
  [KubernetesApiProviderType.GcpGke]: 'Google GKE',
}

interface Row {
  label: string
  value: React.ReactNode
}

const yesNo = (value: boolean) => (value ? 'Yes' : 'No')
const orNotSet = (value: string) => value.trim() || <span className="text-gray-400">Not set</span>

/** Every setting that decides how Squid reaches the cluster, as rows of label and value. */
function connectionRows(state: KubernetesApiConnectionState, providerType: KubernetesApiProviderType, account: DeploymentAccountDto | null, certificateName: (id?: string) => string | null, accountPath: (account: DeploymentAccountDto) => string): Row[] {
  const rows: Row[] = [
    { label: 'Authentication', value: KUBERNETES_API_AUTH_OPTIONS.find((option) => option.value === state.authType)?.label ?? <span className="text-gray-400">Not configured</span> },
  ]

  if (state.accountId) rows.push({ label: 'Account', value: account ? <Link to={accountPath(account)} className="text-squid-blue hover:underline">{account.name}</Link> : `Account ${state.accountId} (not found)` })
  if (state.clientCertificateId) rows.push({ label: 'Client certificate', value: certificateName(state.clientCertificateId) ?? `Certificate ${state.clientCertificateId}` })

  rows.push({ label: 'Pod service account', value: yesNo(state.authType === 'podserviceaccount') })

  if (needsClusterUrl(state.authType)) {
    rows.push({ label: 'Cluster URL', value: orNotSet(state.clusterUrl) })
    rows.push({ label: 'Cluster certificate', value: state.clusterCertificateId ? certificateName(state.clusterCertificateId) ?? `Certificate ${state.clusterCertificateId}` : 'None' })
    rows.push({ label: 'Skip TLS verification', value: yesNo(state.skipTlsVerification) })
  } else {
    rows.push({ label: 'Cluster URL', value: 'Supplied by the cloud CLI' })
  }

  rows.push({ label: 'Default namespace', value: orNotSet(state.namespace) })
  rows.push({ label: 'Cloud provider', value: PROVIDER_LABELS[providerType] ?? 'None' })

  if (providerType === KubernetesApiProviderType.AwsEks) {
    const inferred = inferEksRegion(state.clusterUrl)

    rows.push({ label: 'EKS cluster name', value: orNotSet(state.eksClusterName) })
    rows.push({ label: 'AWS region', value: state.awsRegion.trim() || (inferred ? `${inferred} (from the cluster URL)` : orNotSet('')) })
    rows.push({ label: 'Use the EC2 instance role', value: yesNo(state.awsUseInstanceRole) })
    rows.push({ label: 'Assume role', value: state.awsAssumeRole ? state.awsAssumeRoleArn : 'No' })
    if (state.awsAssumeRole) {
      rows.push({ label: 'Assume role session duration', value: orNotSet(state.awsAssumeRoleSessionDuration) })
      rows.push({ label: 'Assume role external ID', value: orNotSet(state.awsAssumeRoleExternalId) })
    }
  }

  if (providerType === KubernetesApiProviderType.AzureAks) {
    rows.push({ label: 'AKS cluster name', value: orNotSet(state.aksClusterName) })
    rows.push({ label: 'AKS resource group', value: orNotSet(state.aksResourceGroup) })
    rows.push({ label: 'Administrator credentials', value: yesNo(state.aksUseAdminCredentials) })
  }

  if (providerType === KubernetesApiProviderType.GcpGke) {
    rows.push({ label: 'GKE cluster name', value: orNotSet(state.gkeClusterName) })
    rows.push({ label: 'Google Cloud project', value: orNotSet(state.gkeProject) })
    rows.push({ label: 'Zone', value: orNotSet(state.gkeZone) })
    rows.push({ label: 'Region', value: orNotSet(state.gkeRegion) })
    rows.push({ label: 'Use the internal IP', value: yesNo(state.gkeUseClusterInternalIp) })
  }

  rows.push({
    label: 'Proxy',
    value: state.useProxy
      ? `${state.proxyHost}${state.proxyPort ? `:${state.proxyPort}` : ''}${state.proxyUsername ? ` as ${state.proxyUsername}` : ''}${state.proxyPasswordStored ? ' (password set)' : ''}`
      : 'None',
  })

  return rows
}

interface KubernetesApiConnectionPanelProps {
  machine: MachineDto
  accounts: DeploymentAccountDto[]
  spaceId: number
  spaceSlug: string
  onSaved: (machine: MachineDto) => void
}

const ALL_SECTIONS: Record<KubernetesApiConnectionSection, boolean> = { authentication: true, kubernetesDetails: true, proxy: true }

/** The saved cluster connection of a Kubernetes API target, its edit form and its connection tests. */
export default function KubernetesApiConnectionPanel({ machine, accounts, spaceId, spaceSlug, onSaved }: KubernetesApiConnectionPanelProps) {
  const [certificates, setCertificates] = useState<CertificateDto[]>([])
  const [loadingCertificates, setLoadingCertificates] = useState(false)
  const [draft, setDraft] = useState<KubernetesApiConnectionState | null>(null)
  const [expanded, setExpanded] = useState(ALL_SECTIONS)
  const [fieldErrors, setFieldErrors] = useState<ApiFieldError[]>([])
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null)
  const [testError, setTestError] = useState<string | null>(null)

  const accountTypeById = useCallback((id: number) => accounts.find((account) => account.id === id)?.accountType, [accounts])
  const saved = useMemo(() => readKubernetesApiEndpoint(machine.endpoint || '{}', accountTypeById), [machine.endpoint, accountTypeById])

  const loadCertificates = useCallback(() => {
    setLoadingCertificates(true)
    getCertificates({ pageSize: 1000, spaceId })
      .then((res) => setCertificates(res.certificates ?? []))
      .catch(() => setCertificates([]))
      .finally(() => setLoadingCertificates(false))
  }, [spaceId])

  useEffect(() => {
    loadCertificates()
  }, [loadCertificates])

  const certificateName = (id?: string) => certificates.find((certificate) => String(certificate.id) === id)?.name ?? null
  const account = saved.state.accountId ? accounts.find((item) => String(item.id) === saved.state.accountId) ?? null : null
  const accountPath = (item: DeploymentAccountDto) => `/${spaceSlug}/infrastructure/accounts/${encodeURIComponent(item.slug || String(item.id))}`

  const resetTest = () => {
    setTestResult(null)
    setTestError(null)
  }

  const startEditing = () => {
    setDraft(saved.state)
    setFieldErrors([])
    resetTest()
  }

  const stopEditing = () => {
    setDraft(null)
    setFieldErrors([])
    resetTest()
  }

  // The connection part of the edit, or null after marking what still needs a value.
  const buildDraft = () => {
    if (!draft) return null

    const { payload, errors } = buildKubernetesApiConnection(draft)
    setFieldErrors(errors)

    return errors.length > 0 ? null : payload
  }

  const handleSave = async () => {
    const payload = buildDraft()
    if (!payload) return

    setSaving(true)
    try {
      const updated = await updateMachine({ machineId: machine.id, ...payload })
      onSaved(updated)
      stopEditing()
      message.success('Connection saved')
    } catch (error) {
      const errors = readFieldErrors(error)
      setFieldErrors(errors)
      if (errors.length === 0) message.error(apiErrorMessage(error, 'Failed to save the connection'))
    } finally {
      setSaving(false)
    }
  }

  // Before saving: the unsaved settings go through the draft endpoint, which saves nothing.
  const handleTestDraft = async () => {
    const payload = buildDraft()
    if (!payload) return

    setTesting(true)
    resetTest()
    try {
      setTestResult(await testKubernetesApiConnection({ machineName: machine.name, spaceId, roles: machine.roles ?? [], environmentIds: machine.environmentIds ?? [], ...payload }))
    } catch (error) {
      setFieldErrors(readFieldErrors(error))
      setTestError(apiErrorMessage(error, 'The connection test could not be run'))
    } finally {
      setTesting(false)
    }
  }

  const handleTestSaved = async () => {
    setTesting(true)
    resetTest()
    try {
      setTestResult(await testMachineConnection(machine.id))
    } catch (error) {
      setTestError(apiErrorMessage(error, 'The connection test could not be run'))
    } finally {
      setTesting(false)
    }
  }

  const unmatched = unmatchedFieldErrors(fieldErrors, KUBERNETES_API_FORM_FIELDS)
  const results = (testResult || testError) && (
    <div className="mt-3 space-y-2" data-testid="target-test-result">
      {testError && <ConnectionFailure title="Test could not run" cause={testError} />}
      {testResult && <ConnectionTestResultView result={testResult} />}
    </div>
  )

  if (draft) {
    return (
      <div className="pt-3 space-y-4" data-testid="kubernetes-api-connection-edit">
        <KubernetesApiConnectionForm
          value={draft}
          onChange={setDraft}
          accounts={accounts.map((item) => ({ value: String(item.id), label: item.name, accountType: item.accountType }))}
          certificates={certificates.map((certificate) => ({ value: String(certificate.id), label: certificate.name }))}
          loadingCertificates={loadingCertificates}
          onRefreshCertificates={loadCertificates}
          fieldErrors={fieldErrors}
          expanded={expanded}
          onToggle={(section) => setExpanded((prev) => ({ ...prev, [section]: !prev[section] }))}
          spaceSlug={spaceSlug}
        />
        {draft.useProxy && draft.proxyPasswordStored && !draft.proxyPassword && (
          <div className="text-xs text-gray-500">A test before saving cannot use the stored proxy password; save first, or type the password to test with it.</div>
        )}
        {unmatched.length > 0 && (
          <Alert type="error" showIcon message="The connection was not accepted" description={<ul className="m-0 pl-4">{unmatched.map((error) => <li key={error.field}>{error.field}: {error.message}</li>)}</ul>} />
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={stopEditing} disabled={saving}>Cancel</Button>
          <Button loading={testing} onClick={() => void handleTestDraft()}>Test connection</Button>
          <Button type="primary" className="!bg-green-700 hover:!bg-green-800 !border-green-700" loading={saving} onClick={() => void handleSave()}>Save connection</Button>
        </div>
        {results}
      </div>
    )
  }

  return (
    <div className="pt-3" data-testid="kubernetes-api-connection">
      <dl className="grid gap-x-6 gap-y-2 m-0" style={{ gridTemplateColumns: 'minmax(160px, 220px) 1fr' }}>
        {connectionRows(saved.state, saved.providerType, account, certificateName, accountPath).map((row) => (
          <React.Fragment key={row.label}>
            <dt className="text-sm font-medium text-gray-700">{row.label}</dt>
            <dd className="text-sm text-gray-600 m-0 break-all">{row.value}</dd>
          </React.Fragment>
        ))}
      </dl>
      <div className="flex gap-2 mt-4">
        <Button onClick={startEditing}>Edit connection</Button>
        <Button loading={testing} onClick={() => void handleTestSaved()}>Test connection</Button>
      </div>
      {results}
    </div>
  )
}
