import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Button, Dropdown, Input, Modal, Select, message, Spin } from 'antd'
import type { MenuProps } from 'antd'
import { DownOutlined, MoreOutlined } from '@ant-design/icons'
import { Link, useNavigate, useParams } from 'react-router-dom'
import PageContainer from 'components/PageContainer'
import { useSpace } from 'contexts/SpaceContext'
import { getEnvironments, type EnvironmentDto } from 'pages/apis/environment'
import { getEvents } from 'pages/apis/events'
import type { ConnectionTestResult } from 'pages/apis/connectionTest'
import {
  DeploymentAccountDto,
  deleteDeploymentAccount,
  getDeploymentAccounts,
  testDeploymentAccount,
  testDeploymentAccountTargets,
  updateDeploymentAccount,
  type AccountTargetTestResult,
} from 'pages/apis/deploymentAccount'
import { ConnectionFailure, ConnectionTestResultView, TargetTestResultList } from 'components/connectionTest/ConnectionTestResultView'
import DocumentChangeHistory from 'components/changeHistory/DocumentChangeHistory'
import { documentEventsByName } from 'components/changeHistory/documentChanges'
import { showDeleteFailure } from 'components/deleteFailure'
import { apiErrorMessage, fieldErrorFor, readFieldErrors, unmatchedFieldErrors, type ApiFieldError } from 'utils/apiErrors'
import AccountCredentialsEditor from './AccountCredentialsEditor'
import {
  ACCOUNT_TYPE_LABELS,
  buildCredentialEdit,
  credentialFieldPath,
  credentialFieldsFor,
  credentialSummaryRows,
  initialCredentialValues,
} from './accountCredentials'
import { buildAccountUpdate, localFieldErrors, startEdit, type AccountEditState } from './accountEdit'

type SectionKey = 'name' | 'description' | 'credentialSummary' | 'environments'

type ActiveTab = 'details' | 'usage' | 'history'

type DeploymentAccountLike = DeploymentAccountDto & {
  description?: string
  notes?: string
  environmentNames?: unknown
  environments?: unknown
  environmentIds?: unknown
  scopes?: unknown
}

interface DetailPanelProps {
  title: string
  subtitle?: React.ReactNode
  subtitlePlaceholder?: boolean
  isOpen: boolean
  onToggle: () => void
  hasBorder?: boolean
  children?: React.ReactNode
}

