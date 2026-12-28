import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom'
import { ArrowRightOutlined, DownOutlined, MoreOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons'
import { Alert, Descriptions, Dropdown, Input, Modal, Pagination, Select, message, type MenuProps } from 'antd'
import { StatusChip } from 'components/listPage/ListPage'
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
import { TriggerSection } from './TriggerSection'
import ProjectTriggerHistory from './ProjectTriggerHistory'
import ExternalFeedTriggerDetail, { type ExternalFeedTriggerDetailHandle } from './ExternalFeedTriggerDetail'
import { externalFeedCreateRelease } from './externalFeedTriggerModel'
import { findProjectTriggerType, projectTriggerTypeLabel, projectTriggerTypes } from './projectTriggerTypes'
import { formatTriggerDate, formatTriggerLabel, missingTriggerActionPermissions, triggerErrorCode, triggerErrorMessage, TRIGGER_PAGE_SIZE } from './projectTriggerUi'
import './triggerTypePicker.css'

interface TriggerPageProps {
  scope: ProjectTriggerScope
  basePath: string
  projectLifecycleId?: number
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
      <StatusChip tone={!trigger.isAvailable ? 'warning' : trigger.isDisabled ? 'neutral' : 'success'}>
        {!trigger.isAvailable ? 'Unavailable' : trigger.isDisabled ? 'Disabled' : 'Enabled'}
      </StatusChip>
    </span>
  )
}

