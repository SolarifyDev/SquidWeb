import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom'
import { ArrowRightOutlined, DownOutlined, MoreOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons'
import { Alert, Button, Descriptions, Dropdown, Input, Pagination, Select, Space, Spin, Tag, message } from 'antd'
import { CalmLoadingPlaceholder } from 'components/ui/SmoothLoading'
import { usePermissions } from 'contexts/PermissionContext'
import { useSpace } from 'contexts/SpaceContext'
import { getProjects } from 'pages/apis/project'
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
import { ProjectPageHeader } from './ProjectPageHeader'
import { ProjectDetailHeader, ProjectDetailSection } from './ProjectDetailLayout'
import ProjectTriggerHistory from './ProjectTriggerHistory'
import ExternalFeedTriggerDetail, { type ExternalFeedTriggerDetailHandle } from './ExternalFeedTriggerDetail'
import { externalFeedCreateRelease } from './externalFeedTriggerModel'
import { findProjectTriggerType, projectTriggerTypeLabel, projectTriggerTypes } from './projectTriggerTypes'
import { formatTriggerDate, formatTriggerLabel, triggerErrorCode, triggerErrorMessage, TRIGGER_PAGE_SIZE } from './projectTriggerUi'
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
    <Space size={[0, 4]} wrap>
      <Tag color={trigger.isDisabled ? undefined : 'green'}>{trigger.isDisabled ? 'Disabled' : 'Enabled'}</Tag>
      {!trigger.isAvailable && <Tag color="orange">Unavailable</Tag>}
    </Space>
  )
}