function DetailPanel({
  title,
  subtitle,
  subtitlePlaceholder = false,
  isOpen,
  onToggle,
  hasBorder = true,
  children,
}: DetailPanelProps) {
  return (
    <div className={hasBorder ? 'border-b border-gray-200' : ''}>
      <div
        className="grid items-start py-4 pl-6 pr-6 cursor-pointer select-none"
        style={{ gridTemplateColumns: '260px 1fr auto' }}
        onClick={onToggle}
      >
        <div className="text-base font-bold text-gray-900 pt-0.5">{title}</div>
        <div className={subtitlePlaceholder ? 'text-sm text-gray-400 pt-0.5' : 'text-sm text-gray-500 pt-0.5'}>{subtitle}</div>
        <button
          type="button"
          aria-label={isOpen ? `Collapse ${title}` : `Expand ${title}`}
          className="text-gray-400 hover:text-gray-600 transition-colors"
        >
          <DownOutlined className={`transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} style={{ fontSize: 12 }} />
        </button>
      </div>
      {isOpen && (
        <div className="grid pl-6 pr-6 pb-5" style={{ gridTemplateColumns: '260px 1fr' }}>
          <div />
          <div>{children}</div>
        </div>
      )}
    </div>
  )
}

function readStringArray(input: unknown): string[] {
  if (Array.isArray(input)) {
    return input
      .map((item) => {
        if (typeof item === 'string') return item
        if (item && typeof item === 'object' && 'name' in item && typeof (item as { name?: unknown }).name === 'string') {
          return (item as { name: string }).name
        }
        return ''
      })
      .map((value) => value.trim())
      .filter(Boolean)
  }

  if (typeof input === 'string') {
    return input
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean)
  }

  return []
}

function readNumberArray(input: unknown): number[] {
  if (Array.isArray(input)) {
    return input
      .map((item) => Number(item))
      .filter((value) => Number.isFinite(value))
  }

  if (typeof input === 'string') {
    return input
      .split(',')
      .map((value) => Number(value.trim()))
      .filter((value) => Number.isFinite(value))
  }

  return []
}

function unique(values: string[]): string[] {
  const seen = new Set<string>()
  const output: string[] = []
  for (const raw of values) {
    const value = raw.trim()
    if (!value) continue
    const key = value.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    output.push(value)
  }
  return output
}

function extractEnvironmentNames(account: DeploymentAccountLike, envById: Map<number, string>): string[] {
  const explicitNameCandidates: unknown[] = [account.environmentNames, account.environments]
  const explicitNames = explicitNameCandidates.flatMap((candidate) => readStringArray(candidate))
  if (explicitNames.length > 0) {
    return unique(explicitNames)
  }

  const ids = readNumberArray(account.environmentIds)
  if (ids.length > 0) {
    return unique(ids.map((id) => envById.get(id) ?? `Environment-${id}`))
  }

  if (Array.isArray(account.scopes)) {
    const scopeNames = (account.scopes as Array<Record<string, unknown>>)
      .filter((scope) => {
        const scopeType = scope.scopeType
        if (typeof scopeType === 'string') {
          return scopeType.toLowerCase().includes('environment')
        }
        if (typeof scopeType === 'number') {
          return scopeType === 1
        }
        return false
      })
      .map((scope) => String(scope.scopeValue ?? '').trim())
      .filter(Boolean)
    return unique(scopeNames)
  }

  return []
}

function extractDescription(account: DeploymentAccountLike): string | undefined {
  const directDescription = String(account.description ?? '').trim()
  if (directDescription) return directDescription

  const notes = String(account.notes ?? '').trim()
  if (notes) return notes

  return undefined
}

function matchAccount(account: DeploymentAccountLike, accountSlug: string): boolean {
  const normalized = accountSlug.trim().toLowerCase()
  if (!normalized) return false
  if (account.slug?.toLowerCase() === normalized) return true
  if (`accounts-${account.id}`.toLowerCase() === normalized) return true
  if (String(account.id) === accountSlug) return true
  return false
}

const ACCOUNT_DOCUMENT_TYPE = 'DeploymentAccount'

// Account events carry no account id, so the space-wide feed is read a few pages at a time and filtered by name.
const HISTORY_PAGE_SIZE = 100
const HISTORY_PAGES_PER_LOAD = 5

const TAB_LABELS: Record<ActiveTab, string> = { details: 'Details', usage: 'Usage', history: 'History' }

const AccountsDetailPage: React.FC = () => {
  const navigate = useNavigate()
  const { space } = useSpace()
  const { accountSlug = '', tab } = useParams()
  const activeTab: ActiveTab = tab === 'usage' || tab === 'history' ? tab : 'details'
  const handleTabChange = (next: ActiveTab) => {
    navigate(`/${space.slug}/infrastructure/accounts/${encodeURIComponent(accountSlug)}${next === 'details' ? '' : `/${next}`}`, { replace: true })
  }
  const [loading, setLoading] = useState(false)
  const [account, setAccount] = useState<DeploymentAccountDto | null>(null)
  const [environmentOptions, setEnvironmentOptions] = useState<EnvironmentDto[]>([])

  const [edit, setEdit] = useState<AccountEditState | null>(null)
  const [saving, setSaving] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<ApiFieldError[]>([])
  const [historyVersion, setHistoryVersion] = useState(0)

  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null)
  const [testError, setTestError] = useState<string | null>(null)
  const [testingTargets, setTestingTargets] = useState(false)
  const [targetResults, setTargetResults] = useState<AccountTargetTestResult[] | null>(null)

  const [expanded, setExpanded] = useState<Record<SectionKey, boolean>>({
    name: false,
    description: false,
    credentialSummary: true,
    environments: false,
  })

  useEffect(() => {
    let mounted = true
    const load = async () => {
      setLoading(true)
      try {
        const [accountRes, envRes] = await Promise.all([
          getDeploymentAccounts({ pageSize: 1000, spaceId: space.id }),
          getEnvironments({ pageSize: 1000, spaceId: space.id }),
        ])
        if (!mounted) return

        setEnvironmentOptions(envRes.environments ?? [])
        setAccount((accountRes.deploymentAccounts ?? []).find((item) => matchAccount(item as DeploymentAccountLike, accountSlug)) ?? null)
      } catch (error) {
        console.error('Failed to load account detail', error)
        if (mounted) {
          setAccount(null)
          message.error('Failed to load account detail')
        }
      } finally {
        if (mounted) setLoading(false)
      }
    }

    void load()
    return () => {
      mounted = false
    }
  }, [space.id, accountSlug])

  const basePath = `/${space.slug}/infrastructure/accounts`
  const envById = useMemo(() => new Map(environmentOptions.map((env) => [env.id, env.name])), [environmentOptions])
  const environmentNames = account ? extractEnvironmentNames(account as DeploymentAccountLike, envById) : []
  const description = account ? extractDescription(account as DeploymentAccountLike) : undefined
  const slug = account ? account.slug || `Accounts-${account.id}` : ''

  const loadHistoryPage = useCallback((beforeId?: number) => getEvents({ beforeId, take: HISTORY_PAGE_SIZE }), [])

  const overflowMenuItems: MenuProps['items'] = useMemo(
    () => [
      { key: 'disable', label: 'Disable' },
      { key: 'delete', label: 'Delete' },
      { type: 'divider' },
      { key: 'audit', label: 'Audit Trail' },
    ],
    [],
  )

  const handleOverflowClick: MenuProps['onClick'] = ({ key }) => {
    if (key === 'delete') {
      if (!account) {
        message.error('Account not found')
        return
      }

      Modal.confirm({
        title: 'Delete Account',
        content: `Are you sure you want to delete "${account.name}"? This action cannot be undone.`,
        okText: 'Delete',
        okButtonProps: { danger: true },
        cancelText: 'Cancel',
        centered: true,
        onOk: async () => {
          try {
            await deleteDeploymentAccount({ id: account.id, spaceId: space.id })
            message.success('Account deleted')
            navigate(basePath)
          } catch (error) {
            showDeleteFailure(error, 'Failed to delete account')
          }
        },
      })
      return
    }

    if (key === 'audit') {
      handleTabChange('history')
      return
    }
    message.info(`${String(key)} is not implemented yet.`)
  }

  const clearTestResults = () => {
    setTestResult(null)
    setTestError(null)
    setTargetResults(null)
  }

  const beginEdit = () => {
    if (!account) return
    setEdit(startEdit(account))
    setFieldErrors([])
    clearTestResults()
    handleTabChange('details')
  }

  const cancelEdit = () => {
    setEdit(null)
    setFieldErrors([])
  }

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
      const updated = await updateDeploymentAccount(buildAccountUpdate(account, space.id, edit))
      const next = updated ?? account
      setAccount(next)
      setEdit(null)
      setHistoryVersion((version) => version + 1)
      clearTestResults()
      message.success('Account saved')
      if (next.slug && next.slug !== slug && next.slug !== accountSlug) {
        navigate(`${basePath}/${encodeURIComponent(next.slug)}`, { replace: true })
      }
    } catch (error) {
      const errors = readFieldErrors(error)
      setFieldErrors(errors)
      if (errors.length === 0) message.error(apiErrorMessage(error, 'Failed to save account'))
    } finally {
      setSaving(false)
    }
  }

  const handleTest = async () => {
    if (!account) return

    setTesting(true)
    clearTestResults()
    try {
      // While editing, the unsaved changes are tested the way a save would apply them.
      const body = edit ? buildCredentialEdit(account.accountType, initialCredentialValues(account), edit.credentials, edit.cleared) : {}
      setTestResult(await testDeploymentAccount(account.id, body))
    } catch (error) {
      const errors = readFieldErrors(error)
      if (edit && errors.length > 0) setFieldErrors(errors)
      setTestError(apiErrorMessage(error, 'The connection test could not be run'))
    } finally {
      setTesting(false)
    }
  }

  const handleTestTargets = async () => {
    if (!account) return

    setTestingTargets(true)
    try {
      setTargetResults(await testDeploymentAccountTargets(account.id))
    } catch (error) {
      setTargetResults(null)
      setTestError(apiErrorMessage(error, 'The targets that use this account could not be tested'))
    } finally {
      setTestingTargets(false)
    }
  }

  const allExpanded = Object.values(expanded).every(Boolean)
  const editable = !!account && credentialFieldsFor(account.accountType).length > 0
  const unmatchedErrors = account ? unmatchedFieldErrors(fieldErrors, ['Name', 'EnvironmentIds', ...credentialFieldsFor(account.accountType).map((field) => credentialFieldPath(field.key))]) : []

  const testTargetsButton = (
    <Button size="small" loading={testingTargets} onClick={() => void handleTestTargets()}>
      Test the targets that use this account
    </Button>
  )

  return (
    <PageContainer>
        <div className="border border-slate-200/70 rounded-xl bg-white overflow-hidden shadow-card">
          <div className="px-6 pt-4 pb-3 border-b border-gray-200">
            <nav className="mb-2">
              <ol className="flex items-center gap-1 text-sm">
                <li>
                  <Link to={basePath} className="text-squid-blue hover:underline">
                    Accounts
                  </Link>
                </li>
              </ol>
            </nav>

            <div className="flex items-center justify-between gap-3">
              <h1 className="text-2xl font-semibold text-gray-900 m-0">{account?.name || 'Account'}</h1>
              <div className="flex items-center gap-2">
                {edit && <Button onClick={cancelEdit} disabled={saving}>Cancel</Button>}
                <Button disabled={!account} loading={testing} onClick={() => void handleTest()}>
                  Test connection
                </Button>
                {edit ? (
                  <Button
                    type="primary"
                    className="!bg-green-700 hover:!bg-green-800 !border-green-700"
                    loading={saving}
                    onClick={() => void handleSave()}
                  >
                    Save
                  </Button>
                ) : (
                  <Button type="primary" disabled={!editable} onClick={beginEdit}>Edit</Button>
                )}
                <Dropdown menu={{ items: overflowMenuItems, onClick: handleOverflowClick }} trigger={['click']}>
                  <Button icon={<MoreOutlined />} aria-label="Overflow Menu Button" />
                </Dropdown>
              </div>
            </div>

            {(testResult || testError || targetResults) && (
              <div className="mt-3 space-y-3" data-testid="account-test-result">
                {testError && <ConnectionFailure title="Test could not run" cause={testError} />}
                {testResult && <ConnectionTestResultView result={testResult} notVerifiableAction={testTargetsButton} />}
                {targetResults && <TargetTestResultList results={targetResults} />}
              </div>
            )}

            {!edit && (
              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  className="text-xs text-gray-500 hover:text-gray-700 uppercase font-semibold tracking-wide bg-transparent border-0 cursor-pointer"
                  onClick={() => {
                    const next = !allExpanded
                    setExpanded({ name: next, description: next, credentialSummary: next, environments: next })
                  }}
                >
                  {allExpanded ? 'COLLAPSE ALL' : 'EXPAND ALL'}
                </button>
              </div>
            )}
          </div>

          <div className="px-6 pt-3 border-b border-gray-200">
            <div className="flex">
              {(Object.keys(TAB_LABELS) as ActiveTab[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  className={`px-4 py-3 text-sm font-medium border-0 bg-transparent cursor-pointer ${
                    activeTab === key
                      ? 'text-gray-900 border-b-2 border-squid-blue'
                      : 'text-gray-500 hover:text-gray-700'
                  }`}
                  onClick={() => handleTabChange(key)}
                >
                  {TAB_LABELS[key]}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="py-12 flex justify-center">
              <Spin tip="Loading account detail..." />
            </div>
          ) : !account ? (
            <div className="px-6 py-8 text-sm text-gray-500">Account not found.</div>
          ) : activeTab === 'usage' ? (
            <div className="px-6 py-8 text-sm text-gray-500 space-y-3">
              <div>Test the account through every deployment target that uses it.</div>
              {testTargetsButton}
            </div>
          ) : activeTab === 'history' ? (
            <div className="px-6 py-5">
              <DocumentChangeHistory
                key={historyVersion}
                loadPage={loadHistoryPage}
                select={(events) => documentEventsByName(events, ACCOUNT_DOCUMENT_TYPE, account.name)}
                initialPages={HISTORY_PAGES_PER_LOAD}
                emptyText="No changes to this account have been recorded yet."
              />
            </div>
          ) : edit ? (
            <div className="px-6 py-5 space-y-6" data-testid="account-edit-form">
              {unmatchedErrors.length > 0 && (
                <Alert
                  type="error"
                  showIcon
                  message="The account was not saved"
                  description={<ul className="m-0 pl-4">{unmatchedErrors.map((error) => <li key={error.field}>{error.message}</li>)}</ul>}
                />
              )}

              <div className="max-w-[600px]">
                <label className="block text-sm font-medium text-gray-700 mb-1">Name</label>
                <Input aria-label="Name" value={edit.name} onChange={(e) => updateEdit({ name: e.target.value })} status={fieldErrorFor(fieldErrors, 'Name') ? 'error' : undefined} />
                {fieldErrorFor(fieldErrors, 'Name') && <div className="text-xs text-red-600 mt-1" role="alert">{fieldErrorFor(fieldErrors, 'Name')}</div>}
              </div>

              <div>
                <div className="text-sm font-semibold text-gray-700 mb-3">Credentials — {ACCOUNT_TYPE_LABELS[account.accountType] ?? 'Account'}</div>
                <AccountCredentialsEditor
                  accountType={account.accountType}
                  values={edit.credentials}
                  onChange={(key, value) => updateEdit({ credentials: { ...edit.credentials, [key]: value } })}
                  fieldErrors={fieldErrors}
                  account={account}
                  cleared={edit.cleared}
                  onToggleClear={toggleClear}
                />
              </div>

              <div className="max-w-[600px]">
                <label className="block text-sm font-medium text-gray-700 mb-1">Environments</label>
                <p className="text-xs text-gray-500 mb-2">If left blank, the account can be used for deployments to any environment.</p>
                <Select
                  mode="multiple"
                  aria-label="Environments"
                  placeholder="Select environments"
                  value={edit.environmentIds}
                  onChange={(environmentIds: number[]) => updateEdit({ environmentIds })}
                  options={environmentOptions.map((env) => ({ value: env.id, label: env.name }))}
                  className="w-full"
                  status={fieldErrorFor(fieldErrors, 'EnvironmentIds') ? 'error' : undefined}
                />
                {fieldErrorFor(fieldErrors, 'EnvironmentIds') && <div className="text-xs text-red-600 mt-1" role="alert">{fieldErrorFor(fieldErrors, 'EnvironmentIds')}</div>}
              </div>
            </div>
          ) : (
            <>
              <DetailPanel
                title="Name"
                subtitle={
                  <span className="flex flex-col">
                    <span className="text-gray-700 font-medium">{account.name}</span>
                    <span className="text-gray-400">{slug}</span>
                  </span>
                }
                isOpen={expanded.name}
                onToggle={() => setExpanded((prev) => ({ ...prev, name: !prev.name }))}
              >
                <div className="max-w-[600px] space-y-2">
                  <Input value={account.name} disabled />
                  <Input value={slug} disabled />
                </div>
              </DetailPanel>

              <DetailPanel
                title="Description"
                subtitle={description || 'No account description provided'}
                subtitlePlaceholder={!description}
                isOpen={expanded.description}
                onToggle={() => setExpanded((prev) => ({ ...prev, description: !prev.description }))}
              >
                <div className="max-w-[600px]">
                  <Input.TextArea rows={3} value={description || ''} disabled placeholder="No account description provided" />
                </div>
              </DetailPanel>

              <div className="px-6 py-3 text-sm font-semibold text-gray-700 bg-gray-50 border-b border-gray-200">
                Credentials
              </div>

              <DetailPanel
                title={ACCOUNT_TYPE_LABELS[account.accountType] ?? 'Credentials'}
                subtitle={credentialFieldsFor(account.accountType).length > 0 ? 'Secrets are never shown; edit the account to replace or clear them.' : 'Summary is not available for this account type.'}
                subtitlePlaceholder
                isOpen={expanded.credentialSummary}
                onToggle={() => setExpanded((prev) => ({ ...prev, credentialSummary: !prev.credentialSummary }))}
              >
                <dl className="max-w-[600px] grid gap-x-6 gap-y-2 m-0" style={{ gridTemplateColumns: '200px 1fr' }} aria-label="Credential summary">
                  {credentialSummaryRows(account).map((row) => (
                    <React.Fragment key={row.label}>
                      <dt className="text-sm text-gray-500">{row.label}</dt>
                      <dd className={`text-sm m-0 break-all ${row.isSet ? 'text-gray-800' : 'text-gray-400'}`}>{row.value}</dd>
                    </React.Fragment>
                  ))}
                </dl>
              </DetailPanel>

              <div className="px-6 py-3 text-sm font-semibold text-gray-700 bg-gray-50 border-b border-gray-200">
                Restrictions
              </div>

              <DetailPanel
                title="Environments"
                subtitle={
                  environmentNames.length > 0
                    ? environmentNames.join(', ')
                    : 'Available for deployments to any environment'
                }
                isOpen={expanded.environments}
                onToggle={() => setExpanded((prev) => ({ ...prev, environments: !prev.environments }))}
              >
                <div className="text-sm text-gray-600">
                  {environmentNames.length > 0
                    ? environmentNames.map((env) => (
                      <span key={env} className="inline-flex items-center rounded-full border border-gray-200 bg-white text-gray-700 text-xs mr-2 mb-2 px-2 py-1">
                        {env}
                      </span>
                    ))
                    : 'This account can be used for deployments to any environment.'}
                </div>
              </DetailPanel>
            </>
          )}
        </div>
    </PageContainer>
  )
}

export default AccountsDetailPage
