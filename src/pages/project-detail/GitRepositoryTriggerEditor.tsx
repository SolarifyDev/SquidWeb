import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AppstoreOutlined, ExportOutlined, SearchOutlined } from '@ant-design/icons'
import { Alert, Descriptions, Form, Input, Select, message } from 'antd'
import { useSpace } from 'contexts/SpaceContext'
import { createProjectTrigger, getProjectTrigger, updateProjectTrigger } from 'pages/apis/projectTrigger'
import type { ProjectTriggerEditorProps } from './projectTriggerTypes'
import ProjectTriggerHistory from './ProjectTriggerHistory'
import TriggerEditorForm from './TriggerEditorForm'
import { useGitRepositoryTriggerOptions } from './useGitRepositoryTriggerOptions'
import {
  gitRepositoryPayloadRepositories,
  gitRepositorySourceLabel,
  isEngineSupportedGitUrl,
  isGitBranch,
  matchesGitRepositorySource,
  readGitRepositoryConfiguration,
  triggerSourceKey,
  type GitRepositorySource,
  type GitRepositoryConfiguration,
} from './gitRepositoryTriggerModel'
import { triggerErrorCode, triggerErrorMessage } from './projectTriggerUi'

export const gitRepositoryCreateRelease = { triggerType: 'GitRepository', actionType: 'CreateRelease' } as const

interface Values extends GitRepositoryConfiguration {
  name: string
  description: string
  isDisabled: boolean
}

const MAX_REPOSITORIES = 10
const markdownTools = [
  { label: 'Bold', before: '**', after: '**', placeholder: 'bold text' },
  { label: 'Italic', before: '*', after: '*', placeholder: 'italic text' },
  { label: 'Link', before: '[', after: '](https://example.com)', placeholder: 'link text' },
  { label: 'Inline code', before: '`', after: '`', placeholder: 'code' },
  { label: 'Bullet list', before: '- ', after: '', placeholder: 'list item' },
] as const

export function GitRepositoryTriggerSummary({ configuration }: { configuration: Record<string, unknown> }) {
  const config = readGitRepositoryConfiguration(configuration)
  return (
    <Descriptions title="Configuration" size="small" column={1}>
      <Descriptions.Item label="Channel">
        {config.channelId == null ? 'No channel selected' : `Channel #${config.channelId}`}
      </Descriptions.Item>
      <Descriptions.Item label="Git repositories">
        {config.repositories.length === 0
          ? 'No Git repositories selected.'
          : config.repositories.map((repository, index) => (
            <div key={`${repository.url}-${repository.branch}-${index}`} className="mb-2 last:mb-0">
              <div className="break-all font-medium">{repository.url} — {repository.branch}</div>
              <div>Include paths: {repository.includePaths.join(', ') || 'All paths'}</div>
              <div>Exclude paths: {repository.excludePaths.join(', ') || 'None'}</div>
            </div>
          ))}
      </Descriptions.Item>
    </Descriptions>
  )
}

function invalidRepository(repository: GitRepositorySource) {
  return !isEngineSupportedGitUrl(repository.url) || !isGitBranch(repository.branch)
}

