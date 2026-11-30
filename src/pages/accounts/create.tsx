import React, { useEffect, useState } from 'react'
import { message } from 'antd'
import { useNavigate, useSearchParams } from 'react-router-dom'
import PageContainer from 'components/PageContainer'
import { DetailHeader, StatusChip } from 'components/listPage/ListPage'
import { isDirty } from 'components/listPage/listModel'
import { SectionGroup } from 'pages/project-detail/step-editors/shared/SectionGroup'
import { useSpace } from 'contexts/SpaceContext'
import { createDeploymentAccount, DeploymentAccountType, testDraftDeploymentAccount } from 'pages/apis/deploymentAccount'
import { getEnvironments, type EnvironmentDto } from 'pages/apis/environment'
import type { ConnectionTestResult } from 'pages/apis/connectionTest'
import { ConnectionFailure, ConnectionTestResultView } from 'components/connectionTest/ConnectionTestResultView'
import { apiErrorMessage, fieldErrorFor, readFieldErrors, type ApiFieldError } from 'utils/apiErrors'
import AccountCredentialsEditor from './AccountCredentialsEditor'
import { AuthMethodSection, DescriptionSection, EnvironmentsSection, NameSection, UnmatchedErrors, WaitingButton } from './AccountSections'
import { ACCOUNT_TYPE_LABELS, buildCredentialCreate } from './accountCredentials'
import { buildCreateCommand, canCreateType, createFormErrors, emptyCreateForm, unmatchedAccountErrors, type AccountCreateForm } from './accountFormModel'
import { accountTypeIcon } from './accountIcons'

function readPageType(searchParams: URLSearchParams): number {
  const value = Number(searchParams.get('accountType') ?? DeploymentAccountType.Token)

  return Number.isFinite(value) ? value : DeploymentAccountType.Token
}

function useEnvironments(spaceId: number) {
  const [environments, setEnvironments] = useState<EnvironmentDto[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let mounted = true

    getEnvironments({ pageSize: 1000, spaceId })
      .then((response) => { if (mounted) setEnvironments(response.environments ?? []) })
      .catch(() => { if (mounted) message.warning('Environments could not be loaded') })
      .finally(() => { if (mounted) setLoading(false) })

    return () => { mounted = false }
  }, [spaceId])

  return { environments, loading }
}

function useDraftTest(spaceId: number, form: AccountCreateForm, setFieldErrors: (errors: ApiFieldError[]) => void) {
  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState<ConnectionTestResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Tests the account as it would be created, without saving it.
  const run = async () => {
    setTesting(true)
    setResult(null)
    setError(null)

    try {
      setResult(await testDraftDeploymentAccount({ spaceId, accountType: form.accountType, credentials: buildCredentialCreate(form.accountType, form.credentials) }))
    } catch (failure) {
      setFieldErrors(readFieldErrors(failure))
      setError(apiErrorMessage(failure, 'The connection test could not be run'))
    } finally {
      setTesting(false)
    }
  }

  return { testing, result, error, run }
}

function TestResult({ result, error }: { result: ConnectionTestResult | null; error: string | null }) {
  if (!result && !error) return null

  return (
    <div className="space-y-3" data-testid="account-test-result">
      {error ? <ConnectionFailure title="Test could not run" cause={error} /> : null}
      {result ? <ConnectionTestResultView result={result} /> : null}
    </div>
  )
}

function UnsupportedType() {
  return <div className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-800">This account type cannot be created here yet.</div>
}

const AccountsCreatePage: React.FC = () => {
  const navigate = useNavigate()
  const { space } = useSpace()
  const [searchParams] = useSearchParams()
  const pageType = readPageType(searchParams)
  const basePath = `/${space.slug}/infrastructure/accounts`

  const [initial] = useState(() => emptyCreateForm(pageType))
  const [form, setForm] = useState<AccountCreateForm>(initial)
  const [fieldErrors, setFieldErrors] = useState<ApiFieldError[]>([])
  const [saving, setSaving] = useState(false)
  const { environments, loading: loadingEnvironments } = useEnvironments(space.id)
  const test = useDraftTest(space.id, form, setFieldErrors)

  const supported = canCreateType(form.accountType)
  const complete = supported && createFormErrors(form).length === 0
  const update = (patch: Partial<AccountCreateForm>) => setForm((prev) => ({ ...prev, ...patch }))
  const setCredential = (key: string, value: string) => setForm((prev) => ({ ...prev, credentials: { ...prev.credentials, [key]: value } }))

  const handleSave = async () => {
    const local = createFormErrors(form)
    setFieldErrors(local)
    if (local.length > 0 || !supported) return

    setSaving(true)
    try {
      const created = await createDeploymentAccount(buildCreateCommand(form, space.id))
      message.success('Account created')
      navigate(created?.id ? `${basePath}/${encodeURIComponent(created.slug || `Accounts-${created.id}`)}` : basePath)
    } catch (error) {
      const errors = readFieldErrors(error)
      setFieldErrors(errors)
      if (errors.length === 0) message.error(apiErrorMessage(error, 'The account could not be created'))
    } finally {
      setSaving(false)
    }
  }

  const typeLabel = ACCOUNT_TYPE_LABELS[pageType] ?? 'Account'
  const testButton = supported ? <WaitingButton waiting={test.testing} label="Test connection" waitingLabel="Testing…" disabled={!complete} onClick={() => void test.run()} /> : null

  return (
    <PageContainer>
      <DetailHeader backTo={basePath} backLabel="Accounts" icon={accountTypeIcon(pageType)} title="Create Account" badges={<StatusChip tone="neutral" dot={false}>{typeLabel}</StatusChip>} dirty={supported && isDirty(initial, form)} saving={saving} onSave={() => void handleSave()} extra={testButton} />

      <div className="space-y-4">
        <TestResult result={test.result} error={test.error} />
        <UnmatchedErrors errors={unmatchedAccountErrors(form.accountType, fieldErrors)} />

        <SectionGroup title="Account">
          <NameSection value={form.name} onChange={(name) => update({ name })} error={fieldErrorFor(fieldErrors, 'Name')} defaultOpen />
          <DescriptionSection value={form.description} onChange={(description) => update({ description })} defaultOpen />
        </SectionGroup>

        <SectionGroup title={`${typeLabel} Credentials`}>
          <AuthMethodSection pageType={pageType} value={form.accountType} onChange={(accountType) => update({ accountType })} />
          {supported ? <AccountCredentialsEditor accountType={form.accountType} values={form.credentials} onChange={setCredential} fieldErrors={fieldErrors} /> : <UnsupportedType />}
        </SectionGroup>

        <SectionGroup title="Restrictions">
          <EnvironmentsSection value={form.environmentIds} onChange={(environmentIds) => update({ environmentIds })} environments={environments} loading={loadingEnvironments} error={fieldErrorFor(fieldErrors, 'EnvironmentIds')} defaultOpen />
        </SectionGroup>
      </div>
    </PageContainer>
  )
}

export default AccountsCreatePage
