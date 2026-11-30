import React, { useCallback, useEffect, useState } from 'react'
import { message } from 'antd'
import type { MenuProps } from 'antd'
import { KeyOutlined } from '@ant-design/icons'
import { Link, useNavigate, useParams } from 'react-router-dom'
import PageContainer from 'components/PageContainer'
import { DetailHeader, EmptyState, ListSkeleton, StatusChip, confirmDelete } from 'components/listPage/ListPage'
import { SectionGroup } from 'pages/project-detail/step-editors/shared/SectionGroup'
import { useSpace } from 'contexts/SpaceContext'
import { getEnvironments, type EnvironmentDto } from 'pages/apis/environment'
import { getEvents } from 'pages/apis/events'
import type { ConnectionTestResult } from 'pages/apis/connectionTest'
import { DeploymentAccountDto, deleteDeploymentAccount, getDeploymentAccounts, testDeploymentAccount, testDeploymentAccountTargets, updateDeploymentAccount, type AccountTargetTestResult } from 'pages/apis/deploymentAccount'
import { ConnectionFailure, ConnectionTestResultView, TargetTestResultList } from 'components/connectionTest/ConnectionTestResultView'
import DocumentChangeHistory from 'components/changeHistory/DocumentChangeHistory'
import { showDeleteFailure } from 'components/deleteFailure'
import { apiErrorMessage, fieldErrorFor, readFieldErrors, type ApiFieldError } from 'utils/apiErrors'
import AccountCredentialsEditor from './AccountCredentialsEditor'
import { DescriptionSection, EnvironmentsSection, NameSection, UnmatchedErrors, WaitingButton } from './AccountSections'
import { ACCOUNT_TYPE_LABELS, buildCredentialEdit, initialCredentialValues } from './accountCredentials'
import { buildAccountUpdate, localFieldErrors, startEdit, type AccountEditState } from './accountEdit'
import { unmatchedAccountErrors, updateHasChanges } from './accountFormModel'
import { accountTypeIcon } from './accountIcons'

type ActiveTab = 'details' | 'usage' | 'history'

const HISTORY_PAGE_SIZE = 50

const TAB_LABELS: Record<ActiveTab, string> = { details: 'Details', usage: 'Usage', history: 'History' }

function matchAccount(account: DeploymentAccountDto, accountSlug: string): boolean {
  const normalized = accountSlug.trim().toLowerCase()
  if (!normalized) return false

  return account.slug?.toLowerCase() === normalized || `accounts-${account.id}` === normalized || String(account.id) === accountSlug
}

function useAccount(spaceId: number, accountSlug: string) {
  const [loading, setLoading] = useState(true)
  const [account, setAccount] = useState<DeploymentAccountDto | null>(null)
  const [environments, setEnvironments] = useState<EnvironmentDto[]>([])

  useEffect(() => {
    let mounted = true

    Promise.all([getDeploymentAccounts({ pageSize: 1000, spaceId }), getEnvironments({ pageSize: 1000, spaceId })])
      .then(([accountRes, envRes]) => {
        if (!mounted) return
        setEnvironments(envRes.environments ?? [])
        setAccount((accountRes.deploymentAccounts ?? []).find((item) => matchAccount(item, accountSlug)) ?? null)
      })
      .catch(() => { if (mounted) message.error('The account could not be loaded') })
      .finally(() => { if (mounted) setLoading(false) })

    return () => { mounted = false }
  }, [spaceId, accountSlug])

  return { loading, account, setAccount, environments }
}

function useAccountTests(account: DeploymentAccountDto | null, edit: AccountEditState | null, setFieldErrors: (errors: ApiFieldError[]) => void) {
  const [testing, setTesting] = useState(false)
  const [testingTargets, setTestingTargets] = useState(false)
  const [result, setResult] = useState<ConnectionTestResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [targetResults, setTargetResults] = useState<AccountTargetTestResult[] | null>(null)

  const clear = () => { setResult(null); setError(null); setTargetResults(null) }

  // Unsaved changes are tested the way a save would apply them.
  const run = async () => {
    if (!account) return

    setTesting(true)
    clear()
    try {
      const body = edit ? buildCredentialEdit(account.accountType, initialCredentialValues(account), edit.credentials, edit.cleared) : {}
      setResult(await testDeploymentAccount(account.id, body))
    } catch (failure) {
      const errors = readFieldErrors(failure)
      if (errors.length > 0) setFieldErrors(errors)
      setError(apiErrorMessage(failure, 'The connection test could not be run'))
    } finally {
      setTesting(false)
    }
  }

  const runTargets = async () => {
    if (!account) return

    setTestingTargets(true)
    try {
      setTargetResults(await testDeploymentAccountTargets(account.id))
    } catch (failure) {
      setTargetResults(null)
      setError(apiErrorMessage(failure, 'The targets that use this account could not be tested'))
    } finally {
      setTestingTargets(false)
    }
  }

  return { testing, testingTargets, result, error, targetResults, run, runTargets, clear }
}

