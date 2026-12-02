import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { DownOutlined } from '@ant-design/icons'
import { Alert, Button, Descriptions, Form, Input, Select, Switch, message } from 'antd'
import { usePermissions } from 'contexts/PermissionContext'
import { getChannels, type ChannelDto } from 'pages/apis/channel'
import { getDeploymentAccounts, type DeploymentAccountDto } from 'pages/apis/deploymentAccount'
import { createProjectTrigger, getProjectTrigger, updateProjectTrigger } from 'pages/apis/projectTrigger'
import type { ProjectTriggerEditorProps } from './projectTriggerTypes'
import { triggerErrorCode, triggerErrorMessage } from './projectTriggerUi'
import { isGitBranch, isGitRepositoryUrl, readGitRepositoryConfiguration, type GitRepositoryConfiguration } from './gitRepositoryTriggerModel'

export const gitRepositoryCreateRelease = { triggerType: 'GitRepository', actionType: 'CreateRelease' } as const

interface Values extends GitRepositoryConfiguration {
  name: string
  description: string
  isDisabled: boolean
}

export function GitRepositoryTriggerSummary({ configuration }: { configuration: Record<string, unknown> }) {
  const config = readGitRepositoryConfiguration(configuration)
  return (
    <Descriptions title="Configuration" size="small" column={1}>
      <Descriptions.Item label="Channel">Channel #{config.channelId}</Descriptions.Item>
      {config.repositories.map((repository, index) => (
        <Descriptions.Item key={index} label={`Repository ${index + 1}`}>
          <div>{repository.url} — {repository.branch}</div>
          <div>{repository.accountId ? `Account #${repository.accountId}` : 'Anonymous'}</div>
          <div>Include paths: {repository.includePaths.join(', ') || 'All paths'}</div>
          <div>Exclude paths: {repository.excludePaths.join(', ') || 'None'}</div>
        </Descriptions.Item>
      ))}
    </Descriptions>
  )
}