function TriggerActions({
  scope, trigger, onChanged, onLatest, compact = false,
}: {
  scope: ProjectTriggerScope
  trigger: ProjectTriggerSummary
  onChanged: (change: ProjectTriggerChange) => void
  onLatest: (latest: ProjectTriggerDetail | null) => void
  compact?: boolean
}) {
  const [saving, setSaving] = useState(false)
  const toggle: ProjectTriggerAction = trigger.isDisabled ? 'enable' : 'disable'
  const canToggle = !trigger.isDisabled || trigger.isAvailable
  const key = { ...scope, triggerId: trigger.id }

  const run = async () => {
    if (saving) return
    setSaving(true)
    try {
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

  if (!canToggle) return null

  return (
    <Dropdown
      trigger={['click']}
      placement="bottomRight"
      menu={{
        items: [{
          key: toggle,
          label: toggle === 'enable' ? 'Enable' : 'Disable',
          onClick: () => void run(),
        }],
      }}
    >
      {compact ? (
        <Button
          type="text"
          loading={saving}
          icon={<MoreOutlined style={{ transform: 'rotate(90deg)' }} />}
          aria-label={`Actions for ${trigger.name}`}
        />
      ) : (
        <button type="button" className="sq-btn sq-btn-secondary" aria-haspopup="menu" disabled={saving} aria-busy={saving}>
          Actions <DownOutlined aria-hidden className="text-[10px]" />
        </button>
      )}
    </Dropdown>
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
      navigate(`${basePath}/${trigger.id}`)
      return
    }
    setReload((value) => value + 1)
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
          <Alert type="error" showIcon message={error} action={<Button onClick={() => setReload((value) => value + 1)}>Retry</Button>} />
        </div>
      ) : loading ? (
        <div className="px-6 py-5">
          <CalmLoadingPlaceholder rows={3} minHeight={176} label="Loading triggers" variant="grid" />
        </div>
      ) : visibleItems.length === 0 ? (
        <div className="sq-data-enter px-6 py-16 text-center text-[14.5px] font-semibold text-[var(--sq-text-primary)]">
          {isFiltering ? 'No triggers match this name.' : 'No triggers configured.'}
        </div>
      ) : (
        <section aria-label="Trigger list" className="sq-data-enter">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] table-fixed border-collapse">
              <colgroup>
                <col className="w-1/4" />
                <col className="w-[16%]" />
                <col className="w-[14%]" />
                <col />
                {canEdit && <col className="w-12" />}
              </colgroup>
              <thead className="border-b border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)]/40 text-left text-[11px] uppercase tracking-[0.06em] text-[var(--sq-text-tertiary)] [&_th]:py-2.5 [&_th]:font-semibold">
                <tr>
                  <th scope="col" className="pl-6 pr-2">Name</th>
                  <th scope="col" className="px-3">Type</th>
                  <th scope="col" className="px-3">Channel</th>
                  <th scope="col" className="px-3">Trigger action</th>
                  {canEdit && <th scope="col" className="w-12 pl-2 pr-6"><span className="sr-only">Actions</span></th>}
                </tr>
              </thead>
              <tbody className="text-[13px] text-[var(--sq-text-secondary)] [&_td]:py-3.5 [&_td]:align-top">
                {visibleItems.map((trigger) => {
                  const registration = findProjectTriggerType(trigger)
                  const ActionSummary = registration?.ActionSummary
                  const TypeIcon = registration?.Icon
                  return (
                    <tr key={trigger.id} className="border-b border-[var(--sq-border-hairline)] last:border-b-0 transition-colors hover:bg-[var(--sq-bg-hover)]">
                      <td className="break-words pl-6 pr-2">
                        <Link to={`${basePath}/${trigger.id}`} className="text-[15px] font-semibold text-[var(--sq-text-primary)] no-underline hover:text-[var(--sq-accent-text)]">
                          {trigger.name}
                        </Link>
                        {trigger.description && <div className="mt-1 text-[12px] text-[var(--sq-text-tertiary)]">{trigger.description}</div>}
                      </td>
                      <td className="break-words px-3">
                        <span className="inline-flex items-center gap-2 text-[var(--sq-text-secondary)]">
                          {TypeIcon && (
                            <span className="inline-flex h-5 w-5 items-center justify-center rounded-[5px] bg-black/[0.06] text-[var(--sq-text-tertiary)]">
                              <TypeIcon aria-hidden className="text-[12px]" />
                            </span>
                          )}
                          {formatTriggerLabel(trigger.triggerType)}
                        </span>
                      </td>
                      <td className="break-words px-3">
                        {trigger.channelName || trigger.channelId ? (
                          <span className="inline-flex items-center rounded-full bg-black/[0.06] px-2.5 py-0.5 text-[12px] font-medium text-[var(--sq-text-secondary)]">
                            {trigger.channelName ?? `#${trigger.channelId}`}
                          </span>
                        ) : '—'}
                      </td>
                      <td className="break-words px-3">{ActionSummary ? <ActionSummary trigger={trigger} /> : formatTriggerLabel(trigger.actionType)}</td>
                      {canEdit && (
                        <td className="pl-2 pr-6 text-right">
                          <TriggerActions compact scope={scope} trigger={trigger} onChanged={(change) => onChanged(trigger, change)} onLatest={onLatest} />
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
  const { typeId, variantId } = useParams()
  const navigate = useNavigate()
  const { hasPermission, loading: loadingPermissions } = usePermissions()
  const canEdit = hasPermission('ProjectEdit')
  const [types, setTypes] = useState<ProjectTriggerType[] | null>(null)
  const [previewId, setPreviewId] = useState(variantId ? `${typeId}/${variantId}` : typeId)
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
  const available = projectTriggerTypes.filter((type) => supported.has(type))
  const choices = available.flatMap((type) => {
    const entries = type.variants?.length ? type.variants : [undefined]
    return entries.map((variant) => ({
      id: variant ? `${type.id}/${variant.id}` : type.id,
      label: variant?.label ?? type.label,
      description: variant?.description ?? type.description,
      example: type.example,
      triggerType: type.triggerType,
      Icon: type.Icon,
      registration: type,
      variant,
    }))
  })
  const requestedId = variantId ? `${typeId}/${variantId}` : typeId
  const preview = choices.find((choice) => choice.id === previewId) ?? choices[0]
  const selected = choices.find((choice) => choice.id === requestedId)
  if (selected && canEdit) {
    return (
      <selected.registration.Editor
        key={selected.id}
        availableTypes={types ?? undefined}
        projectLifecycleId={projectLifecycleId}
        scope={scope}
        cancelPath={`${basePath}/new`}
        variant={selected.variant}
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
    notice = <Spin />
  } else if (!canEdit) {
    notice = <Alert type="warning" showIcon message="Creating triggers requires ProjectEdit." />
  } else if (error) {
    notice = <Alert type="error" showIcon message={error} action={<Button onClick={() => setReload((value) => value + 1)}>Retry</Button>} />
  } else if (types == null) {
    notice = <Spin />
  } else if (typeId) {
    notice = <Alert type="warning" showIcon message="This trigger type is unavailable." action={<Link to={`${basePath}/new`}>Choose a type</Link>} />
  } else if (choices.length === 0) {
    notice = <Alert type="info" showIcon message="No trigger types are available to create." />
  }

  return (
    <div className="trigger-picker-page flex min-h-full min-w-0 flex-col sq-page-enter">
      <ProjectPageHeader
        title="Create Trigger"
        breadcrumb={
          <nav aria-label="Breadcrumb" className="text-[13px]">
            <Link to={basePath} className="text-squid-blue hover:underline">All triggers</Link>
          </nav>
        }
      />
      {notice ? <div className="flex flex-col px-6 py-5">{notice}</div> : preview && (
        <div className="trigger-picker">
          <div role="radiogroup" aria-labelledby="trigger-type-label" className="trigger-picker-types">
            <h2 id="trigger-type-label" className="m-0 text-[13px] font-semibold text-[var(--sq-text-secondary)]">Trigger type</h2>
            {choices.map(({ id, Icon, label, triggerType, variant }) => (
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
                  {variant ? label : formatTriggerLabel(triggerType)}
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
            <Link to={`${basePath}/new/${preview.id}`} className="sq-btn sq-btn-primary">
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
      <article className="min-h-full w-full bg-[var(--sq-bg-surface)]">
        <ProjectDetailHeader backTo={basePath} backLabel="Triggers" current={id} title="Trigger" />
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
  if (edit && trigger && registration && canEdit) {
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
    <article className="min-h-full w-full animate-step-enter bg-[var(--sq-bg-surface)]">
      <ProjectDetailHeader
        backTo={basePath}
        backLabel="Triggers"
        current={`#${triggerId}`}
        title={trigger?.name ?? `Trigger #${triggerId}`}
        meta={trigger && !isExternalFeed && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <TriggerStatus trigger={trigger} />
            <span>{projectTriggerTypeLabel(trigger)}</span>
          </div>
        )}
        actions={!busy && canEdit && trigger && (
          <>
            {isExternalFeed ? (
              registration ? (
                <button
                  type="button"
                  className="sq-btn sq-btn-primary"
                  disabled={!detailDirty || detailSaving}
                  aria-busy={detailSaving}
                  onClick={() => { void detailRef.current?.save() }}
                >
                  {detailSaving ? 'Saving…' : 'Save'}
                </button>
              ) : null
            ) : !edit && registration && (
              <button type="button" className="sq-btn sq-btn-primary" onClick={() => navigate(`${detailPath}/edit`)}>Edit</button>
            )}
            <TriggerActions
              compact
              scope={scope}
              trigger={trigger}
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
            />
          </>
        )}
      />

      {busy ? (
        <div className="px-6 py-4"><CalmLoadingPlaceholder label="Loading trigger" variant="detail" /></div>
      ) : error ? (
        <div className="px-6 pb-4">
          <Alert type="error" showIcon message={error} action={<Button onClick={() => setReload((value) => value + 1)}>Retry</Button>} />
        </div>
      ) : trigger && isExternalFeed ? (
        <ExternalFeedTriggerDetail
          ref={detailRef}
          trigger={trigger}
          scope={scope}
          projectLifecycleId={projectLifecycleId}
          canEdit={canEdit && trigger.isAvailable}
          configurationWarning={configurationWarning}
          onDirtyChange={setDetailDirty}
          onSavingChange={setDetailSaving}
          onSaved={() => setReload((value) => value + 1)}
        />
      ) : trigger && (
        <>
          <ProjectDetailSection title="Overview" headingId="trigger-overview-heading" delayMs={40}>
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
          </ProjectDetailSection>

          {(registration?.Summary || configurationWarning) && (
            <ProjectDetailSection title="Configuration" headingId="trigger-configuration-heading" delayMs={80}>
              <div className="space-y-3 px-6 py-4">
                {configurationWarning && <Alert type="warning" showIcon message={configurationWarning} />}
                {registration?.Summary && trigger.configuration && <registration.Summary configuration={trigger.configuration} trigger={trigger} scope={scope} />}
              </div>
            </ProjectDetailSection>
          )}
        </>
      )}
      {!isExternalFeed && <ProjectTriggerHistory {...scope} triggerId={triggerId} />}
    </article>
  )
}

function ProjectTriggerRoutes({ spaceId, projectName, basePath }: { spaceId: number; projectName: string; basePath: string }) {
  const [projectLifecycleId, setProjectLifecycleId] = useState<number>()
  const [scope, setScope] = useState<ProjectTriggerScope | null>(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setError('')
    getProjects({ spaceId, keyword: projectName, pageSize: 1000 }, { signal: controller.signal })
      .then(({ projects }) => {
        if (controller.signal.aborted) return
        const project = projects.find((item) => item.slug === projectName)
          ?? projects.find((item) => item.name === projectName)
        if (project) {
          setScope({ projectId: project.id, spaceId: project.spaceId })
          setProjectLifecycleId(project.lifecycleId)
        } else setError('Project not found.')
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(triggerErrorMessage(err, 'Failed to load the project.'))
      })
    return () => controller.abort()
  }, [projectName, spaceId, reload])

  if (error || !scope) {
    return (
      <TriggerPage title="Triggers">
        {error ? <Alert type="error" showIcon message={error} action={<Button onClick={() => setReload((value) => value + 1)}>Retry</Button>} />
          : <CalmLoadingPlaceholder rows={3} minHeight={176} label="Loading triggers" variant="grid" />}
      </TriggerPage>
    )
  }
  return (
    <Routes>
      <Route index element={<TriggerList scope={scope} basePath={basePath} />} />
      <Route path="new/:typeId" element={<NewTrigger projectLifecycleId={projectLifecycleId} scope={scope} basePath={basePath} />} />
      <Route path="new/:typeId/:variantId" element={<NewTrigger projectLifecycleId={projectLifecycleId} scope={scope} basePath={basePath} />} />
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
