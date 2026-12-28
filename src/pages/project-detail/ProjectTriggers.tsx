import { useEffect, useState, type ReactNode } from 'react'
import { Link, Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom'
import { ArrowRightOutlined, DownOutlined, FilterOutlined, MoreOutlined, PlusOutlined } from '@ant-design/icons'
import { Alert, Descriptions, Dropdown, Modal, Pagination, Select, message } from 'antd'
import { EmptyState, ListSearch, StatusChip } from 'components/listPage/ListPage'
import { CalmLoadingPlaceholder } from 'components/ui/SmoothLoading'
import { usePermissions } from 'contexts/PermissionContext'
import { useSpace } from 'contexts/SpaceContext'
import {
  changeProjectTrigger,
  getProjectTrigger,
  getProjectTriggers,
  getProjectTriggerTypes,
  type ProjectTriggerAction,
  type ProjectTriggerChange,
  type ProjectTriggerDetail,
  type ProjectTriggerPage,
  type ProjectTriggerScope,
  type ProjectTriggerSummary,
  type ProjectTriggerType,
} from 'pages/apis/projectTrigger'
import { resolveActiveProject, useProjectContext } from './ProjectContext'
import { ProjectPageHeader } from './ProjectPageHeader'
import ProjectTriggerHistory from './ProjectTriggerHistory'
import GitRepositoryTriggerEditor, { gitRepositoryCreateRelease } from './GitRepositoryTriggerEditor'
import GitRepositoryTriggerHistory from './GitRepositoryTriggerHistory'
import { TriggerSection } from './TriggerSection'
import { findProjectTriggerType, projectTriggerTypeLabel, projectTriggerTypes } from './projectTriggerTypes'
import { formatTriggerDate, formatTriggerLabel, triggerErrorCode, triggerErrorMessage, TRIGGER_PAGE_SIZE } from './projectTriggerUi'
import './triggerTypePicker.css'

interface TriggerPageProps {
  scope: ProjectTriggerScope
  basePath: string
  projectLifecycleId?: number
}

const actionLabels: Record<ProjectTriggerAction, string> = {
  enable: 'Enable',
  disable: 'Disable',
  delete: 'Delete',
}

function TriggerPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-h-full min-w-0 flex-col sq-page-enter">
      <ProjectPageHeader title={title} />
      <div className="flex min-w-0 flex-col gap-4 px-6 py-5">{children}</div>
    </div>
  )
}

function TriggerStatus({ trigger }: { trigger: ProjectTriggerSummary }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <StatusChip tone={trigger.isDisabled ? 'neutral' : 'success'}>
        {trigger.isDisabled ? 'Disabled' : 'Enabled'}
      </StatusChip>
      {!trigger.isAvailable && <StatusChip tone="warning">Unavailable</StatusChip>}
    </span>
  )
}