function DetailTabs({ active, onChange }: { active: ActiveTab; onChange: (tab: ActiveTab) => void }) {
  return (
    <div className="mb-4 flex gap-1 border-b border-slate-200" role="tablist">
      {(Object.keys(TAB_LABELS) as ActiveTab[]).map((key) => (
        <button key={key} type="button" role="tab" aria-selected={active === key} onClick={() => onChange(key)} className={`-mb-px cursor-pointer border-0 border-b-2 bg-transparent px-3 py-2.5 text-[13.5px] font-medium ${active === key ? 'border-squid-blue text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
          {TAB_LABELS[key]}
        </button>
      ))}
    </div>
  )
}

function AccountNotFound({ basePath }: { basePath: string }) {
  return <EmptyState icon={<KeyOutlined />} title="Account not found" description="It may have been deleted, or the link points to another space." action={<Link to={basePath} className="sq-btn sq-btn-secondary">Back to Accounts</Link>} />
}

const AccountsDetailPage: React.FC = () => {
  const navigate = useNavigate()
  const { space } = useSpace()
  const { accountSlug = '', tab } = useParams()
  const activeTab: ActiveTab = tab === 'usage' || tab === 'history' ? tab : 'details'
  const basePath = `/${space.slug}/infrastructure/accounts`

  const { loading, account, setAccount, environments } = useAccount(space.id, accountSlug)
  const [edit, setEdit] = useState<AccountEditState | null>(null)
  const [saving, setSaving] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<ApiFieldError[]>([])
  const [historyVersion, setHistoryVersion] = useState(0)
  const tests = useAccountTests(account, edit, setFieldErrors)

  useEffect(() => setEdit(account ? startEdit(account) : null), [account])

  const accountId = account?.id
  const loadHistoryPage = useCallback((beforeId?: number) => getEvents({ documentType: 'DeploymentAccount', documentId: accountId, beforeId, take: HISTORY_PAGE_SIZE }), [accountId])
  const dirty = !!account && !!edit && updateHasChanges(buildAccountUpdate(account, space.id, edit))

  const changeTab = (next: ActiveTab) => navigate(`${basePath}/${encodeURIComponent(accountSlug)}${next === 'details' ? '' : `/${next}`}`, { replace: true })
  const updateEdit = (patch: Partial<AccountEditState>) => setEdit((prev) => (prev ? { ...prev, ...patch } : prev))

  const toggleClear = (key: string) => {
    if (!edit) return

    const cleared = new Set(edit.cleared)
    if (cleared.has(key)) cleared.delete(key)
    else cleared.add(key)
    updateEdit({ cleared, credentials: { ...edit.credentials, [key]: '' } })
  }

  const handleSave = async () => {
    if (!account || !edit) return

    const local = localFieldErrors(account, edit)
    setFieldErrors(local)
    if (local.length > 0) return

    setSaving(true)
    try {
      const next = (await updateDeploymentAccount(buildAccountUpdate(account, space.id, edit))) ?? account
      setAccount(next)
      setHistoryVersion((version) => version + 1)
      tests.clear()
      message.success('Saved')
      if (next.slug && next.slug !== accountSlug) navigate(`${basePath}/${encodeURIComponent(next.slug)}`, { replace: true })
    } catch (error) {
      const errors = readFieldErrors(error)
      setFieldErrors(errors)
      if (errors.length === 0) message.error(apiErrorMessage(error, 'The account could not be saved'))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = () => {
    if (!account) return

    confirmDelete({
      kind: 'account',
      name: account.name,
      consequence: 'Steps and deployment targets that use this account will no longer be able to authenticate. This cannot be undone.',
      onConfirm: async () => {
        try {
          await deleteDeploymentAccount({ id: account.id, spaceId: space.id })
          message.success('Account deleted')
          navigate(basePath)
        } catch (error) {
          showDeleteFailure(error, 'The account could not be deleted')
        }
      },
    })
  }

  const menu: MenuProps['items'] = account ? [
    { key: 'history', label: 'Audit trail', onClick: () => changeTab('history') },
    { type: 'divider' },
    { key: 'delete', label: 'Delete', danger: true, onClick: handleDelete },
  ] : []

  const testTargetsButton = <WaitingButton small waiting={tests.testingTargets} label="Test the targets that use this account" waitingLabel="Testing targets…" onClick={() => void tests.runTargets()} />
  const testButton = <WaitingButton waiting={tests.testing} label="Test connection" waitingLabel="Testing…" disabled={!account} onClick={() => void tests.run()} />
  const typeBadge = account ? <StatusChip tone="neutral" dot={false}>{ACCOUNT_TYPE_LABELS[account.accountType] ?? 'Account'}</StatusChip> : null

  const renderTestResults = () => {
    if (!tests.result && !tests.error && !tests.targetResults) return null

    return (
      <div className="mb-4 space-y-3" data-testid="account-test-result">
        {tests.error ? <ConnectionFailure title="Test could not run" cause={tests.error} /> : null}
        {tests.result ? <ConnectionTestResultView result={tests.result} notVerifiableAction={testTargetsButton} /> : null}
        {tests.targetResults ? <TargetTestResultList results={tests.targetResults} /> : null}
      </div>
    )
  }

  const renderDetails = (current: DeploymentAccountDto, state: AccountEditState) => (
    <div className="space-y-4" data-testid="account-edit-form">
      <UnmatchedErrors errors={unmatchedAccountErrors(current.accountType, fieldErrors)} />

      <SectionGroup title="Account">
        <NameSection value={state.name} onChange={(name) => updateEdit({ name })} error={fieldErrorFor(fieldErrors, 'Name')} defaultOpen={false} slug={current.slug || `Accounts-${current.id}`} />
        <DescriptionSection value={current.description ?? ''} defaultOpen={false} />
      </SectionGroup>

      <SectionGroup title={`${ACCOUNT_TYPE_LABELS[current.accountType] ?? 'Account'} Credentials`}>
        <AccountCredentialsEditor accountType={current.accountType} values={state.credentials} onChange={(key, value) => updateEdit({ credentials: { ...state.credentials, [key]: value } })} fieldErrors={fieldErrors} account={current} cleared={state.cleared} onToggleClear={toggleClear} />
      </SectionGroup>

      <SectionGroup title="Restrictions">
        <EnvironmentsSection value={state.environmentIds} onChange={(environmentIds) => updateEdit({ environmentIds })} environments={environments} error={fieldErrorFor(fieldErrors, 'EnvironmentIds')} defaultOpen={false} />
      </SectionGroup>
    </div>
  )

  const renderBody = () => {
    if (loading) return <div className="sq-list-card"><ListSkeleton rows={4} /></div>
    if (!account) return <div className="sq-list-card"><AccountNotFound basePath={basePath} /></div>

    if (activeTab === 'usage') {
      return (
        <div className="sq-list-card space-y-3 px-5 py-6 text-[13px] text-slate-500">
          <div>Test the account through every deployment target that uses it.</div>
          {testTargetsButton}
        </div>
      )
    }

    if (activeTab === 'history') return <div className="sq-list-card px-5 py-5"><DocumentChangeHistory key={historyVersion} loadPage={loadHistoryPage} emptyText="No changes to this account have been recorded yet." /></div>

    return edit ? renderDetails(account, edit) : null
  }

  return (
    <PageContainer>
      <DetailHeader backTo={basePath} backLabel="Accounts" icon={account ? accountTypeIcon(account.accountType) : undefined} title={account?.name ?? 'Account'} badges={typeBadge} dirty={dirty} saving={saving} onSave={account ? () => void handleSave() : undefined} menu={menu} extra={testButton} />
      {renderTestResults()}
      <DetailTabs active={activeTab} onChange={changeTab} />
      {renderBody()}
    </PageContainer>
  )
}

export default AccountsDetailPage