function TriggerActions({
  scope, trigger, onChanged, onLatest, compact = false, confirmDiscard, missingPermissions, disabled = false,
}: {
  scope: ProjectTriggerScope
  trigger: ProjectTriggerSummary
  onChanged: (change: ProjectTriggerChange) => void
  onLatest: (latest: ProjectTriggerDetail | null) => void
  compact?: boolean
  confirmDiscard?: () => Promise<boolean>
  missingPermissions: string[]
  /** The page is saving: never start a trigger operation while its revision is being written. */
  disabled?: boolean
}) {
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const toggle: ProjectTriggerAction = trigger.isDisabled ? 'enable' : 'disable'
  const enableBlockedReason = !trigger.isAvailable
    ? trigger.unavailableReason || 'This trigger type or action is unavailable on the connected Squid Engine.'
    : missingPermissions.length > 0 ? 'Enabling requires ' + missingPermissions.join(' and ') + '.' : undefined
  const toggleBlocked = toggle === 'enable' && !!enableBlockedReason
  // Deleting is intentionally limited to the detail page; the list only offers enable/disable.
  const canDelete = !compact
  const key = { ...scope, triggerId: trigger.id }

  const run = async () => {
    if (saving || deleting || disabled || toggleBlocked) return
    setSaving(true)
    try {
      if (confirmDiscard && !(await confirmDiscard())) return
      const change = await changeProjectTrigger(toggle, { ...key, expectedRevision: trigger.revision })
      message.success(`Trigger ${toggle === 'enable' ? 'enabled' : 'disabled'}.`)
      onChanged(change)
    } catch (err) {
      const text = triggerErrorMessage(err, 'Trigger operation failed.')
      if (triggerErrorCode(err) === 404) {
        onLatest(null)
        message.warning('This trigger is no longer available.')
        return
      }
      if (triggerErrorCode(err) !== 409) {
        message.error(text)
        return
      }
      try {
        const latest = await getProjectTrigger(key)
        onLatest(latest)
        message.warning(`${text} Latest revision is ${latest.revision}. Review the trigger before trying again.`)
      } catch (refreshError) {
        if (triggerErrorCode(refreshError) === 404) {
          onLatest(null)
          message.warning('This trigger is no longer available. Its history can still be opened.')
        } else {
          message.error(`${text} ${triggerErrorMessage(refreshError, 'Failed to load the latest revision.')}`)
        }
      }
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (deleting || disabled) return
    setDeleting(true)
    setDeleteError('')
    try {
      const change = await changeProjectTrigger('delete', { ...key, expectedRevision: trigger.revision })
      setConfirmDelete(false)
      message.success('Trigger deleted.')
      onChanged(change)
    } catch (err) {
      const text = triggerErrorMessage(err, 'Failed to delete the trigger.')
      if (triggerErrorCode(err) === 404) {
        setConfirmDelete(false)
        onLatest(null)
        message.warning('This trigger is no longer available.')
        return
      }
      if (triggerErrorCode(err) !== 409) {
        setDeleteError(text)
        return
      }
      try {
        const latest = await getProjectTrigger(key)
        onLatest(latest)
        setConfirmDelete(false)
        message.warning(`${text} Latest revision is ${latest.revision}. Review the trigger before trying again.`)
      } catch (refreshError) {
        if (triggerErrorCode(refreshError) === 404) {
          onLatest(null)
          setConfirmDelete(false)
          message.warning('This trigger is no longer available.')
        } else {
          setDeleteError(`${text} ${triggerErrorMessage(refreshError, 'Failed to load the latest revision.')}`)
        }
      }
    } finally {
      setDeleting(false)
    }
  }

  const items: NonNullable<MenuProps['items']> = [{
    key: toggle,
    label: toggleBlocked ? (
      <span className="block max-w-[260px] whitespace-normal">
        Enable <span className="block text-xs">{enableBlockedReason}</span>
      </span>
    ) : toggle === 'enable' ? 'Enable' : 'Disable',
    disabled: toggleBlocked,
    onClick: () => void run(),
  }]
  if (canDelete) {
    items.push({
      key: 'delete',
      label: 'Delete',
      danger: true,
      onClick: () => {
        setDeleteError('')
        setConfirmDelete(true)
      },
    })
  }
  return (
    <>
      <Dropdown trigger={['click']} placement="bottomRight" disabled={disabled || saving || deleting} menu={{ items }}>
        {compact ? (
          <button type="button" className="sq-btn sq-btn-icon" aria-label={`Actions for ${trigger.name}`}>
            <MoreOutlined />
          </button>
        ) : (
          <button type="button" className="sq-btn sq-btn-secondary" aria-haspopup="menu">
            Actions <DownOutlined aria-hidden className="text-[10px]" />
          </button>
        )}
      </Dropdown>
      {canDelete && <Modal
        open={confirmDelete}
        title="Delete trigger"
        okText="Delete"
        okButtonProps={{ danger: true }}
        cancelButtonProps={{ disabled: deleting }}
        confirmLoading={deleting}
        closable={!deleting}
        maskClosable={!deleting}
        onOk={() => void remove()}
        onCancel={() => { if (!deleting) setConfirmDelete(false) }}
      >
        <p className="my-3">Delete <strong>{trigger.name}</strong>?</p>
        <p className="m-0 text-[var(--sq-text-secondary)]">Run history remains available after deletion.</p>
        {deleteError && <Alert type="error" showIcon message={deleteError} className="mt-3" />}
      </Modal>}
    </>
  )
}

function TriggerList({ scope, basePath }: TriggerPageProps) {
  const navigate = useNavigate()
  const { hasPermission } = usePermissions()
  const canEdit = hasPermission('ProjectEdit')
  const [filterText, setFilterText] = useState('')
  const [pageIndex, setPageIndex] = useState(1)
  const [pageSize, setPageSize] = useState(TRIGGER_PAGE_SIZE)
  const [result, setResult] = useState<ProjectTriggerPage<ProjectTriggerSummary>>({ totalCount: 0, items: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const keyword = filterText.trim().toLowerCase()
  const isFiltering = keyword.length > 0
  const requestPageIndex = isFiltering ? 1 : pageIndex
  const requestPageSize = isFiltering ? 100 : pageSize
  const matchingItems = isFiltering
    ? result.items.filter((trigger) => trigger.name.toLowerCase().includes(keyword))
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
      // The list API only supports pagination. Read every page for project-wide name filtering.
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
    if (change.isDeleted) {
      setReload((value) => value + 1)
      return
    }
    if (trigger.triggerType !== externalFeedCreateRelease.triggerType) setReload((value) => value + 1)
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

  return (
    <div className="flex min-h-full min-w-0 flex-col sq-page-enter">
      <ProjectPageHeader
        title="Triggers"
        badge={!loading && !error && result.totalCount > 0 && (
          <span className="rounded-full bg-[var(--sq-bg-subtle)] px-2.5 py-0.5 text-[12px] font-medium tabular-nums text-[var(--sq-text-secondary)]">
            {result.totalCount}
          </span>
        )}
        actions={canEdit && (
          <button type="button" className="sq-btn sq-btn-primary" onClick={() => navigate(`${basePath}/new`)}>
            <PlusOutlined aria-hidden />
            <span>Create Trigger</span>
          </button>
        )}
      />

      <div className="flex flex-wrap items-center gap-3 border-b border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)]/40 px-6 py-3">
        <div className="w-full sm:w-[300px]">
          <Input
            aria-label="Filter by name"
            placeholder="Filter by name…"
            prefix={<SearchOutlined aria-hidden className="text-[var(--sq-text-quaternary)]" />}
            allowClear
            value={filterText}
            onChange={(event) => {
              setFilterText(event.target.value)
              setPageIndex(1)
            }}
          />
        </div>
        <Select
          aria-label="Page size"
          className="w-[124px] sm:ml-auto"
          value={pageSize}
          options={[TRIGGER_PAGE_SIZE, 50, 100].map((size) => ({ value: size, label: `${size} / page` }))}
          onChange={(size) => {
            setPageSize(size)
            setPageIndex(1)
          }}
        />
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
        <div className="sq-data-enter flex flex-col items-center px-6 py-16 text-center">
          <div className="text-[14.5px] font-semibold text-[var(--sq-text-primary)]">
            {isFiltering
              ? 'No triggers match this name.'
              : 'No triggers configured. Create a trigger to deploy a release or watch an external feed.'}
          </div>
          <p className="m-0 mt-1 max-w-[440px] text-[13px] text-[var(--sq-text-tertiary)]">
            {isFiltering
              ? 'Try clearing your filter to see all triggers in this project.'
              : 'Automatically create or deploy releases on a schedule or when deployment targets change.'}
          </p>
          {isFiltering ? (
            <button type="button" className="sq-btn sq-btn-neutral mt-4" onClick={() => { setFilterText(''); setPageIndex(1) }}>
              Clear filter
            </button>
          ) : canEdit ? (
            <Link to={`${basePath}/new`} className="sq-btn sq-btn-secondary mt-4 no-underline hover:no-underline">
              <PlusOutlined aria-hidden />
              <span>Add your first trigger</span>
            </Link>
          ) : null}
        </div>
      ) : (
        <section aria-label="Trigger list" className="sq-data-enter">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] table-fixed border-collapse">
              <colgroup>
                <col className="w-1/4" />
                <col className="w-[17%]" />
                <col />
                <col className="w-28" />
                {canEdit && <col className="w-24" />}
              </colgroup>
              <thead className="border-b border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)]/40 text-left text-[11px] uppercase tracking-[0.06em] text-[var(--sq-text-tertiary)] [&_th]:py-2.5 [&_th]:font-semibold">
                <tr>
                  <th scope="col" className="pl-6 pr-2">Name</th>
                  <th scope="col" className="px-3">Type</th>
                  <th scope="col" className="px-3">Trigger action</th>
                  <th scope="col" className="px-3">Status</th>
                  {canEdit && <th scope="col" className="pl-2 pr-6 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="text-[13px] text-[var(--sq-text-secondary)] [&_td]:py-3.5 [&_td]:align-top">
                {visibleItems.map((trigger) => {
                  const ActionSummary = findProjectTriggerType(trigger)?.ActionSummary
                  const missingPermissions = missingTriggerActionPermissions(hasPermission, trigger.actionType)
                  return (
                    <tr key={trigger.id} className="border-b border-[var(--sq-border-hairline)] last:border-b-0 transition-colors hover:bg-[var(--sq-bg-hover)]">
                      <td className="break-words pl-6 pr-2">
                        <Link to={`${basePath}/${trigger.id}`} className="text-[15px] font-semibold text-[var(--sq-text-primary)] no-underline hover:text-[var(--sq-accent-text)]">
                          {trigger.name}
                        </Link>
                        {trigger.description && <div className="mt-1 text-[12px] text-[var(--sq-text-tertiary)]">{trigger.description}</div>}
                      </td>
                      <td className="break-words px-3">{formatTriggerLabel(trigger.triggerType)}</td>
                      <td className="break-words px-3">{ActionSummary ? <ActionSummary trigger={trigger} /> : formatTriggerLabel(trigger.actionType)}</td>
                      <td className="px-3"><TriggerStatus trigger={trigger} /></td>
                      {canEdit && (
                        <td className="pl-2 pr-6 text-right">
                          <TriggerActions compact scope={scope} trigger={trigger} missingPermissions={missingPermissions} onChanged={(change) => onChanged(trigger, change)} onLatest={onLatest} />
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {total > pageSize && (
            <Pagination
              className="border-t border-[var(--sq-border-hairline)] px-6 py-4"
              align="center"
              current={currentPage}
              pageSize={pageSize}
              total={total}
              showSizeChanger={false}
              onChange={setPageIndex}
            />
          )}
        </section>
      )}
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
  const available = projectTriggerTypes.filter((type) => (
    supported.has(type) || type.triggerType === externalFeedCreateRelease.triggerType
  ))
  const choices = available.map((type) => ({
    id: type.id,
    label: type.label,
    description: type.description,
    example: type.example,
    triggerType: type.triggerType,
    Icon: type.Icon,
    registration: type,
    supported: supported.has(type),
  }))
  const preview = choices.find((choice) => choice.id === previewId) ?? choices.find((choice) => choice.supported) ?? choices[0]
  const selected = choices.find((choice) => choice.id === typeId)
  const permittedTypes = useMemo(() => types?.filter((type) =>
    missingTriggerActionPermissions(hasPermission, type.actionType).length === 0,
  ), [types, hasPermission])
  // A single permitted action is enough to open a multi-action editor.
  const selectedMissing = selected ? (types ?? [])
    .filter((type) => findProjectTriggerType(type) === selected.registration)
    .map((type) => missingTriggerActionPermissions(hasPermission, type.actionType))
    .sort((a, b) => a.length - b.length)[0] ?? [] : []
  if (selected?.supported && canEdit && !loadingPermissions && selectedMissing.length === 0) {
    return (
      <selected.registration.Editor
        key={selected.id}
        availableTypes={permittedTypes}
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
  } else if (selected?.supported && selectedMissing.length > 0) {
    notice = (
      <Alert
        type="warning"
        showIcon
        message={`Creating this trigger needs ${selectedMissing.join(' and ')} in addition to ProjectEdit.`}
      />
    )
  } else if (typeId && !selected) {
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
            {choices.map(({ id, Icon, triggerType }) => (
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
            {preview.supported ? (
              <Link to={`${basePath}/new/${preview.id}`} className="sq-btn sq-btn-primary no-underline hover:no-underline">
                Configure trigger <ArrowRightOutlined aria-hidden />
              </Link>
            ) : (
              <Alert type="warning" showIcon message="External Feed triggers are unavailable on the connected Squid Engine." />
            )}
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
  const detailRef = useRef<ExternalFeedTriggerDetailHandle>(null)
  const [detailDirty, setDetailDirty] = useState(false)
  const [detailSaving, setDetailSaving] = useState(false)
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
        setError(triggerErrorCode(err) === 404
          ? 'Trigger not found in this project or space. Return to All triggers to select another trigger.'
          : triggerErrorMessage(err, 'Failed to load the trigger.'))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [scope, triggerId, reload])

  if (edit && !loading && !error && !trigger) return <Navigate to={basePath} replace />

  const hasConfiguration = trigger?.configuration && (trigger.triggerType !== 'Scheduled'
    || (trigger.configuration.schemaVersion === 1 && !!trigger.configuration.schedule))
  const canRepairConfiguration = trigger?.triggerType === externalFeedCreateRelease.triggerType
    && trigger.actionType === externalFeedCreateRelease.actionType
  const registration = trigger?.isAvailable && (hasConfiguration || canRepairConfiguration)
    ? findProjectTriggerType(trigger)
    : undefined
  const isExternalFeed = trigger?.triggerType === externalFeedCreateRelease.triggerType
    && trigger.actionType === externalFeedCreateRelease.actionType
  // Enabling/editing re-validates the action on the server; show missing extra permissions instead of letting a click answer 403.
  const missingActionPermissions = trigger ? missingTriggerActionPermissions(hasPermission, trigger.actionType) : []
  const canEnable = missingActionPermissions.length === 0
  if (edit && trigger && registration && canEdit && canEnable) {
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

  const busy = loading || (edit && loadingPermissions)
  const configurationWarning = trigger?.triggerType === 'Scheduled' && !hasConfiguration
    ? 'The trigger configuration is unavailable for editing.'
    : trigger && registration && canRepairConfiguration && !hasConfiguration
      ? 'This trigger has no usable configuration. Select a channel and package references to replace it.'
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
        badge={trigger && (
          <span className="inline-flex flex-wrap items-center gap-2">
            <TriggerStatus trigger={trigger} />
            {isExternalFeed && detailDirty && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200/90 bg-amber-50 px-2.5 py-0.5 text-[11.5px] font-medium text-amber-700 animate-fade-in">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                Unsaved
              </span>
            )}
          </span>
        )}
        description={trigger && projectTriggerTypeLabel(trigger)}
        actions={!busy && !error && trigger && (isExternalFeed || canEdit) && (
          <>
            {isExternalFeed ? (
              <>
                <div className="mr-1 inline-flex items-center rounded-lg border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] p-0.5">
                  <button
                    type="button"
                    className="cursor-pointer rounded-[6px] border-0 bg-transparent px-2.5 py-1 text-[11.5px] font-medium text-[var(--sq-text-secondary)] transition-colors hover:bg-[var(--sq-bg-surface)] hover:text-[var(--sq-text-primary)]"
                    onClick={() => detailRef.current?.expandAll()}
                  >
                    Expand all
                  </button>
                  <span className="h-3 w-px bg-[var(--sq-border-hairline)]" aria-hidden />
                  <button
                    type="button"
                    className="cursor-pointer rounded-[6px] border-0 bg-transparent px-2.5 py-1 text-[11.5px] font-medium text-[var(--sq-text-secondary)] transition-colors hover:bg-[var(--sq-bg-surface)] hover:text-[var(--sq-text-primary)]"
                    onClick={() => detailRef.current?.collapseAll()}
                  >
                    Collapse all
                  </button>
                </div>
                {canEdit && registration && <button
                  type="button"
                  className="sq-btn sq-btn-primary min-w-[76px]"
                  disabled={!detailDirty || detailSaving || !canEnable}
                  aria-busy={detailSaving}
                  onClick={() => { void detailRef.current?.save() }}
                >
                  {detailSaving ? <><span className="sq-btn-spinner" aria-hidden />Saving…</> : 'Save'}
                </button>}
              </>
            ) : !edit && registration && canEnable && (
              <button type="button" className="sq-btn sq-btn-primary" onClick={() => navigate(`${detailPath}/edit`)}>Edit</button>
            )}
            {canEdit && <TriggerActions
              scope={scope}
              trigger={trigger}
              missingPermissions={missingActionPermissions}
              disabled={detailSaving}
              confirmDiscard={detailDirty ? () => new Promise<boolean>((resolve) => {
                Modal.confirm({
                  title: 'Discard unsaved changes?',
                  content: 'Enabling or disabling this trigger reloads it and discards your edits.',
                  okText: 'Discard changes',
                  okButtonProps: { danger: true },
                  cancelText: 'Keep editing',
                  onOk: () => resolve(true),
                  onCancel: () => resolve(false),
                })
              }) : undefined}
              onChanged={(change) => {
                if (change.isDeleted) {
                  navigate(basePath, { replace: true })
                  return
                }
                setTrigger((current) => current ? { ...current, ...change } : null)
                setReload((value) => value + 1)
              }}
              onLatest={(latest) => {
                if (latest) setTrigger(latest)
                else navigate(basePath, { replace: true })
              }}
            />}
          </>
        )}
      />

      {trigger && !trigger.isAvailable && trigger.unavailableReason && (
        <div className="px-6 pt-4">
          <Alert type="warning" showIcon message={trigger.unavailableReason} />
        </div>
      )}

      {trigger?.isAvailable && missingActionPermissions.length > 0 && (
        <div className="px-6 pt-4">
          <Alert
            type="warning"
            showIcon
            message={`This trigger needs ${missingActionPermissions.join(' and ')} to create or enable it.`}
          />
        </div>
      )}

      {busy ? (
        <div className="px-6 py-4"><CalmLoadingPlaceholder label="Loading trigger" variant="detail" /></div>
      ) : error ? (
        <div className="px-6 pb-4">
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
      ) : trigger && isExternalFeed ? (
        <ExternalFeedTriggerDetail
          ref={detailRef}
          trigger={trigger}
          scope={scope}
          projectLifecycleId={projectLifecycleId}
          canEdit={canEdit && trigger.isAvailable && canEnable}
          configurationWarning={configurationWarning}
          onDirtyChange={setDetailDirty}
          onSavingChange={setDetailSaving}
          onSaved={() => {
            setLoading(true)
            setReload((value) => value + 1)
          }}
          onNotFound={() => {
            message.warning('The trigger or project is no longer available.')
            navigate(basePath, { replace: true })
          }}
        />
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
                {registration?.Summary && trigger.configuration && <registration.Summary configuration={trigger.configuration} trigger={trigger} scope={scope} />}
              </div>
            </TriggerSection>
          )}
        </>
      )}
      {!busy && !isExternalFeed && <ProjectTriggerHistory {...scope} triggerId={triggerId} />}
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
      <Route path="new/:typeId" element={<NewTrigger projectLifecycleId={projectLifecycleId} scope={scope} basePath={basePath} />} />
      <Route path="new" element={<NewTrigger projectLifecycleId={projectLifecycleId} scope={scope} basePath={basePath} />} />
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