export default function GitRepositoryTriggerEditor({ scope, trigger, cancelPath, onSaved }: ProjectTriggerEditorProps) {
  const { hasPermission } = usePermissions()
  const canViewChannels = hasPermission('ChannelView')
  const canViewAccounts = hasPermission('AccountView')
  const [form] = Form.useForm<Values>()
  const [initial] = useState<Values>(() => ({
    ...readGitRepositoryConfiguration(trigger?.configuration),
    name: trigger?.name ?? '', description: trigger?.description ?? '', isDisabled: trigger?.isDisabled ?? false,
  }))
  const [current, setCurrent] = useState(trigger)
  const [channels, setChannels] = useState<ChannelDto[]>([])
  const [accounts, setAccounts] = useState<DeploymentAccountDto[]>([])
  const [channelLoaded, setChannelLoaded] = useState(false)
  const [accountLoaded, setAccountLoaded] = useState(false)
  const [channelError, setChannelError] = useState('')
  const [accountError, setAccountError] = useState('')
  const [channelAttempt, setChannelAttempt] = useState(0)
  const [accountAttempt, setAccountAttempt] = useState(0)
  const [saving, setSaving] = useState(false)
  const [refreshRequired, setRefreshRequired] = useState(false)
  const [conflict, setConflict] = useState('')
  const [error, setError] = useState('')
  const selectedChannel = Form.useWatch('channelId', form) ?? initial.channelId
  const repositories = Form.useWatch('repositories', form) ?? initial.repositories
  const canUpdate = !current || (current.isAvailable && current.configuration != null
    && current.triggerType === gitRepositoryCreateRelease.triggerType && current.actionType === gitRepositoryCreateRelease.actionType)

  useEffect(() => {
    const controller = new AbortController()
    setChannelLoaded(false)
    setChannels([])
    setChannelError('')
    if (!canViewChannels) return () => controller.abort()
    async function load() {
      const all: ChannelDto[] = []
      for (let pageIndex = 1; ; pageIndex++) {
        const page = await getChannels({ ...scope, pageIndex, pageSize: 100 }, { signal: controller.signal, silentLoading: true })
        if (controller.signal.aborted) return
        all.push(...page.channels)
        if (all.length >= page.count) break
        if (!page.channels.length) throw new Error('The channel list is incomplete.')
      }
      const eligible = all.filter((channel) => channel.spaceId === scope.spaceId && channel.projectId === scope.projectId)
      setChannels(eligible)
      setChannelLoaded(true)
      if (!trigger && form.getFieldValue('channelId') == null) {
        form.setFieldValue('channelId', eligible.find((channel) => channel.isDefault)?.id)
      }
    }
    load().catch((err) => { if (!controller.signal.aborted) setChannelError(triggerErrorMessage(err, 'Failed to load channels.')) })
    return () => controller.abort()
  }, [scope.spaceId, scope.projectId, canViewChannels, channelAttempt, form, trigger])

  useEffect(() => {
    const controller = new AbortController()
    setAccountLoaded(false)
    setAccounts([])
    setAccountError('')
    if (!canViewAccounts) return () => controller.abort()
    async function load() {
      const all: DeploymentAccountDto[] = []
      for (let pageIndex = 1; ; pageIndex++) {
        const page = await getDeploymentAccounts({ spaceId: scope.spaceId, pageIndex, pageSize: 100 }, { signal: controller.signal, silentLoading: true })
        if (controller.signal.aborted) return
        all.push(...page.deploymentAccounts)
        if (all.length >= page.count) break
        if (!page.deploymentAccounts.length) throw new Error('The account list is incomplete.')
      }
      setAccounts(all.filter((account) => account.spaceId === scope.spaceId && account.accountType === 1 && !account.environmentIds?.length))
      setAccountLoaded(true)
    }
    load().catch((err) => { if (!controller.signal.aborted) setAccountError(triggerErrorMessage(err, 'Failed to load accounts.')) })
    return () => controller.abort()
  }, [scope.spaceId, canViewAccounts, accountAttempt])

  const channelOptions = channels.map(({ id, name }) => ({ value: id, label: name, disabled: false }))
  if (selectedChannel && !channelOptions.some(({ value }) => value === selectedChannel)) {
    channelOptions.push({ value: selectedChannel, label: `Channel #${selectedChannel}`, disabled: true })
  }
  const accountOptions = accounts.map(({ id, name }) => ({ value: id, label: name, disabled: false }))
  repositories.forEach(({ accountId }) => {
    if (accountId && !accountOptions.some(({ value }) => value === accountId)) {
      accountOptions.push({ value: accountId, label: `Account #${accountId}`, disabled: true })
    }
  })

  const readLatest = async () => {
    if (!trigger) return
    setRefreshRequired(true)
    try {
      setCurrent(await getProjectTrigger({ ...scope, triggerId: trigger.id }))
      setRefreshRequired(false)
      setError('')
    } catch (err) {
      setError(triggerErrorMessage(err, 'Failed to load the latest revision.'))
    }
  }

  const save = async (values: Values) => {
    if (saving || refreshRequired || !canUpdate) return
    const channelChanged = values.channelId !== initial.channelId
    const storedAccountIds = new Set(initial.repositories.map(({ accountId }) => accountId))
    if ((!current || channelChanged) && (!canViewChannels || !channelLoaded || !channels.some(({ id }) => id === values.channelId))) {
      setError('Load channels and select an available channel before saving.')
      return
    }
    if (values.repositories.some(({ accountId }) => accountId != null && !storedAccountIds.has(accountId)
      && (!canViewAccounts || !accountLoaded || !accounts.some(({ id }) => id === accountId)))) {
      setError('Load accounts and select an available account before saving.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const name = values.name.trim()
      const description = values.description === '' ? null : values.description
      const command = { ...scope, ...gitRepositoryCreateRelease, name, description }
      if (current) {
        const configuration = { ...current.configuration }
        if (channelChanged) configuration.channelId = values.channelId
        if (JSON.stringify(values.repositories) !== JSON.stringify(initial.repositories)) configuration.repositories = values.repositories
        const change = await updateProjectTrigger({
          ...command, triggerId: current.id, expectedRevision: current.revision,
          name: name === initial.name.trim() ? current.name : name,
          description: values.description === initial.description ? current.description : description,
          configuration,
        })
        message.success('Trigger updated.')
        onSaved(change)
      } else {
        const change = await createProjectTrigger({ ...command, isDisabled: values.isDisabled,
          configuration: { schemaVersion: 1, channelId: values.channelId, repositories: values.repositories } })
        message.success('Trigger created.')
        onSaved(change)
      }
    } catch (err) {
      const text = triggerErrorMessage(err, 'Failed to save the trigger.')
      if (current && triggerErrorCode(err) === 409) {
        setConflict(text)
        await readLatest()
      } else setError(text)
    } finally { setSaving(false) }
  }

  const pathList = (index: number, field: 'includePaths' | 'excludePaths', title: string) => (
    <Form.List name={[index, field]}>
      {(fields, { add, remove }) => <div className="mb-4">
        <div className="mb-2 font-medium">{title}</div>
        {fields.map((item) => <div className="flex items-start gap-2" key={item.key}>
          <Form.Item name={item.name} className="flex-1"><Input aria-label={`Repository ${index + 1} ${title} ${item.name + 1}`} /></Form.Item>
          <Button onClick={() => remove(item.name)} aria-label={`Remove repository ${index + 1} ${title} ${item.name + 1}`}>Remove</Button>
        </div>)}
        <Button onClick={() => add('')}>Add {title.toLowerCase()}</Button>
      </div>}
    </Form.List>
  )

  const sections = [
    { title: 'Name', hint: 'Use a short, memorable name for this trigger.', content:
      <Form.Item label="Name" name="name" rules={[{ validator: (_, value: string) => value?.trim() && value.trim().length <= 200 ? Promise.resolve() : Promise.reject(new Error('Enter a name of 1–200 characters.')) }]}><Input /></Form.Item> },
    { title: 'Description', hint: 'An optional note about this trigger.', content:
      <Form.Item label="Description" name="description"><Input.TextArea rows={3} /></Form.Item> },
    { title: 'Trigger action', hint: 'Create a release in the selected channel.', content: <>
      <Form.Item label="Channel" name="channelId" rules={[{ validator: (_, value: number) => Number.isInteger(value) && value > 0 ? Promise.resolve() : Promise.reject(new Error('Select a channel.')) }]}>
        <Select options={channelOptions} disabled={!canViewChannels || !channelLoaded} loading={canViewChannels && !channelLoaded && !channelError} />
      </Form.Item>
      {!canViewChannels && <Alert type="warning" message="Missing permission: ChannelView. Channel selection is unavailable." />}
      {channelError && <Alert type="error" message={channelError} action={<Button onClick={() => setChannelAttempt((value) => value + 1)}>Retry channels</Button>} />}
      {!trigger && <Form.Item label="Create as disabled" name="isDisabled" valuePropName="checked"><Switch /></Form.Item>}
    </> },
    { title: 'Trigger sources', hint: 'Watch 1–10 Git repositories and their explicit short branch names.', content: <>
      <p className="mb-4 text-sm text-slate-500">Paths are relative to the repository root, use / separators, and are case-sensitive. Supported patterns: *, **, ?, [abc], [0-9]. Empty include paths accept all changed files; exclude paths take precedence. Any matching changed path can create a release.</p>
      {!canViewAccounts && <Alert className="mb-4" type="info" message="Missing permission: AccountView. You can use anonymous access; existing account IDs are preserved." />}
      {accountError && <Alert className="mb-4" type="error" message={accountError} action={<Button onClick={() => setAccountAttempt((value) => value + 1)}>Retry accounts</Button>} />}
      <Form.List name="repositories" rules={[{ validator: (_, value: unknown[]) => value?.length >= 1 && value.length <= 10 ? Promise.resolve() : Promise.reject(new Error('Configure 1–10 repositories.')) }]}>
        {(fields, { add, remove }, { errors }) => <>
          {fields.map((field) => <div key={field.key} className="mb-4 rounded-lg border border-slate-200 p-4">
            <div className="mb-3 flex items-center justify-between"><strong>Repository {field.name + 1}</strong><Button disabled={fields.length <= 1} onClick={() => remove(field.name)}>Remove repository {field.name + 1}</Button></div>
            <Form.Item label={`Repository ${field.name + 1} URL`} name={[field.name, 'url']} rules={[{ validator: (_, value: string) => isGitRepositoryUrl(value ?? '') ? Promise.resolve() : Promise.reject(new Error('Enter an absolute HTTPS URL without user information, query or fragment.')) }]}><Input placeholder="https://github.com/owner/repository.git" /></Form.Item>
            <Form.Item label={`Repository ${field.name + 1} branch`} name={[field.name, 'branch']} rules={[{ validator: (_, value: string) => isGitBranch(value ?? '') ? Promise.resolve() : Promise.reject(new Error('Enter a valid short Git branch name without refs/heads/ or wildcards.')) }]}><Input placeholder="main" /></Form.Item>
            <Form.Item label={`Repository ${field.name + 1} account`} name={[field.name, 'accountId']} extra="Anonymous access when empty. Only unrestricted username/password accounts in this space are available.">
              <Select options={accountOptions} allowClear placeholder="Anonymous" disabled={!canViewAccounts || !accountLoaded} loading={canViewAccounts && !accountLoaded && !accountError} />
            </Form.Item>
            {pathList(field.name, 'includePaths', 'Include paths')}
            {pathList(field.name, 'excludePaths', 'Exclude paths')}
          </div>)}
          <Form.ErrorList errors={errors} />
          <Button disabled={fields.length >= 10} onClick={() => add({ url: '', branch: '', includePaths: [], excludePaths: [] })}>Add repository</Button>
        </>}
      </Form.List>
    </> },
  ]

  return <Form<Values> form={form} initialValues={initial} layout="vertical" onFinish={save} disabled={saving}
    className="mx-auto min-h-full w-full max-w-5xl overflow-hidden rounded-xl border border-slate-200 bg-white"
    onFinishFailed={({ errorFields }) => {
      errorFields.forEach(({ name }) => {
        const element = form.getFieldInstance(name) as { nativeElement?: HTMLElement; input?: HTMLElement } | undefined
        const section = (element?.nativeElement ?? element?.input)?.closest('details')
        if (section) section.open = true
      })
      if (errorFields[0]) form.scrollToField(errorFields[0].name, { focus: true })
    }}>
    <div className="border-b border-slate-200 px-4 pt-3 sm:px-6">
      <nav aria-label="Trigger navigation"><Link to={cancelPath} className="text-sm font-medium text-squid-blue hover:underline">{trigger ? 'Trigger details' : 'Choose a type'}</Link></nav>
      <div className="flex flex-wrap items-center justify-between gap-3 py-3">
        <h1 className="m-0 text-xl font-semibold text-slate-800">{trigger ? `Edit ${trigger.name}` : 'Git repository Create release'}</h1>
        <Button color="green" variant="solid" htmlType="submit" loading={saving} disabled={refreshRequired || !canUpdate}>{trigger ? 'Save changes' : 'Create Trigger'}</Button>
        <Link to={cancelPath}>Cancel</Link>
      </div>
    </div>
    <div className="w-full space-y-4 p-4 sm:p-6">
      <Alert type="info" showIcon message="Repositories are checked every three minutes. The first check establishes a baseline without creating a release. Later matching changes only create a release; they do not automatically deploy it." />
      {conflict && <Alert type="warning" showIcon message={conflict} description={refreshRequired ? 'Load the latest revision to continue. Your edits are still in the form.' : `Latest revision is ${current?.revision}. Review your edits before saving them against this revision.`} action={refreshRequired && <Button onClick={readLatest}>Reload revision</Button>} />}
      {!canUpdate && <Alert type="warning" message="The latest revision has no editable configuration or its trigger type has changed." />}
      {error && <Alert type="error" showIcon message={error} />}
      {sections.map(({ title, hint, content }) => <details key={title} open className="group overflow-hidden rounded-lg border border-slate-200">
        <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 bg-slate-50 px-4 py-3 text-left hover:bg-slate-100 md:grid-cols-[11rem_minmax(0,1fr)_auto] [&::-webkit-details-marker]:hidden">
          <span className="text-sm font-semibold text-slate-700">{title}</span><span className="col-start-1 row-start-2 text-xs text-slate-500 md:col-start-2 md:row-start-1">{hint}</span><DownOutlined aria-hidden className="col-start-2 row-start-1 -rotate-90 text-slate-400 transition-transform group-open:rotate-0 md:col-start-3" />
        </summary>
        <div className="grid gap-x-4 px-4 py-4 md:grid-cols-[11rem_minmax(0,1fr)]"><div className="min-w-0 md:col-start-2 [&_.ant-form-item:last-child]:mb-0">{content}</div></div>
      </details>)}
    </div>
  </Form>
}