function TriggerActions({
  scope, trigger, onChanged, onLatest, compact = false, disabled = false, dirty = false,
}: {
  scope: ProjectTriggerScope
  trigger: ProjectTriggerSummary
  onChanged: (change: ProjectTriggerChange) => void
  onLatest: (latest: ProjectTriggerDetail | null) => void
  compact?: boolean
  disabled?: boolean
  dirty?: boolean
}) {
  const { hasPermission } = usePermissions()
  const enableBlocked = trigger.isDisabled && trigger.triggerType === gitRepositoryCreateRelease.triggerType
    && !hasPermission('ReleaseCreate')
  const [action, setAction] = useState<ProjectTriggerAction | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const toggle = trigger.isDisabled ? 'enable' : 'disable'
  const actions: ProjectTriggerAction[] = []
  if (!trigger.isDisabled || trigger.isAvailable) actions.push(toggle)
  if (!compact) actions.push('delete')
  const key = { ...scope, triggerId: trigger.id }

  const selectAction = (next: ProjectTriggerAction) => {
    setError('')
    setAction(next)
  }

  const submit = async () => {
    if (!action || saving || (action === 'enable' && enableBlocked)) return
    setSaving(true)
    setError('')
    try {
      const change = await changeProjectTrigger(action, { ...key, expectedRevision: trigger.revision })
      setAction(null)
      message.success(`Trigger ${{ enable: 'enabled', disable: 'disabled', delete: 'deleted' }[action]}.`)
      onChanged(change)
    } catch (err) {
      const text = triggerErrorMessage(err, 'Trigger operation failed.')
      if (triggerErrorCode(err) === 404) {
        setAction(null)
        onLatest(null)
        message.warning('This trigger is no longer available.')
        return
      }
      if (triggerErrorCode(err) !== 409) {
        setError(text)
        return
      }
      try {
        const latest = await getProjectTrigger(key)
        onLatest(latest)
        setAction(null)
        message.warning(`${text} Latest revision is ${latest.revision}. Review the trigger before trying again.`)
      } catch (refreshError) {
        if (triggerErrorCode(refreshError) === 404) {
          onLatest(null)
          setAction(null)
          message.warning('This trigger is no longer available. Its history can still be opened.')
        } else {
          setError(`${text} ${triggerErrorMessage(refreshError, 'Failed to load the latest revision.')}`)
        }
      }
    } finally {
      setSaving(false)
    }
  }

  if (actions.length === 0) return null

  return (
    <>
      <Dropdown
        disabled={disabled}
        trigger={['click']}
        placement="bottomRight"
        menu={{
          items: actions.map((item) => ({
            key: item, disabled: item === 'enable' && enableBlocked,
            label: item === 'enable' && enableBlocked ? 'Enable (requires ReleaseCreate)' : actionLabels[item], danger: item === 'delete', onClick: () => selectAction(item),
          })),
        }}
      >
        {compact ? (
          <button type="button" className="sq-btn sq-btn-icon" aria-label={`Actions for ${trigger.name}`}>
            <MoreOutlined />
          </button>
        ) : (
          <button type="button" className="sq-btn sq-btn-secondary" aria-haspopup="menu" disabled={disabled}>
            Actions <DownOutlined aria-hidden className="text-[10px]" />
          </button>
        )}
      </Dropdown>
      <Modal
        open={action != null}
        title={action ? `${actionLabels[action]} trigger` : undefined}
        okText={action ? actionLabels[action] : undefined}
        okButtonProps={{ danger: action === 'delete' }}
        cancelButtonProps={{ disabled: saving }}
        confirmLoading={saving}
        closable={!saving}
        maskClosable={!saving}
        onOk={() => void submit()}
        onCancel={() => { if (!saving) setAction(null) }}
      >
        <p className="my-3">{action ? actionLabels[action] : ''} <strong>{trigger.name}</strong>?</p>
        {dirty && <p className="text-[var(--sq-text-secondary)]">Continuing will discard your unsaved edits.</p>}
        {action === 'delete' && <p className="text-[var(--sq-text-secondary)]">Run history remains available after deletion.</p>}
        {error && <Alert type="error" showIcon message={error} />}
      </Modal>
    </>
  )
}