export default function GitRepositoryTriggerEditor({
  scope, trigger, projectLifecycleId, cancelPath, onSaved, onNotFound,
}: ProjectTriggerEditorProps) {
  const [form] = Form.useForm<Values>()
  const { space } = useSpace()
  const [initial] = useState<Values>(() => ({
    ...readGitRepositoryConfiguration(trigger?.configuration),
    name: trigger?.name ?? '',
    description: trigger?.description ?? '',
    isDisabled: trigger?.isDisabled ?? false,
  }))
  const [current, setCurrent] = useState(trigger)
  const [saving, setSaving] = useState(false)
  const [refreshRequired, setRefreshRequired] = useState(false)
  const [conflict, setConflict] = useState('')
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [showMarkdown, setShowMarkdown] = useState(false)
  const options = useGitRepositoryTriggerOptions(scope)
  const name = Form.useWatch('name', form) ?? initial.name
  const description = Form.useWatch('description', form) ?? initial.description
  const channelId = Form.useWatch('channelId', form) ?? initial.channelId
  const repositories = Form.useWatch('repositories', form) ?? initial.repositories

  const canUpdate = !current || (current.isAvailable && current.configuration != null
    && current.triggerType === gitRepositoryCreateRelease.triggerType
    && current.actionType === gitRepositoryCreateRelease.actionType)
  const selectedChannel = options.channels.find((channel) => channel.id === channelId)
  const lifecycleId = selectedChannel?.lifecycleId ?? projectLifecycleId
  const lifecycle = options.lifecycles.find((item) => item.id === lifecycleId)
  const phases = useMemo(
    () => [...(lifecycle?.phases ?? [])].sort((left, right) => left.sortOrder - right.sortOrder),
    [lifecycle],
  )
  const channelOptions: { value: number; label: string; disabled?: boolean }[] = options.channels
    .map(({ id, name: channelName }) => ({ value: id, label: channelName }))
  if (channelId != null && !channelOptions.some(({ value }) => value === channelId)) {
    channelOptions.push({ value: channelId, label: `Channel #${channelId}`, disabled: true })
  }
  const repositoryKey = (repository: GitRepositorySource) => (
    repository.sourceId || triggerSourceKey(repository.url, repository.branch)
  )
  const selectedIds = new Set(repositories.map(repositoryKey))
  /**
   * A trigger can already reference a repository the deployment process no longer lists (or run against a process
   * this build cannot read). Keep it in the same Repository | Step table instead of hiding it, so the page always
   * reflects the saved configuration. The initial snapshot is part of the union so unchecking a saved repository does
   * not make the row vanish: it stays visible (unchecked) and can be selected again or found through search.
   */
  const knownRepositories = new Map<string, GitRepositorySource>()
  for (const repository of [...initial.repositories, ...repositories]) {
    knownRepositories.set(repositoryKey(repository), repository)
  }
  const configuredOnlySources = [...knownRepositories.values()]
    .filter((repository) => !options.sources.some((source) => source.id === repositoryKey(repository)))
    .map((repository) => {
      const url = repository.url.trim()
      const branch = repository.branch.trim()
      const supported = isEngineSupportedGitUrl(url) && isGitBranch(branch)
      return {
        id: repositoryKey(repository),
        url,
        branch,
        stepIds: [],
        stepNames: [],
        actionNames: [],
        isSupported: supported,
        unsupportedReason: supported ? null : 'Engine can only watch absolute HTTPS repository URLs with a short branch name.',
      }
    })
  const availableSources = [...options.sources, ...configuredOnlySources]
  const searchResults = availableSources.filter((source) => matchesGitRepositorySource(source, search))
  /** Collapsed rows summarise what is configured, exactly like Octopus' trigger page. */
  const displayName = String(name ?? '').trim()
  const displayDescription = String(description ?? '').trim()
  const repositoryCount = repositories.length

  useEffect(() => {
    if (trigger || channelId != null || options.loadingChannels) return
    const defaultChannel = options.channels.find((channel) => channel.isDefault)
    if (defaultChannel) form.setFieldValue('channelId', defaultChannel.id)
  }, [channelId, form, options.channels, options.loadingChannels, trigger])

  const readLatest = async () => {
    if (!trigger) return
    setRefreshRequired(true)
    try {
      setCurrent(await getProjectTrigger({ ...scope, triggerId: trigger.id }))
      setRefreshRequired(false)
      setError('')
    } catch (err) {
      if (triggerErrorCode(err) === 404) onNotFound()
      else setError(triggerErrorMessage(err, 'Failed to load the latest revision.'))
    }
  }

  /** Toggles one repository without touching the rest: the search text never changes what is selected. */
  const toggleSource = (sourceId: string) => {
    const source = availableSources.find((item) => item.id === sourceId)
    if (!source) return
    const currentRepositories = (form.getFieldValue('repositories') ?? []) as GitRepositorySource[]
    // Removing is always allowed: an invalid repository saved earlier must not become impossible to unselect.
    if (currentRepositories.some((repository) => repositoryKey(repository) === sourceId)) {
      form.setFieldValue('repositories', currentRepositories.filter((repository) => repositoryKey(repository) !== sourceId))
      return
    }
    if (!source.isSupported) {
      message.warning(source.unsupportedReason ?? 'This repository cannot be watched by the Engine.')
      return
    }
    if (currentRepositories.length >= MAX_REPOSITORIES) {
      message.warning(`A trigger can watch at most ${MAX_REPOSITORIES} repositories.`)
      return
    }
    // Re-selecting a previously saved repository restores its stored path filters instead of silently dropping them.
    const savedRepository = initial.repositories.find((repository) => repositoryKey(repository) === source.id)
    form.setFieldValue('repositories', [...currentRepositories, savedRepository ?? {
      sourceId: source.id,
      url: source.url,
      branch: source.branch,
      includePaths: [],
      excludePaths: [],
    }])
  }

  const insertMarkdown = (before: string, after: string, placeholder: string) => {
    const textarea = document.getElementById('description') as HTMLTextAreaElement | null
    const value = String(form.getFieldValue('description') ?? '')
    const start = textarea?.selectionStart ?? value.length
    const end = textarea?.selectionEnd ?? value.length
    const selected = value.slice(start, end) || placeholder
    const next = `${value.slice(0, start)}${before}${selected}${after}${value.slice(end)}`
    form.setFieldValue('description', next)
    requestAnimationFrame(() => {
      textarea?.focus()
      textarea?.setSelectionRange(start + before.length, start + before.length + selected.length)
    })
  }

  const save = async (values: Values) => {
    if (saving || refreshRequired || !canUpdate) return
    const trimmedName = values.name.trim()
    if (!trimmedName) {
      setError('Enter a name for your release trigger.')
      return
    }
    if (values.channelId == null) {
      setError('Select a channel.')
      return
    }
    if (values.repositories.length < 1 || values.repositories.length > MAX_REPOSITORIES) {
      setError(`Configure between 1 and ${MAX_REPOSITORIES} Git repositories.`)
      return
    }
    if (values.repositories.some(invalidRepository)) {
      setError('Every selected repository needs a valid Git repository URL and short branch name.')
      return
    }
    const channelChanged = values.channelId !== initial.channelId
    if ((!current || channelChanged) && !options.channels.some(({ id }) => id === values.channelId)) {
      setError('Load channels and select an available channel before saving.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const description = values.description === '' ? null : values.description
      const command = { ...scope, ...gitRepositoryCreateRelease, name: trimmedName, description }
      const payloadRepositories = gitRepositoryPayloadRepositories(values.repositories)
      if (current) {
        const configuration = { ...current.configuration }
        if (channelChanged) configuration.channelId = values.channelId
        if (JSON.stringify(values.repositories) !== JSON.stringify(initial.repositories)) {
          configuration.repositories = payloadRepositories
        }
        const change = await updateProjectTrigger({
          ...command,
          triggerId: current.id,
          expectedRevision: current.revision,
          name: trimmedName === initial.name.trim() ? current.name : trimmedName,
          description: values.description === initial.description ? current.description : description,
          configuration,
        })
        message.success('Trigger updated.')
        onSaved(change)
      } else {
        const change = await createProjectTrigger({
          ...command,
          isDisabled: false,
          configuration: {
            schemaVersion: 1,
            channelId: values.channelId,
            repositories: payloadRepositories,
          },
        })
        message.success('Trigger created.')
        onSaved(change)
      }
    } catch (err) {
      const text = triggerErrorMessage(err, 'Failed to save the trigger.')
      const code = triggerErrorCode(err)
      if (code === 404) {
        onNotFound()
      } else if (current && code === 409) {
        setConflict(text)
        await readLatest()
      } else {
        setError(text)
      }
    } finally {
      setSaving(false)
    }
  }

  const saveDisabled = saving || refreshRequired || !canUpdate || !String(name ?? '').trim() || channelId == null
    || repositories.length < 1 || repositories.some(invalidRepository)
    || (!!options.channelError && options.channels.length === 0)

  const sections = [
    {
      title: 'Name',
      hint: displayName || 'Please enter a name for your release trigger',
      expandedHint: 'Enter a name for your release trigger.',
      defaultOpen: true,
      content: (
        <div>
          <div className="mb-0.5 text-[11.5px] text-[var(--sq-text-tertiary)]">Release trigger name</div>
          <Form.Item
            name="name"
            rules={[
              { required: true, whitespace: true, message: 'Enter a name for your release trigger.' },
              { max: 200, message: 'Use 200 characters or fewer.' },
            ]}
            extra={(
              <span>
                A short, memorable, unique name for this release trigger. Example:{' '}
                <em>Watch for new commits pushed to the main branch</em>
              </span>
            )}
          >
            <Input className="octo-underline-input" aria-label="Name" maxLength={200} />
          </Form.Item>
        </div>
      ),
    },
    {
      title: 'Description',
      hint: displayDescription || 'Please enter a description for your trigger',
      expandedHint: 'Enter a description for your trigger.',
      defaultOpen: true,
      content: (
        <>
          <div className="mb-0.5 text-[11.5px] text-[var(--sq-text-tertiary)]">Trigger description</div>
          <Form.Item name="description" className="mb-2">
            <Input.TextArea
              className="octo-underline-input"
              aria-label="Description"
              autoSize={{ minRows: 2, maxRows: 8 }}
            />
          </Form.Item>
          <button
            type="button"
            className="sq-link text-[12.5px]"
            aria-expanded={showMarkdown}
            onClick={() => setShowMarkdown((value) => !value)}
          >
            {showMarkdown ? 'Hide markdown controls' : 'Show markdown controls'}
          </button>
          {showMarkdown && (
            <div role="toolbar" aria-label="Markdown controls" className="mt-2 flex flex-wrap items-center gap-1">
              {markdownTools.map(({ label, before, after, placeholder }) => (
                <button
                  key={label}
                  type="button"
                  className="sq-btn sq-btn-neutral sq-btn-sm"
                  aria-label={label}
                  onClick={() => insertMarkdown(before, after, placeholder)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </>
      ),
    },
    {
      title: 'Channel',
      group: 'Trigger Action',
      hint: selectedChannel
        ? (
          <>
            Latest commits in channel <strong className="font-semibold text-[var(--sq-text-primary)]">{selectedChannel.name}</strong> will be
            used to create the release
          </>
        )
        : 'Select the channel to use when selecting Git resources for the release',
      expandedHint: 'Select the channel to use when selecting Git resources for the release',
      defaultOpen: true,
      content: (
        <>
          <Form.Item
            name="channelId"
            rules={[{ required: true, message: 'Select a channel.' }]}
            extra="Releases will be created in this channel and must satisfy the selected channel's rules."
          >
            <Select
              className="octo-underline-select"
              aria-label="Channel"
              placeholder="Select a channel"
              options={channelOptions}
              loading={options.loadingChannels}
              disabled={options.loadingChannels || (!!options.channelError && options.channels.length === 0)}
              showSearch
              optionFilterProp="label"
            />
          </Form.Item>
          {options.channelError && (
            <Alert
              className="mb-3"
              type="error"
              showIcon
              message="Channel list unavailable"
              description={options.channelError}
              action={<button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" onClick={options.retryChannels}>Retry</button>}
            />
          )}
          {channelId != null && (
            <div className="mt-1 max-w-[520px]">
              {options.loadingLifecycles ? (
                <p className="m-0 text-[12.5px] text-[var(--sq-text-tertiary)]">Loading lifecycle preview…</p>
              ) : options.lifecycleError ? (
                <Alert
                  type="warning"
                  showIcon
                  message="Lifecycle preview unavailable"
                  description={options.lifecycleError}
                  action={<button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" onClick={options.retryLifecycles}>Retry</button>}
                />
              ) : lifecycle ? (
                <>
                  <div className="rounded-lg border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] px-4 py-3">
                    <h3 className="m-0 text-[13px] font-semibold text-[var(--sq-text-primary)]">Lifecycle preview</h3>
                    <p className="m-0 mt-1 text-[12.5px] leading-5 text-[var(--sq-text-secondary)]">
                      Here&apos;s how releases created by this trigger will be deployed:
                    </p>
                    <ol className="m-0 mt-3 list-none p-0" aria-label="Lifecycle phases">
                      {phases.map((phase, index) => (
                        <li key={phase.id || index} className="flex gap-2.5">
                          <span className="flex w-3 shrink-0 flex-col items-center self-stretch" aria-hidden>
                            <span className="mt-[3px] h-3 w-3 rounded-[2px] border border-[var(--sq-border-strong)] bg-[var(--sq-bg-subtle)]" />
                            {index < phases.length - 1 && <span className="mt-0.5 w-px flex-1 bg-[var(--sq-border-strong)] opacity-50" />}
                          </span>
                          <span className="pb-2.5 text-[13px] font-medium leading-5 text-[var(--sq-text-primary)]">
                            {phase.name}
                            {phase.isOptionalPhase && (
                              <span className="ml-1.5 text-[11.5px] font-normal text-[var(--sq-text-tertiary)]">Optional</span>
                            )}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </div>
                  <Link
                    to={`/${space.slug}/lifecycles?lifecycleId=${lifecycle.id}`}
                    className="mt-2 inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--sq-accent-text)] hover:underline"
                  >
                    Edit lifecycle <ExportOutlined aria-hidden />
                  </Link>
                </>
              ) : (
                <p className="m-0 text-[12.5px] text-[var(--sq-text-tertiary)]">
                  No lifecycle is linked to this channel.
                </p>
              )}
            </div>
          )}
        </>
      ),
    },
    {
      title: 'Trigger sources',
      group: 'Trigger Action',
      hint: repositoryCount === 0
        ? 'No repositories selected'
        : `${repositoryCount} ${repositoryCount === 1 ? 'repository' : 'repositories'} will be watched for new commits`,
      expandedHint: 'Select the Git repositories that will be used to trigger release creation.',
      defaultOpen: true,
      content: (
        <Form.List
          name="repositories"
          rules={[{
            validator: (_, value: unknown[]) => value?.length >= 1 && value.length <= MAX_REPOSITORIES
              ? Promise.resolve()
              : Promise.reject(new Error(`Select between 1 and ${MAX_REPOSITORIES} Git repositories.`)),
          }]}
        >
          {(_fields, _operations, { errors }) => (
            <>
              <div className="mb-2 w-full">
                <div className="mb-4 max-w-[280px]">
                  <Input
                    className="octo-underline-input"
                    aria-label="Search by step or repository"
                    placeholder="Search by step or repository name"
                    suffix={<SearchOutlined aria-hidden />}
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') setSearch('')
                    }}
                  />
                </div>
                {options.sourceError ? (
                  <div
                    className="rounded-lg border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] px-3 py-2.5"
                    role="alert"
                  >
                    <div className="text-[13px] font-medium text-[var(--sq-text-primary)]">Git repository sources unavailable</div>
                    <div className="mt-0.5 text-[12.5px] text-[var(--sq-text-tertiary)]">{options.sourceError}</div>
                    <button type="button" className="sq-link mt-1 text-[12.5px]" onClick={options.retrySources}>Retry</button>
                  </div>
                ) : options.loadingSources ? (
                  <p className="m-0 text-[13px] text-[var(--sq-text-tertiary)]">Loading Git repositories…</p>
                ) : availableSources.length === 0 ? null : (
                  <div className="w-full" role="group" aria-label="Git repository sources">
                    <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] border-b border-[var(--sq-border-hairline)] pb-1.5 text-[12.5px] font-medium text-[var(--sq-text-secondary)]">
                      <span className="pr-3">Repository</span>
                      <span className="border-l border-[var(--sq-border-hairline)] pl-3">Step</span>
                    </div>
                    {searchResults.length === 0 ? (
                      <p className="m-0 py-3 text-[13px] text-[var(--sq-text-tertiary)]">
                        {`No repositories match “${search.trim()}”.`}
                      </p>
                    ) : searchResults.map((source) => {
                      const checked = selectedIds.has(source.id)
                      return (
                        <div
                          key={source.id}
                          className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] border-b border-[var(--sq-border-hairline)] py-2.5 last:border-b-0"
                        >
                          <label
                            className={`flex min-w-0 items-start gap-2.5 pr-3 ${
                              source.isSupported ? 'cursor-pointer' : 'cursor-not-allowed opacity-70'
                            }`}
                          >
                            <input
                              type="checkbox"
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[var(--sq-accent-text)]"
                              checked={checked}
                              disabled={!source.isSupported && !checked}
                              onChange={() => toggleSource(source.id)}
                              aria-label={`${gitRepositorySourceLabel(source)} (${source.branch})`}
                            />
                            <span className="min-w-0">
                              <span className="block text-[13px] text-[var(--sq-text-primary)]">
                                {gitRepositorySourceLabel(source)}
                              </span>
                              {source.unsupportedReason && (
                                <span className="mt-0.5 block text-[11.5px] leading-4 text-amber-700">
                                  {source.unsupportedReason}
                                </span>
                              )}
                            </span>
                          </label>
                          <div className="min-w-0 border-l border-[var(--sq-border-hairline)] pl-3">
                            {source.stepNames.length === 0 ? (
                              <span className="text-[12.5px] text-[var(--sq-text-tertiary)]">
                                Not referenced by the deployment process
                              </span>
                            ) : source.stepNames.map((stepName) => (
                              <div key={stepName} className="flex items-center gap-1.5 text-[13px] text-[var(--sq-text-primary)]">
                                <AppstoreOutlined className="text-[var(--sq-accent-text)]" aria-hidden />
                                <span className="truncate">{stepName}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
              <p className={`m-0 text-[12.5px] leading-5 text-[var(--sq-text-tertiary)] ${availableSources.length === 0 ? 'mt-8' : 'mt-3'}`}>
                New commits pushed to the repositories you select will trigger release creation.
              </p>
              <Form.ErrorList errors={errors} />
            </>
          )}
        </Form.List>
      ),
    },
  ]

  return (
    <TriggerEditorForm
      form={form}
      initial={initial}
      title={trigger ? trigger.name : 'Create Git Repository Trigger'}
      backLabel="Triggers"
      editing={!!trigger}
      cancelPath={cancelPath}
      saving={saving}
      saveDisabled={saveDisabled}
      saveLabel="Save"
      banner={trigger?.isDisabled ? 'This trigger is currently disabled' : undefined}
      requireDirty
      onFinish={save}
      sections={sections}
      afterSections={trigger ? <ProjectTriggerHistory {...scope} triggerId={trigger.id} trigger={current ?? trigger} /> : undefined}
    >
      {conflict && (
        <Alert
          type="warning"
          showIcon
          message={conflict}
          description={refreshRequired
            ? 'Load the latest revision to continue. Your edits are still in the form.'
            : `Latest revision is ${current?.revision}. Review your edits before saving them against this revision.`}
          action={refreshRequired && (
            <button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" onClick={readLatest}>
              Reload revision
            </button>
          )}
        />
      )}
      {!canUpdate && (
        <Alert type="warning" showIcon message="The latest revision has no editable configuration or its trigger type has changed." />
      )}
      {error && <Alert type="error" showIcon message={error} />}
    </TriggerEditorForm>
  )
}
