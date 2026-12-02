import { useEffect, useState, type ReactNode } from 'react'
import { Link, Route, Routes, useNavigate, useParams } from 'react-router-dom'
import { MoreOutlined, SearchOutlined } from '@ant-design/icons'
import { Alert, Button, Descriptions, Dropdown, Input, Modal, Space, Spin, Table, Tag, message, type TableColumnsType } from 'antd'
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
import ProjectTriggerHistory from './ProjectTriggerHistory'
import { externalFeedCreateRelease } from './externalFeedTriggerModel'
import { findProjectTriggerType, projectTriggerTypeLabel, projectTriggerTypes } from './projectTriggerTypes'
import { formatTriggerDate, formatTriggerLabel, triggerErrorCode, triggerErrorMessage, TRIGGER_PAGE_SIZE } from './projectTriggerUi'

interface TriggerPageProps {
  scope: ProjectTriggerScope
  basePath: string
}

const actionLabels: Record<ProjectTriggerAction, string> = {
  enable: 'Enable',
  disable: 'Disable',
  delete: 'Delete',
}

function TriggerPage({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-full min-w-0 flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-5 py-4">
        <h1 className="m-0 min-w-0 break-words text-2xl font-semibold text-slate-800">{title}</h1>
        {actions}
      </header>
      {children}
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
  const [action, setAction] = useState<ProjectTriggerAction | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const toggle = trigger.isDisabled ? 'enable' : 'disable'
  const actions: ProjectTriggerAction[] = !trigger.isDisabled || trigger.isAvailable ? [toggle, 'delete'] : ['delete']
  const key = { ...scope, triggerId: trigger.id }

  const selectAction = (next: ProjectTriggerAction) => {
    setError('')
    setAction(next)
  }

  const submit = async () => {
    if (!action || saving) return
    setSaving(true)
    setError('')
    try {
      const change = await changeProjectTrigger(action, { ...key, expectedRevision: trigger.revision })
      setAction(null)
      message.success(`Trigger ${{ enable: 'enabled', disable: 'disabled', delete: 'deleted' }[action]}.`)
      onChanged(change)
    } catch (err) {
      const text = triggerErrorMessage(err, 'Trigger operation failed.')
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

  return (
    <>
      {compact ? (
        <Dropdown
          trigger={['click']}
          menu={{
            items: actions.map((item) => ({
              key: item, label: actionLabels[item], danger: item === 'delete', onClick: () => selectAction(item),
            })),
          }}
        >
          <Button type="text" icon={<MoreOutlined />} aria-label={`Actions for ${trigger.name}`} />
        </Dropdown>
      ) : (
        <Space size="small" wrap>
          {actions.map((item) => (
            <Button key={item} danger={item === 'delete'} onClick={() => selectAction(item)}>{actionLabels[item]}</Button>
          ))}
        </Space>
      )}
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
        {action === 'delete' && <p className="text-slate-600">Run history remains available after deletion.</p>}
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
  const [pageIndex, setPageIndex] = useState(1)
  const [result, setResult] = useState<ProjectTriggerPage<ProjectTriggerSummary>>({ totalCount: 0, items: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const keyword = filterText.trim().toLowerCase()
  const isFiltering = keyword.length > 0
  const requestPageIndex = isFiltering ? 1 : pageIndex
  const visibleItems = isFiltering
    ? result.items.filter((trigger) => trigger.name.toLowerCase().includes(keyword))
    : result.items

  useEffect(() => {
    const controller = new AbortController()
    const config = { signal: controller.signal }
    setLoading(true)
    setError('')

    const load = async () => {
      // The list API only supports pagination. Read every page for project-wide name filtering.
      const pageSize = isFiltering ? 100 : TRIGGER_PAGE_SIZE
      const first = await getProjectTriggers({ ...scope, pageIndex: requestPageIndex, pageSize }, config)
      if (!isFiltering || first.totalCount <= pageSize) return first

      const items = [...first.items]
      for (let page = 2; (page - 1) * pageSize < first.totalCount && !controller.signal.aborted; page += 1) {
        const next = await getProjectTriggers({ ...scope, pageIndex: page, pageSize }, config)
        items.push(...next.items)
      }
      return { items, totalCount: items.length }
    }

    load()
      .then((data) => {
        if (!controller.signal.aborted) setResult(data)
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(triggerErrorMessage(err, 'Failed to load triggers.'))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [scope, requestPageIndex, isFiltering, reload])

  const columns: TableColumnsType<ProjectTriggerSummary> = [
    {
      title: 'Name',
      render: (_, trigger) => (
        <>
          <Link to={`${basePath}/${trigger.id}`} className="font-semibold text-squid-blue hover:underline">{trigger.name}</Link>
          {trigger.description && <div className="mt-1 text-sm text-slate-600">{trigger.description}</div>}
        </>
      ),
    },
    { title: 'Type', dataIndex: 'triggerType', render: formatTriggerLabel },
    {
      title: 'Trigger action',
      dataIndex: 'actionType',
      render: (actionType: string, trigger) => {
        const ActionSummary = findProjectTriggerType(trigger)?.ActionSummary
        return ActionSummary ? <ActionSummary trigger={trigger} /> : formatTriggerLabel(actionType)
      },
    },
    { title: 'Status', render: (_, trigger) => <TriggerStatus trigger={trigger} /> },
    { title: 'Last checked', dataIndex: 'lastCheckedAt', render: formatTriggerDate },
    { title: 'Last outcome', dataIndex: 'lastOutcome', render: (value: string | null) => value ?? '—' },
  ]
  if (canEdit) {
    columns.push({
      title: 'Actions',
      align: 'right',
      render: (_, trigger) => (
        <TriggerActions
          compact
          scope={scope}
          trigger={trigger}
          onChanged={(change) => {
            if (change.isDeleted) {
              navigate(`${basePath}/${trigger.id}`)
              return
            }
            setResult((current) => ({
              ...current,
              items: current.items.map((item) => item.id === change.id ? { ...item, ...change } : item),
            }))
            setReload((value) => value + 1)
          }}
          onLatest={(latest) => {
            if (!latest) {
              navigate(`${basePath}/${trigger.id}`)
              return
            }
            setResult((current) => ({
              ...current,
              items: current.items.map((item) => item.id === latest.id ? latest : item),
            }))
          }}
        />
      ),
    })
  }

  return (
    <TriggerPage
      title="Triggers"
      actions={canEdit && <Button color="primary" variant="outlined" onClick={() => navigate(`${basePath}/new`)}>Create Trigger</Button>}
    >
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <Input
          aria-label="Filter by name"
          placeholder="Filter by name..."
          prefix={<SearchOutlined className="text-slate-400" />}
          allowClear
          value={filterText}
          onChange={(event) => {
            setFilterText(event.target.value)
            setPageIndex(1)
          }}
        />
      </div>
      {error ? (
        <Alert type="error" showIcon message={error} action={<Button onClick={() => setReload((value) => value + 1)}>Retry</Button>} />
      ) : (
        <section aria-label="Trigger list" className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <Table<ProjectTriggerSummary>
            rowKey="id"
            columns={columns}
            dataSource={visibleItems}
            loading={loading}
            scroll={{ x: 'max-content' }}
            locale={{ emptyText: loading ? null : (
              <div className="py-6">{isFiltering ? 'No triggers match this name.' : 'No triggers configured.'}</div>
            ) }}
            pagination={{
              current: pageIndex,
              pageSize: TRIGGER_PAGE_SIZE,
              total: isFiltering ? visibleItems.length : result.totalCount,
              showSizeChanger: false,
              hideOnSinglePage: true,
              className: 'px-4',
              onChange: setPageIndex,
            }}
          />
        </section>
      )}
    </TriggerPage>
  )
}

function NewTrigger({ scope, basePath }: TriggerPageProps) {
  const { typeId, variantId } = useParams()
  const navigate = useNavigate()
  const { hasPermission, loading: loadingPermissions } = usePermissions()
  const canEdit = hasPermission('ProjectEdit')
  const [types, setTypes] = useState<ProjectTriggerType[] | null>(null)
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

  const isAvailable = (type: ProjectTriggerType) => types?.some(
    (available) => available.triggerType === type.triggerType && available.actionType === type.actionType,
  ) ?? false
  const choices = projectTriggerTypes.flatMap((type) => {
    if (!isAvailable(type)) return []
    const entries = type.variants?.length ? type.variants : [undefined]
    return entries.map((variant) => ({
      id: variant ? `${type.id}/${variant.id}` : type.id,
      path: `${basePath}/new/${type.id}${variant ? `/${variant.id}` : ''}`,
      label: variant?.label ?? type.label,
      description: variant?.description ?? type.description,
      registration: type,
      variant,
    }))
  })
  const selected = projectTriggerTypes.find((type) => type.id === typeId)
  const selectedVariant = selected?.variants?.find((variant) => variant.id === variantId)
  const selectedType = selected && isAvailable(selected)
    && (selected.variants?.length ? selectedVariant != null : variantId == null)
    ? selected
    : undefined
  if (selectedType && canEdit) {
    return (
      <selectedType.Editor
        key={`${selectedType.id}/${selectedVariant?.id ?? ''}`}
        scope={scope}
        cancelPath={`${basePath}/new`}
        variant={selectedVariant}
        onSaved={(change) => navigate(`${basePath}/${change.id}`)}
      />
    )
  }
  return (
    <TriggerPage title="Create Trigger" actions={<Link to={basePath} className="text-squid-blue hover:underline">All triggers</Link>}>
      {loadingPermissions ? <Spin /> : !canEdit ? (
        <Alert type="warning" showIcon message="Creating triggers requires ProjectEdit." />
      ) : error ? (
        <Alert type="error" showIcon message={error} action={<Button onClick={() => setReload((value) => value + 1)}>Retry</Button>} />
      ) : types == null ? <Spin /> : typeId ? (
        <Alert type="warning" showIcon message="This trigger type is unavailable." action={<Link to={`${basePath}/new`}>Choose a type</Link>} />
      ) : choices.length === 0 ? (
        <Alert type="info" showIcon message="No trigger types are available to create." />
      ) : (
        <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
          {choices.map((choice) => (
            <li key={choice.id}>
              <Link to={choice.path} className="block rounded-lg border border-slate-200 bg-white p-4 hover:border-squid-blue">
                <span className="font-semibold text-squid-blue">{choice.label}</span>
                <span className="mt-1 block text-sm text-slate-600">{choice.description}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </TriggerPage>
  )
}

function TriggerDetailRoute({ scope, basePath, edit = false }: TriggerPageProps & { edit?: boolean }) {
  const { triggerId: id } = useParams()
  const triggerId = Number(id)
  if (!Number.isSafeInteger(triggerId) || triggerId < 1) {
    return <TriggerPage title="Trigger"><Alert type="error" showIcon message="Invalid trigger ID." /></TriggerPage>
  }
  return <TriggerDetail key={triggerId} scope={scope} basePath={basePath} triggerId={triggerId} edit={edit} />
}

function TriggerDetail({ scope, basePath, triggerId, edit }: TriggerPageProps & { triggerId: number; edit: boolean }) {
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
        setError(triggerErrorCode(err) === 404
          ? 'Trigger not found in this project or space. Return to All triggers to select another trigger.'
          : triggerErrorMessage(err, 'Failed to load the trigger.'))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [scope, triggerId, reload])

  const canRepairConfiguration = trigger?.triggerType === externalFeedCreateRelease.triggerType
    && trigger.actionType === externalFeedCreateRelease.actionType
  const registration = trigger?.isAvailable && (trigger.configuration || canRepairConfiguration)
    ? findProjectTriggerType(trigger)
    : undefined
  if (edit && trigger && registration && canEdit) {
    return (
      <registration.Editor
        scope={scope}
        trigger={trigger}
        cancelPath={detailPath}
        onSaved={(change) => {
          setTrigger((current) => current ? { ...current, ...change } : null)
          setReload((value) => value + 1)
          navigate(detailPath)
        }}
      />
    )
  }

  return (
    <TriggerPage
      title={trigger?.name ?? `Trigger #${triggerId}`}
      actions={<Link to={basePath} className="text-squid-blue hover:underline">All triggers</Link>}
    >
      {loading || (edit && loadingPermissions) ? <Spin /> : error ? (
        <Alert type="error" showIcon message={error} action={<Button onClick={() => setReload((value) => value + 1)}>Retry</Button>} />
      ) : trigger ? (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          {edit && <Alert type="warning" showIcon message="This trigger cannot be edited." className="mb-4" />}
          {!edit && (!registration || !trigger.configuration) && (
            <Alert
              type="warning"
              showIcon
              className="mb-4"
              message="This trigger has no usable configuration."
              description={registration
                ? 'Edit this trigger and select a channel and package references to replace its unavailable configuration.'
                : 'The trigger type or its stored configuration is unavailable, so editing is disabled. Check the server capability, project channel and package references before attempting to enable it.'}
            />
          )}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <TriggerStatus trigger={trigger} />
            {canEdit && (
              <Space wrap>
                {!edit && registration && <Button onClick={() => navigate(`${detailPath}/edit`)}>Edit</Button>}
                <TriggerActions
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
                  onLatest={setTrigger}
                />
              </Space>
            )}
          </div>
          <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 3 }}>
            <Descriptions.Item label="Type">{projectTriggerTypeLabel(trigger)}</Descriptions.Item>
            <Descriptions.Item label="Revision">{trigger.revision}</Descriptions.Item>
            <Descriptions.Item label="Execution user">{trigger.executionUserId}</Descriptions.Item>
            <Descriptions.Item label="Last checked">{formatTriggerDate(trigger.lastCheckedAt)}</Descriptions.Item>
            <Descriptions.Item label="Last outcome">{trigger.lastOutcome ?? '—'}</Descriptions.Item>
            {trigger.nextDueAt && <Descriptions.Item label="Next due">{formatTriggerDate(trigger.nextDueAt)}</Descriptions.Item>}
            {trigger.description && <Descriptions.Item label="Description" span="filled">{trigger.description}</Descriptions.Item>}
          </Descriptions>
          {registration?.Summary && trigger.configuration && (
            <div className="mt-4 border-t border-slate-200 pt-4">
              <registration.Summary configuration={trigger.configuration} trigger={trigger} scope={scope} />
            </div>
          )}
        </section>
      ) : null}
      <ProjectTriggerHistory {...scope} triggerId={triggerId} />
    </TriggerPage>
  )
}

function ProjectTriggerRoutes({ spaceId, projectName, basePath }: { spaceId: number; projectName: string; basePath: string }) {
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
        if (project) setScope({ projectId: project.id, spaceId: project.spaceId })
        else setError('Project not found.')
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(triggerErrorMessage(err, 'Failed to load the project.'))
      })
    return () => controller.abort()
  }, [projectName, spaceId, reload])

  if (error || !scope) {
    return (
      <TriggerPage title="Triggers">
        {error ? <Alert type="error" showIcon message={error} action={<Button onClick={() => setReload((value) => value + 1)}>Retry</Button>} /> : <Spin />}
      </TriggerPage>
    )
  }
  return (
    <Routes>
      <Route index element={<TriggerList scope={scope} basePath={basePath} />} />
      <Route path="new/:typeId" element={<NewTrigger scope={scope} basePath={basePath} />} />
      <Route path="new/:typeId/:variantId" element={<NewTrigger scope={scope} basePath={basePath} />} />
      <Route path="new" element={<NewTrigger scope={scope} basePath={basePath} />} />
      <Route path=":triggerId" element={<TriggerDetailRoute scope={scope} basePath={basePath} />} />
      <Route path=":triggerId/edit" element={<TriggerDetailRoute scope={scope} basePath={basePath} edit />} />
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