function TriggerList({ scope, basePath }: TriggerPageProps) {
  const navigate = useNavigate()
  const { hasPermission } = usePermissions()
  const canEdit = hasPermission('ProjectEdit')
  const [filterText, setFilterText] = useState('')
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false)
  const [triggerType, setTriggerType] = useState<string>()
  const [status, setStatus] = useState<'enabled' | 'disabled'>()
  const [pageIndex, setPageIndex] = useState(1)
  const [pageSize, setPageSize] = useState(TRIGGER_PAGE_SIZE)
  const [result, setResult] = useState<ProjectTriggerPage<ProjectTriggerSummary>>({ totalCount: 0, items: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const keyword = filterText.trim().toLowerCase()
  const advancedFilterCount = Number(triggerType != null) + Number(status != null)
  const isFiltering = keyword.length > 0 || advancedFilterCount > 0
  const requestPageIndex = isFiltering ? 1 : pageIndex
  const requestPageSize = isFiltering ? 100 : pageSize
  const matchingItems = isFiltering
    ? result.items.filter((trigger) => (
      trigger.name.toLowerCase().includes(keyword)
      && (triggerType == null || trigger.triggerType === triggerType)
      && (status == null || trigger.isDisabled === (status === 'disabled'))
    ))
    : result.items
  const total = isFiltering ? matchingItems.length : result.totalCount
  const currentPage = Math.min(pageIndex, Math.max(1, Math.ceil(total / pageSize)))
  const visibleItems = isFiltering ? matchingItems.slice((currentPage - 1) * pageSize, currentPage * pageSize) : matchingItems

  useEffect(() => {
    const controller = new AbortController()
    const config = { signal: controller.signal }
    setLoading(true)
    setError('')

    const load = async () => {
      // The list API only supports pagination. Read every page for project-wide filtering.
      const first = await getProjectTriggers({ ...scope, pageIndex: requestPageIndex, pageSize: requestPageSize }, config)
      if (!isFiltering || first.totalCount <= requestPageSize) return first

      const items = [...first.items]
      for (let page = 2; (page - 1) * requestPageSize < first.totalCount && !controller.signal.aborted; page += 1) {
        const next = await getProjectTriggers({ ...scope, pageIndex: page, pageSize: requestPageSize }, config)
        items.push(...next.items)
      }
      return { items, totalCount: items.length }
    }

    load()
      .then((data) => {
        if (controller.signal.aborted) return
        setResult(data)
        const lastPage = Math.max(1, Math.ceil(data.totalCount / requestPageSize))
        if (!isFiltering && requestPageIndex > lastPage) setPageIndex(lastPage)
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(triggerErrorMessage(err, 'Failed to load triggers.'))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [scope, requestPageIndex, requestPageSize, isFiltering, reload])

  const onChanged = (trigger: ProjectTriggerSummary, change: ProjectTriggerChange) => {
    if (trigger.triggerType === 'Scheduled') setReload((value) => value + 1)
    setResult((current) => ({
      ...current,
      items: current.items.map((item) => item.id === change.id ? { ...item, ...change } : item),
    }))
  }

  const onLatest = (latest: ProjectTriggerDetail | null) => {
    if (!latest) {
      setReload((value) => value + 1)
      return
    }
    setResult((current) => ({
      ...current,
      items: current.items.map((item) => item.id === latest.id ? latest : item),
    }))
  }

  const clearFilters = () => {
    setFilterText('')
    setTriggerType(undefined)
    setStatus(undefined)
    setPageIndex(1)
  }

  return (
    <div className="min-w-0 px-4 py-5 sm:px-6 sq-page-enter">
      <div className="sq-list-card">
        <ProjectPageHeader
          title="Triggers"
          actions={canEdit && (
            <button type="button" className="sq-btn sq-btn-primary" onClick={() => navigate(`${basePath}/new`)}>
              <PlusOutlined aria-hidden />
              <span>Create Trigger</span>
            </button>
          )}
        />

        <div className="sq-list-toolbar">
          <ListSearch
            label="Filter by name"
            value={filterText}
            onChange={(value) => {
              setFilterText(value)
              setPageIndex(1)
            }}
          />
          <button
            type="button"
            className="sq-btn sq-btn-quiet sq-btn-sm"
            aria-expanded={showAdvancedFilters}
            aria-controls="trigger-advanced-filters"
            onClick={() => setShowAdvancedFilters((open) => !open)}
          >
            <FilterOutlined aria-hidden />
            {showAdvancedFilters ? 'Hide advanced filters' : 'Show advanced filters'}
            {advancedFilterCount > 0 && <span>({advancedFilterCount})</span>}
          </button>
          <div id="trigger-advanced-filters" className="basis-full" hidden={!showAdvancedFilters}>
            <div className="flex flex-wrap items-center gap-2">
              <Select
                aria-label="Filter by trigger type"
                className="w-48"
                placeholder="All trigger types"
                allowClear
                value={triggerType}
                options={projectTriggerTypes.map(({ triggerType: value, label }) => ({ value, label }))}
                onChange={(value) => {
                  setTriggerType(value)
                  setPageIndex(1)
                }}
              />
              <Select
                aria-label="Filter by trigger status"
                className="w-36"
                placeholder="All statuses"
                allowClear
                value={status}
                options={[{ value: 'enabled', label: 'Enabled' }, { value: 'disabled', label: 'Disabled' }]}
                onChange={(value) => {
                  setStatus(value)
                  setPageIndex(1)
                }}
              />
              {isFiltering && visibleItems.length > 0 && (
                <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={clearFilters}>Clear filters</button>
              )}
            </div>
          </div>
        </div>

        {error ? (
          <div className="px-6 py-5">
            <Alert
              type="error"
              showIcon
              message={error}
              action={
                <button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" onClick={() => setReload((value) => value + 1)}>
                  Retry
                </button>
              }
            />
          </div>
        ) : loading ? (
          <div className="px-6 py-5">
            <CalmLoadingPlaceholder rows={3} minHeight={176} label="Loading triggers" variant="grid" />
          </div>
        ) : visibleItems.length === 0 ? (
          <EmptyState
            title={advancedFilterCount > 0 ? 'No triggers match these filters.' : keyword ? 'No triggers match this name.' : 'No triggers configured.'}
            action={isFiltering ? (
              <button type="button" className="sq-btn sq-btn-neutral" onClick={clearFilters}>
                Clear filters
              </button>
            ) : undefined}
          />
        ) : (
          <section aria-label="Trigger list" className="sq-data-enter">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] table-fixed border-collapse">
                <colgroup>
                  <col className="w-[33%]" />
                  <col className="w-[19%]" />
                  <col className="w-[16%]" />
                  <col />
                  {canEdit && <col className="w-16" />}
                </colgroup>
                <thead className="border-b border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)]/40 text-left text-[11px] uppercase tracking-[0.06em] text-[var(--sq-text-tertiary)] [&_th]:py-2.5 [&_th]:font-semibold">
                  <tr>
                    <th scope="col" className="pl-6 pr-2">Name</th>
                    <th scope="col" className="px-3">Type</th>
                    <th scope="col" className="px-3">Channel</th>
                    <th scope="col" className="px-3">Trigger action</th>
                    {canEdit && <th scope="col"><span className="sr-only">Actions</span></th>}
                  </tr>
                </thead>
                <tbody className="text-[13px] text-[var(--sq-text-secondary)] [&_td]:py-3 [&_td]:align-middle">
                  {visibleItems.map((trigger) => {
                    const registration = findProjectTriggerType(trigger)
                    const TypeIcon = registration?.Icon
                    const ActionSummary = registration?.ActionSummary
                    const channel = trigger.channelName || (trigger.channelId != null ? `Channel #${trigger.channelId}` : null)
                    return (
                      <tr key={trigger.id} className="border-b border-[var(--sq-border-hairline)] last:border-b-0 transition-colors hover:bg-[var(--sq-bg-hover)]">
                        <td className="break-words pl-6 pr-2">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <Link to={`${basePath}/${trigger.id}`} className="text-sm font-semibold text-[var(--sq-accent-text)] no-underline hover:underline">
                              {trigger.name}
                            </Link>
                            <TriggerStatus trigger={trigger} />
                          </div>
                          {trigger.description && <div className="mt-1 text-[12px] text-[var(--sq-text-tertiary)]">{trigger.description}</div>}
                        </td>
                        <td className="break-words px-3">
                          <span className="inline-flex items-center gap-2">
                            {TypeIcon && <TypeIcon className="shrink-0 text-[var(--sq-text-tertiary)]" aria-hidden />}
                            {formatTriggerLabel(trigger.triggerType)}
                          </span>
                        </td>
                        <td className="break-words px-3">
                          {channel ? <StatusChip tone="neutral" dot={false}>{channel}</StatusChip> : <span aria-label="Channel not specified">—</span>}
                        </td>
                        <td className="break-words px-3">{ActionSummary ? <ActionSummary trigger={trigger} /> : formatTriggerLabel(trigger.actionType)}</td>
                        {canEdit && (
                          <td className="pr-4 text-right">
                            <TriggerActions compact scope={scope} trigger={trigger} onChanged={(change) => onChanged(trigger, change)} onLatest={onLatest} />
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {(result.totalCount > TRIGGER_PAGE_SIZE || pageSize !== TRIGGER_PAGE_SIZE) && (
              <div className="flex flex-wrap items-center justify-end gap-3 px-6 py-3">
                {total > pageSize && (
                  <Pagination
                    current={currentPage}
                    pageSize={pageSize}
                    total={total}
                    size="small"
                    showSizeChanger={false}
                    onChange={setPageIndex}
                  />
                )}
                <Select
                  aria-label="Page size"
                  className="w-[124px]"
                  value={pageSize}
                  options={[TRIGGER_PAGE_SIZE, 50, 100].map((size) => ({ value: size, label: `${size} / page` }))}
                  onChange={(size) => {
                    setPageSize(size)
                    setPageIndex(1)
                  }}
                />
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  )
}

function NewTrigger({ scope, basePath, projectLifecycleId }: TriggerPageProps) {
  const { typeId } = useParams()
  const navigate = useNavigate()
  const { hasPermission, loading: loadingPermissions } = usePermissions()
  const canEdit = hasPermission('ProjectEdit')
  const [types, setTypes] = useState<ProjectTriggerType[] | null>(null)
  const [previewId, setPreviewId] = useState(typeId)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    if (!canEdit) return
    const controller = new AbortController()
    setError('')
    getProjectTriggerTypes(scope, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setTypes(data)
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(triggerErrorMessage(err, 'Failed to load trigger types.'))
      })
    return () => controller.abort()
  }, [scope, canEdit, reload])

  const supported = new Set(types?.map(findProjectTriggerType))
  const choices = projectTriggerTypes.filter((type) => supported.has(type))
  const preview = choices.find((type) => type.id === previewId) ?? choices[0]
  const selected = choices.find((type) => type.id === typeId)
  const missingReleaseCreate = selected?.triggerType === gitRepositoryCreateRelease.triggerType && !hasPermission('ReleaseCreate')
  if (selected && canEdit && !missingReleaseCreate) {
    return (
      <selected.Editor
        key={selected.id}
        availableTypes={types ?? undefined}
        projectLifecycleId={projectLifecycleId}
        scope={scope}
        cancelPath={`${basePath}/new`}
        onNotFound={() => {
          message.warning('The trigger or project is no longer available.')
          navigate(basePath, { replace: true })
        }}
        onSaved={(change) => navigate(`${basePath}/${change.id}`)}
      />
    )
  }
  let notice: ReactNode = null
  if (loadingPermissions) {
    notice = <CalmLoadingPlaceholder rows={3} minHeight={176} label="Loading trigger permissions" variant="detail" />
  } else if (!canEdit) {
    notice = <Alert type="warning" showIcon message="Creating triggers requires ProjectEdit." />
  } else if (missingReleaseCreate) {
    notice = <Alert type="warning" showIcon message="Creating Git triggers requires ReleaseCreate." />
  } else if (error) {
    notice = (
      <Alert
        type="error"
        showIcon
        message={error}
        action={
          <button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" onClick={() => setReload((value) => value + 1)}>
            Retry
          </button>
        }
      />
    )
  } else if (types == null) {
    notice = <CalmLoadingPlaceholder rows={3} minHeight={176} label="Loading trigger types" variant="detail" />
  } else if (typeId) {
    notice = <Alert type="warning" showIcon message="This trigger type is unavailable." action={<Link to={`${basePath}/new`} className="text-[var(--sq-accent-text)] hover:underline">Choose a type</Link>} />
  } else if (choices.length === 0) {
    notice = <Alert type="info" showIcon message="No trigger types are available to create." />
  }

  return (
    <div className="trigger-picker-page flex min-h-full min-w-0 flex-col sq-page-enter">
      <ProjectPageHeader
        title="Create Trigger"
        breadcrumb={
          <nav aria-label="Breadcrumb" className="text-[13px]">
            <Link to={basePath} className="text-[var(--sq-accent-text)] hover:underline">All triggers</Link>
          </nav>
        }
      />
      {notice ? <div className="flex flex-col px-6 py-5">{notice}</div> : preview && (
        <div className="trigger-picker">
          <div role="radiogroup" aria-labelledby="trigger-type-label" className="trigger-picker-types">
            <h2 id="trigger-type-label" className="m-0 text-[13px] font-semibold text-[var(--sq-text-secondary)]">Trigger type</h2>
            {choices.map(({ id, triggerType, Icon }) => (
              <label key={id} className="relative cursor-pointer">
                <input
                  type="radio"
                  name="trigger-type"
                  value={id}
                  checked={preview.id === id}
                  onChange={() => setPreviewId(id)}
                  className="peer sr-only"
                />
                <span className="flex items-center gap-2 rounded-md px-3 py-2 text-[13.5px] font-medium text-[var(--sq-text-secondary)] hover:bg-[var(--sq-bg-hover)] peer-checked:bg-[var(--sq-accent-soft)] peer-checked:text-[var(--sq-accent-text)] peer-focus-visible:ring-2 peer-focus-visible:ring-squid-blue">
                  <Icon aria-hidden />
                  {formatTriggerLabel(triggerType)}
                </span>
              </label>
            ))}
          </div>
          <section className="trigger-picker-preview min-w-0" aria-labelledby="trigger-type-heading">
            <div aria-live="polite" aria-atomic="true">
              <h2 id="trigger-type-heading" className="m-0 font-semibold tracking-[-0.02em] text-[var(--sq-text-primary)]">{preview.label}</h2>
              <p className="m-0 mt-2 max-w-prose text-sm leading-relaxed text-[var(--sq-text-secondary)]">{preview.description}</p>
              <div className="my-6">
                <h3 id="trigger-example-heading" className="m-0 text-[13px] font-semibold text-[var(--sq-text-primary)]">Example</h3>
                <ol aria-labelledby="trigger-example-heading" className="trigger-example-timeline m-0 mt-2 max-w-prose list-none p-0 text-sm leading-5 text-[var(--sq-text-primary)]">
                  <li><strong>When</strong><span>{preview.example.when}</span></li>
                  <li><strong>Then</strong><span>{preview.example.then}</span></li>
                </ol>
              </div>
            </div>
            <Link to={`${basePath}/new/${preview.id}`} className="sq-btn sq-btn-primary no-underline hover:no-underline">
              Configure trigger <ArrowRightOutlined aria-hidden />
            </Link>
          </section>
        </div>
      )}
    </div>
  )
}

function TriggerDetailRoute({ scope, basePath, projectLifecycleId, edit = false }: TriggerPageProps & { edit?: boolean }) {
  const { triggerId: id } = useParams()
  const triggerId = Number(id)
  if (!Number.isSafeInteger(triggerId) || triggerId < 1) {
    return (
      <article className="flex min-h-full w-full min-w-0 flex-col bg-[var(--sq-bg-surface)] sq-page-enter">
        <ProjectPageHeader
          breadcrumb={
            <nav aria-label="Breadcrumb" className="text-[13px] text-[var(--sq-text-tertiary)]">
              <Link to={basePath} className="text-[var(--sq-accent-text)] hover:underline">Triggers</Link>
              <span aria-hidden="true" className="mx-1.5 text-[var(--sq-text-quaternary)]">/</span>
              <span aria-current="page" className="font-mono">{id}</span>
            </nav>
          }
          title="Trigger"
        />
        <div className="px-6 py-4"><Alert type="error" showIcon message="Invalid trigger ID." /></div>
      </article>
    )
  }
  return <TriggerDetail key={triggerId} projectLifecycleId={projectLifecycleId} scope={scope} basePath={basePath} triggerId={triggerId} edit={edit} />
}

function TriggerDetail({ scope, basePath, projectLifecycleId, triggerId, edit }: TriggerPageProps & { triggerId: number; edit: boolean }) {
  const navigate = useNavigate()
  const { hasPermission, loading: loadingPermissions } = usePermissions()
  const canEdit = hasPermission('ProjectEdit')
  const [trigger, setTrigger] = useState<ProjectTriggerDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const detailPath = `${basePath}/${triggerId}`

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    getProjectTrigger({ ...scope, triggerId }, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setTrigger(data)
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setTrigger(null)
        if (triggerErrorCode(err) !== 404) setError(triggerErrorMessage(err, 'Failed to load the trigger.'))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [scope, triggerId, reload])

  if (edit && !loading && !error && !trigger) return <Navigate to={basePath} replace />

  const hasConfiguration = trigger?.configuration && (trigger.triggerType !== 'Scheduled'
    || (trigger.configuration.schemaVersion === 1 && !!trigger.configuration.schedule))
  const isGitRepository = trigger?.triggerType === gitRepositoryCreateRelease.triggerType
    && trigger.actionType === gitRepositoryCreateRelease.actionType
  const registration = trigger?.isAvailable && (hasConfiguration || isGitRepository) ? findProjectTriggerType(trigger) : undefined
  if (edit && !isGitRepository && trigger && registration && canEdit) {
    return (
      <registration.Editor
        projectLifecycleId={projectLifecycleId}
        scope={scope}
        trigger={trigger}
        cancelPath={detailPath}
        onNotFound={() => {
          message.warning('The trigger or project is no longer available.')
          navigate(basePath, { replace: true })
        }}
        onSaved={(change) => {
          setTrigger((current) => current ? { ...current, ...change } : null)
          setReload((value) => value + 1)
          navigate(detailPath)
        }}
      />
    )
  }

  /**
   * Octopus has a single trigger page: opening a Git Repository trigger shows the editable
   * Name / Description / Trigger Action / History rows instead of a separate read-only summary.
   */
  if (!loading && trigger && registration && canEdit && hasPermission('ReleaseCreate') && isGitRepository) {
    return (
      <GitRepositoryTriggerEditor
        key={`${trigger.id}:${trigger.revision}`}
        projectLifecycleId={projectLifecycleId}
        scope={scope}
        trigger={trigger}
        cancelPath={basePath}
        onNotFound={() => {
          message.warning('The trigger or project is no longer available.')
          navigate(basePath, { replace: true })
        }}
        onSaved={() => {
          setLoading(true)
          setReload((value) => value + 1)
          if (edit) navigate(detailPath)
        }}
        renderActions={(current, dirty, saving) => (
          <TriggerActions
            scope={scope}
            trigger={current}
            disabled={saving}
            dirty={dirty}
            onChanged={(change) => {
              if (change.isDeleted) {
                navigate(basePath, { replace: true })
                return
              }
              setLoading(true)
              setReload((value) => value + 1)
            }}
            onLatest={(latest) => {
              if (latest) setTrigger(latest)
              else navigate(basePath, { replace: true })
            }}
          />
        )}
      />
    )
  }

  const busy = loading || (edit && loadingPermissions)
  const configurationWarning = trigger?.triggerType === 'Scheduled' && !hasConfiguration
    ? 'The trigger configuration is unavailable for editing.'
    : edit ? 'This trigger cannot be edited.' : ''
  return (
    <article className="flex min-h-full w-full min-w-0 flex-col bg-[var(--sq-bg-surface)] sq-page-enter">
      <ProjectPageHeader
        breadcrumb={
          <nav aria-label="Breadcrumb" className="text-[13px] text-[var(--sq-text-tertiary)]">
            <Link to={basePath} className="text-[var(--sq-accent-text)] hover:underline">Triggers</Link>
            <span aria-hidden="true" className="mx-1.5 text-[var(--sq-text-quaternary)]">/</span>
            <span aria-current="page" className="font-mono">#{triggerId}</span>
          </nav>
        }
        title={trigger?.name ?? `Trigger #${triggerId}`}
        badge={trigger && <TriggerStatus trigger={trigger} />}
        description={trigger && projectTriggerTypeLabel(trigger)}
        actions={!busy && canEdit && trigger && (
          <>
            {!edit && registration && !isGitRepository && (
              <button type="button" className="sq-btn sq-btn-primary" onClick={() => navigate(`${detailPath}/edit`)}>Edit</button>
            )}
            <TriggerActions
              scope={scope}
              trigger={trigger}
              onChanged={(change) => {
                if (change.isDeleted) {
                  navigate(basePath, { replace: true })
                  return
                }
                setTrigger((current) => current ? { ...current, ...change } : null)
                if (trigger.triggerType === 'Scheduled') setReload((value) => value + 1)
              }}
              onLatest={(latest) => {
                if (latest) setTrigger(latest)
                else navigate(basePath, { replace: true })
              }}
            />
          </>
        )}
      />

      {busy ? (
        <div className="px-6 py-4"><CalmLoadingPlaceholder label="Loading trigger" variant="detail" /></div>
      ) : error ? (
        <div className="px-6 py-4">
          <Alert
            type="error"
            showIcon
            message={error}
            action={
              <button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" onClick={() => setReload((value) => value + 1)}>
                Retry
              </button>
            }
          />
        </div>
      ) : trigger && (
        <>
          <TriggerSection title="Overview" headingId="trigger-overview-heading" delayMs={40}>
            <div className="px-6 py-4">
              <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 3 }}>
                {trigger.triggerType === 'Scheduled' && <Descriptions.Item label="Deployment action">{formatTriggerLabel(trigger.actionType)}</Descriptions.Item>}
                <Descriptions.Item label="Revision">{trigger.revision}</Descriptions.Item>
                <Descriptions.Item label="Execution user">{trigger.executionUserId}</Descriptions.Item>
                <Descriptions.Item label="Last checked">{formatTriggerDate(trigger.lastCheckedAt)}</Descriptions.Item>
                <Descriptions.Item label="Last outcome">{trigger.lastOutcome ?? '—'}</Descriptions.Item>
                {trigger.nextDueAt && <Descriptions.Item label="Next due">{formatTriggerDate(trigger.nextDueAt)}</Descriptions.Item>}
                {trigger.description && <Descriptions.Item label="Description" span="filled">{trigger.description}</Descriptions.Item>}
              </Descriptions>
            </div>
          </TriggerSection>

          {(registration?.Summary || configurationWarning) && (
            <TriggerSection title="Configuration" headingId="trigger-configuration-heading" delayMs={80}>
              <div className="space-y-3 px-6 py-4">
                {configurationWarning && <Alert type="warning" showIcon message={configurationWarning} />}
                {registration?.Summary && trigger.configuration && <registration.Summary configuration={trigger.configuration} />}
              </div>
            </TriggerSection>
          )}
        </>
      )}
      {!busy && (trigger && isGitRepository
        ? <GitRepositoryTriggerHistory scope={scope} trigger={trigger} />
        : <ProjectTriggerHistory {...scope} triggerId={triggerId} />)}
    </article>
  )
}

function ProjectTriggerRoutes({ spaceId, projectName, basePath }: { spaceId: number; projectName: string; basePath: string }) {
  const { project: contextProject } = useProjectContext()
  const matchedContextProject = contextProject
    && (contextProject.slug === projectName || contextProject.name === projectName)
    && contextProject.spaceId === spaceId
    ? contextProject
    : null
  const [projectLifecycleId, setProjectLifecycleId] = useState<number | undefined>(() => matchedContextProject?.lifecycleId)
  const [scope, setScope] = useState<ProjectTriggerScope | null>(() => (
    matchedContextProject ? { projectId: matchedContextProject.id, spaceId: matchedContextProject.spaceId } : null
  ))
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let cancelled = false
    setError('')
    resolveActiveProject(projectName, matchedContextProject)
      .then((project) => {
        if (cancelled) return
        if (project) {
          setScope((current) => (
            current && current.projectId === project.id && current.spaceId === project.spaceId
              ? current
              : { projectId: project.id, spaceId: project.spaceId }
          ))
          setProjectLifecycleId(project.lifecycleId)
        } else setError('Project not found.')
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(triggerErrorMessage(err, 'Failed to load the project.'))
      })
    return () => { cancelled = true }
  }, [projectName, matchedContextProject, reload])

  if (error || !scope) {
    return (
      <TriggerPage title="Triggers">
        {error ? (
          <Alert
            type="error"
            showIcon
            message={error}
            action={
              <button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" onClick={() => setReload((value) => value + 1)}>
                Retry
              </button>
            }
          />
        ) : <CalmLoadingPlaceholder rows={3} minHeight={176} label="Loading triggers" variant="grid" />}
      </TriggerPage>
    )
  }
  return (
    <Routes>
      <Route index element={<TriggerList scope={scope} basePath={basePath} />} />
      <Route path="new/:typeId?" element={<NewTrigger projectLifecycleId={projectLifecycleId} scope={scope} basePath={basePath} />} />
      <Route path=":triggerId" element={<TriggerDetailRoute projectLifecycleId={projectLifecycleId} scope={scope} basePath={basePath} />} />
      <Route path=":triggerId/edit" element={<TriggerDetailRoute projectLifecycleId={projectLifecycleId} scope={scope} basePath={basePath} edit />} />
      <Route path="*" element={<TriggerPage title="Triggers"><Alert type="error" showIcon message="Trigger page not found." /></TriggerPage>} />
    </Routes>
  )
}

export default function ProjectTriggers() {
  const { projectName = '' } = useParams()
  const { space } = useSpace()
  const basePath = `/${space.slug}/projects/${encodeURIComponent(projectName)}/triggers`
  return <ProjectTriggerRoutes key={basePath} spaceId={space.id} projectName={projectName} basePath={basePath} />
}
