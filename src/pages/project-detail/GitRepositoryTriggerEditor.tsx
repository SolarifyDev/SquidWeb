import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  AppstoreOutlined, BranchesOutlined, CodeOutlined, ExportOutlined, FilterOutlined, GithubOutlined, SearchOutlined,
} from '@ant-design/icons'
import { Alert, Checkbox, Descriptions, Form, Input, Modal, Select, message } from 'antd'
import { useSpace } from 'contexts/SpaceContext'
import {
  createProjectTrigger, getProjectTrigger, updateProjectTrigger, type ProjectTriggerDetail, type ProjectTriggerSummary,
} from 'pages/apis/projectTrigger'
import type { ProjectTriggerEditorProps } from './projectTriggerTypes'
import GitRepositoryTriggerHistory from './GitRepositoryTriggerHistory'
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
const MAX_PATH_FILTERS = 100
/** Octopus accepts a comma-separated list; new lines are a friendlier alternative for longer rules. */
function parsePathFilters(value: string) {
  return [...new Set(String(value ?? '').split(/\r?\n/).map((pattern) => pattern.trim()).filter(Boolean))]
}

function repositorySignature(repositories: GitRepositorySource[]) {
  return JSON.stringify(repositories.map((repository) => [
    repository.url, repository.branch, repository.accountId ?? null, repository.includePaths, repository.excludePaths,
  ]))
}

/** Mirrors the Engine's pattern constraints so obvious mistakes are caught before the trigger is saved. */
function validatePathFilters(includePaths: string[], excludePaths: string[]) {
  if (includePaths.length > MAX_PATH_FILTERS || excludePaths.length > MAX_PATH_FILTERS) {
    return 'Each repository supports up to 100 include and 100 exclude path patterns.'
  }
  for (const pattern of [...includePaths, ...excludePaths]) {
    if (pattern.length > 512) return `“${pattern}” is longer than 512 characters.`
    if (pattern.startsWith('/')) return `“${pattern}” must be relative to the repository root.`
    if (pattern.includes('\\')) return `“${pattern}” must use forward slashes.`
    for (let open = pattern.indexOf('['); open >= 0;) {
      const close = pattern.indexOf(']', open + 1)
      const characters = pattern.slice(open + 1, close)
      if (close < 0 || !/^[A-Za-z0-9-]+$/.test(characters)) return `“${pattern}” has an invalid character class.`
      try {
        new RegExp(`[${characters}]`)
      } catch {
        return `“${pattern}” has an invalid character class.`
      }
      open = pattern.indexOf('[', close + 1)
    }
  }
  return ''
}

export function GitRepositoryTriggerSummary({ configuration, trigger }: {
  configuration: Record<string, unknown>
  trigger?: ProjectTriggerSummary
}) {
  const config = readGitRepositoryConfiguration(configuration)
  return (
    <Descriptions size="small" column={1}>
      <Descriptions.Item label="Channel">
        {config.channelId == null ? 'No channel selected' : (trigger?.channelName ?? `Channel #${config.channelId}`)}
      </Descriptions.Item>
      {config.useDefaultReleaseVersioning && (
        <Descriptions.Item label="Release versioning">Default Squid versioning</Descriptions.Item>
      )}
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
  scope, trigger, projectLifecycleId, cancelPath, onSaved, onNotFound, renderActions,
}: ProjectTriggerEditorProps & {
  renderActions?: (trigger: ProjectTriggerDetail, dirty: boolean, saving: boolean) => ReactNode
}) {
  const [form] = Form.useForm<Values>()
  const { space } = useSpace()
  const [initial, setInitial] = useState<Values>(() => ({
    ...readGitRepositoryConfiguration(trigger?.configuration),
    name: trigger?.name ?? '',
    description: trigger?.description ?? '',
    isDisabled: trigger?.isDisabled ?? false,
  }))
  const [current, setCurrent] = useState(trigger)
  const [saving, setSaving] = useState(false)
  const [reloading, setReloading] = useState(false)
  const [refreshRequired, setRefreshRequired] = useState(false)
  const [conflict, setConflict] = useState('')
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [filterRepositoryId, setFilterRepositoryId] = useState<string | null>(null)
  const [filterInclude, setFilterInclude] = useState('')
  const [filterExclude, setFilterExclude] = useState('')
  const [filterError, setFilterError] = useState('')
  const removedRepositories = useRef(new Map<string, GitRepositorySource>())
  const options = useGitRepositoryTriggerOptions(scope, search)
  const name = Form.useWatch('name', form) ?? initial.name
  const description = Form.useWatch('description', form) ?? initial.description
  const channelId = Form.useWatch('channelId', form) ?? initial.channelId
  const repositories = Form.useWatch('repositories', form) ?? initial.repositories
  const useDefaultReleaseVersioning = Form.useWatch('useDefaultReleaseVersioning', form) ?? initial.useDefaultReleaseVersioning ?? false

  const canUpdate = !current || (current.isAvailable
    && current.triggerType === gitRepositoryCreateRelease.triggerType
    && current.actionType === gitRepositoryCreateRelease.actionType)
  const [repositoryConflict, setRepositoryConflict] = useState(false)
  const editingDisabled = saving || refreshRequired || repositoryConflict || !canUpdate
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
  const openFilterDialog = (repository: GitRepositorySource) => {
    setFilterRepositoryId(repositoryKey(repository))
    setFilterInclude(repository.includePaths.join('\n'))
    setFilterExclude(repository.excludePaths.join('\n'))
    setFilterError('')
  }
  const closeFilterDialog = () => {
    setFilterRepositoryId(null)
    setFilterError('')
  }
  const saveFilterDialog = () => {
    if (editingDisabled) return
    const includePaths = parsePathFilters(filterInclude)
    const excludePaths = parsePathFilters(filterExclude)
    const validation = validatePathFilters(includePaths, excludePaths)
    if (validation) {
      setFilterError(validation)
      return
    }
    const currentRepositories = (form.getFieldValue('repositories') ?? []) as GitRepositorySource[]
    form.setFieldsValue({
      repositories: currentRepositories.map((repository) => (
        repositoryKey(repository) === filterRepositoryId ? { ...repository, includePaths, excludePaths } : repository
      )),
    })
    closeFilterDialog()
  }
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
      // A branch override means the saved url+branch no longer matches the step's reference. Borrow the step names of
      // the same URL so the row still explains where the repository comes from.
      const referenced = options.knownSources.find((source) => source.id === repositoryKey(repository))
        ?? options.knownSources.find((source) => triggerSourceKey(source.url, branch) === triggerSourceKey(url, branch))
      return {
        id: repositoryKey(repository),
        url,
        branch,
        stepIds: referenced?.stepIds ?? [],
        stepNames: referenced?.stepNames ?? [],
        actionNames: referenced?.actionNames ?? [],
        isSupported: supported,
        unsupportedReason: supported ? null : 'Engine can only watch absolute HTTPS repository URLs with a short branch name.',
      }
    })
  const availableSources = [...options.sources, ...configuredOnlySources]
  const searchResults = availableSources.filter((source) => matchesGitRepositorySource(source, search))
  const accountOptions: { value: number; label: string; disabled?: boolean }[] = options.accounts
    .map((account) => ({ value: account.id, label: account.name }))
  // Keep a saved account visible even when it was deleted, renamed or is no longer eligible, so the form never silently
  // drops it and the user can see what is still stored on the trigger.
  for (const repository of repositories) {
    if (repository.accountId != null && !accountOptions.some(({ value }) => value === repository.accountId)) {
      accountOptions.push({ value: repository.accountId, label: `Account #${repository.accountId}`, disabled: true })
    }
  }
  /** Collapsed rows summarise what is configured, exactly like Octopus' trigger page. */
  const displayName = String(name ?? '').trim()
  const displayDescription = String(description ?? '').trim()
  const repositoryCount = repositories.length

  useEffect(() => {
    if (trigger || channelId != null || options.loadingChannels) return
    const defaultChannel = options.channels.find((channel) => channel.isDefault)
    if (defaultChannel) {
      form.setFieldValue('channelId', defaultChannel.id)
      setInitial((prev) => prev.channelId == null ? { ...prev, channelId: defaultChannel.id } : prev)
    }
  }, [channelId, form, options.channels, options.loadingChannels, trigger])

  const readLatest = async () => {
    if (!trigger || reloading) return
    setRefreshRequired(true)
    setReloading(true)
    try {
      const latest = await getProjectTrigger({ ...scope, triggerId: trigger.id })
      const values = form.getFieldsValue(true)
      const baseline = {
        ...readGitRepositoryConfiguration(latest.configuration),
        name: latest.name,
        description: latest.description ?? '',
        isDisabled: latest.isDisabled,
      }
      const original = repositorySignature(initial.repositories)
      const draft = repositorySignature(values.repositories)
      const server = repositorySignature(baseline.repositories)
      setRepositoryConflict(draft !== original && server !== original && draft !== server)
      removedRepositories.current.clear()
      form.setFieldsValue({
        name: values.name.trim() === initial.name.trim() ? baseline.name : values.name,
        description: values.description === initial.description ? baseline.description : values.description,
        channelId: values.channelId === initial.channelId ? baseline.channelId : values.channelId,
        repositories: draft === original ? baseline.repositories : values.repositories,
        useDefaultReleaseVersioning: Boolean(values.useDefaultReleaseVersioning) === Boolean(initial.useDefaultReleaseVersioning)
          ? baseline.useDefaultReleaseVersioning
          : values.useDefaultReleaseVersioning,
      })
      setInitial(baseline)
      setCurrent(latest)
      setRefreshRequired(false)
      setError('')
    } catch (err) {
      if (triggerErrorCode(err) === 404) onNotFound()
      else setError(triggerErrorMessage(err, 'Failed to load the latest revision.'))
    } finally {
      setReloading(false)
    }
  }

  /** Toggles one repository without touching the rest: the search text never changes what is selected. */
  const toggleSource = (sourceId: string) => {
    if (editingDisabled) return
    const source = availableSources.find((item) => item.id === sourceId)
    if (!source) return
    const currentRepositories = (form.getFieldValue('repositories') ?? []) as GitRepositorySource[]
    // Removing is always allowed: an invalid repository saved earlier must not become impossible to unselect.
    const removed = currentRepositories.find((repository) => repositoryKey(repository) === sourceId)
    if (removed) {
      removedRepositories.current.set(sourceId, removed)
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
    // Re-selecting a repository restores the filters it had before it was unchecked in this session.
    const savedRepository = removedRepositories.current.get(source.id)
      ?? initial.repositories.find((repository) => repositoryKey(repository) === source.id)
    form.setFieldValue('repositories', [...currentRepositories, savedRepository ?? {
      sourceId: source.id,
      url: source.url,
      branch: source.branch,
      includePaths: [],
      excludePaths: [],
    }])
  }

  /** Updates one selected repository without rebuilding the whole list, so branch/account edits keep filters intact. */
  const updateRepository = (repository: GitRepositorySource, patch: Partial<GitRepositorySource>) => {
    if (editingDisabled) return
    const key = repositoryKey(repository)
    const currentRepositories = (form.getFieldValue('repositories') ?? []) as GitRepositorySource[]
    form.setFieldsValue({
      repositories: currentRepositories.map((item) => (
        repositoryKey(item) === key ? { ...item, ...patch } : item
      )),
    })
  }

  const save = async (values: Values) => {
    if (editingDisabled || filterRepositoryId != null || !dirty) return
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
    const repositoryKeys = values.repositories.map(({ url, branch }) => triggerSourceKey(url, branch))
    if (new Set(repositoryKeys).size !== repositoryKeys.length) {
      setError('Each repository URL and branch combination must be unique.')
      return
    }
    const pathError = values.repositories.map(({ includePaths, excludePaths }) => validatePathFilters(includePaths, excludePaths))
      .find(Boolean)
    if (pathError) {
      setError(pathError)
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
        const configuration: Record<string, unknown> = { ...current.configuration }
        if (!current.configuration) configuration.schemaVersion = 1
        if (channelChanged || !current.configuration) configuration.channelId = values.channelId
        if (!current.configuration || repositorySignature(values.repositories) !== repositorySignature(initial.repositories)) {
          configuration.repositories = payloadRepositories
        }
        const nextVersioning = values.useDefaultReleaseVersioning === true
        const initialVersioning = initial.useDefaultReleaseVersioning === true
        if (!current.configuration || nextVersioning !== initialVersioning) {
          if (nextVersioning) configuration.useDefaultReleaseVersioning = true
          else delete configuration.useDefaultReleaseVersioning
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
            ...(values.useDefaultReleaseVersioning ? { useDefaultReleaseVersioning: true } : {}),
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

  const repositoriesDirty = repositorySignature(repositories) !== repositorySignature(initial.repositories)
  const channelChanged = channelId !== initial.channelId
  const versioningChanged = Boolean(useDefaultReleaseVersioning) !== Boolean(initial.useDefaultReleaseVersioning)
  const dirty = repositoriesDirty || displayName !== initial.name.trim() || description !== initial.description || channelChanged || versioningChanged
  const saveDisabled = editingDisabled || filterRepositoryId != null || !String(name ?? '').trim() || channelId == null
    || repositories.length < 1 || repositories.some(invalidRepository)
    || ((!current || channelChanged) && !!options.channelError && options.channels.length === 0)
  const filterRepository = repositories.find((repository) => repositoryKey(repository) === filterRepositoryId)
  const filterDialogTitle = filterRepository
    && (filterRepository.includePaths.length > 0 || filterRepository.excludePaths.length > 0)
    ? 'Edit File Path Filters'
    : 'Add File Path Filters'

  const sections = [
    {
      title: 'Name',
      hint: displayName || 'Please enter a name for your release trigger',
      expandedHint: 'Enter a name for your release trigger.',
      defaultOpen: true,
      content: (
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
          <Input placeholder="Release trigger name" aria-label="Name" maxLength={200} />
        </Form.Item>
      ),
    },
    {
      title: 'Description',
      hint: displayDescription || 'Please enter a description for your trigger',
      expandedHint: 'Enter a description for your trigger.',
      defaultOpen: true,
      content: (
        <Form.Item name="description">
          <Input.TextArea
            placeholder="Trigger description"
            aria-label="Description"
            autoSize={{ minRows: 2, maxRows: 8 }}
          />
        </Form.Item>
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
          <div className="max-w-[420px]">
            <Form.Item
              name="channelId"
              rules={[{ required: true, message: 'Select a channel.' }]}
              extra="Releases will be created in this channel and must satisfy the selected channel's rules."
            >
              <Select
                aria-label="Channel"
                placeholder="Select a channel"
                options={channelOptions}
                loading={options.loadingChannels}
                disabled={editingDisabled || options.loadingChannels || (!!options.channelError && options.channels.length === 0)}
                showSearch
                optionFilterProp="label"
              />
            </Form.Item>
          </div>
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
            <div className="mt-1 max-w-[640px]">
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
                            <span className="mt-[3px] h-3 w-3 rounded-[2px] border border-[var(--sq-border-control)] bg-[var(--sq-bg-subtle)]" />
                            {index < phases.length - 1 && <span className="mt-0.5 w-px flex-1 bg-[var(--sq-border-control)] opacity-60" />}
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
          <Form.Item
            name="useDefaultReleaseVersioning"
            valuePropName="checked"
            className="!mb-0 !mt-3"
            extra="Override custom or unrecognized release versioning strategies (such as projects imported from Octopus) with Squid's default numeric versioning."
          >
            <Checkbox disabled={editingDisabled}>Use default Squid release versioning</Checkbox>
          </Form.Item>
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
                <div className="mb-4 w-full max-w-[320px]">
                  <Input
                    aria-label="Search by step or repository"
                    placeholder="Search by step or repository name"
                    prefix={<SearchOutlined className="text-[var(--sq-text-quaternary)]" />}
                    allowClear
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') setSearch('')
                    }}
                  />
                </div>
                {options.sourceError && (
                  <Alert
                    className="mb-3"
                    type="error"
                    showIcon
                    message="Git repository sources unavailable"
                    description={options.sourceError}
                    action={<button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" onClick={options.retrySources}>Retry</button>}
                  />
                )}
                {options.loadingSources && availableSources.length === 0 ? (
                  <p className="m-0 text-[13px] text-[var(--sq-text-tertiary)]">Loading Git repositories…</p>
                ) : availableSources.length === 0 ? null : (
                  <div className="overflow-x-auto rounded-lg border border-[var(--sq-border-hairline)]" role="group" aria-label="Git repository sources">
                    <table className="min-w-full border-collapse text-[13px]">
                      <thead>
                        <tr className="border-b border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)]/40 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--sq-text-tertiary)]">
                          <th scope="col" className="w-[40%] px-4 py-2.5 text-left font-semibold">Repository</th>
                          <th scope="col" className="px-4 py-2.5 text-left font-semibold">Step</th>
                        </tr>
                      </thead>
                      <tbody>
                        {searchResults.length === 0 ? (
                          <tr>
                            <td colSpan={2} className="px-4 py-3 text-[13px] text-[var(--sq-text-tertiary)]">
                              {options.loadingSources
                                ? 'Searching Git repositories…'
                                : `No repositories match “${search.trim()}”.`}
                            </td>
                          </tr>
                        ) : searchResults.map((source) => {
                          const checked = selectedIds.has(source.id)
                          const selectedRepository = repositories.find((repository) => repositoryKey(repository) === source.id)
                          const hasFilters = !!selectedRepository
                            && (selectedRepository.includePaths.length > 0 || selectedRepository.excludePaths.length > 0)
                          return (
                            <tr key={source.id} className="border-b border-[var(--sq-border-hairline)] last:border-b-0">
                              <td className="px-4 py-3 align-top">
                                <label
                                  className={`flex min-w-0 items-start gap-2.5 ${
                                    source.isSupported ? 'cursor-pointer' : 'cursor-not-allowed opacity-70'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[var(--sq-accent-text)]"
                                    checked={checked}
                                    disabled={editingDisabled || (!source.isSupported && !checked)}
                                    onChange={() => toggleSource(source.id)}
                                    aria-label={`${gitRepositorySourceLabel(source)} (${source.branch || 'branch unavailable'})`}
                                  />
                                  <span className="min-w-0">
                                    <span className="flex flex-wrap items-center gap-1.5 text-[13px] text-[var(--sq-text-primary)]">
                                      {source.url.includes('github.com') ? (
                                        <GithubOutlined aria-hidden />
                                      ) : (
                                        <CodeOutlined aria-hidden />
                                      )}
                                      <span>{gitRepositorySourceLabel(source)}</span>
                                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--sq-bg-subtle)] px-2 py-0.5 text-[11.5px] font-normal text-[var(--sq-text-secondary)]">
                                        <BranchesOutlined aria-hidden />
                                        {selectedRepository?.branch || source.branch || 'Branch unavailable'}
                                      </span>
                                    </span>
                                    {source.unsupportedReason && (
                                      <span className="mt-0.5 block text-[11.5px] leading-4 text-amber-700">
                                        {source.unsupportedReason}
                                      </span>
                                    )}
                                  </span>
                                </label>
                                {checked && selectedRepository && (
                                  <div className="ml-[22px] mt-2.5">
                                    {hasFilters && (
                                      <div className="mb-1.5 space-y-0.5 text-[11.5px] leading-4 text-[var(--sq-text-secondary)]">
                                        {selectedRepository.includePaths.length > 0 && (
                                          <div className="break-all">
                                            <span className="font-medium text-[var(--sq-text-primary)]">Include:</span>{' '}
                                            {selectedRepository.includePaths.join(', ')}
                                          </div>
                                        )}
                                        {selectedRepository.excludePaths.length > 0 && (
                                          <div className="break-all">
                                            <span className="font-medium text-[var(--sq-text-primary)]">Exclude:</span>{' '}
                                            {selectedRepository.excludePaths.join(', ')}
                                          </div>
                                        )}
                                      </div>
                                    )}
                                    <button
                                      type="button"
                                      className="sq-btn sq-btn-neutral sq-btn-sm"
                                      disabled={editingDisabled}
                                      onClick={() => openFilterDialog(selectedRepository)}
                                    >
                                      <FilterOutlined aria-hidden />
                                      {hasFilters ? 'Edit file path filters' : 'Add file path filters'}
                                    </button>
                                    <div className="mt-3 grid max-w-[560px] grid-cols-1 gap-2.5 sm:grid-cols-2">
                                      <div>
                                        <div className="mb-1 text-[12px] font-medium text-[var(--sq-text-secondary)]">Branch</div>
                                        <Input
                                          aria-label={`Branch for ${gitRepositorySourceLabel(source)}`}
                                          disabled={editingDisabled}
                                          value={selectedRepository.branch}
                                          onChange={(event) => updateRepository(selectedRepository, { branch: event.target.value })}
                                          placeholder="main"
                                        />
                                        {!isGitBranch(selectedRepository.branch) && (
                                          <div className="mt-1 text-[11.5px] text-red-600">Enter a valid short branch name.</div>
                                        )}
                                      </div>
                                      <div>
                                        <div className="mb-1 text-[12px] font-medium text-[var(--sq-text-secondary)]">Credential</div>
                                        <Select
                                          aria-label={`Credential for ${gitRepositorySourceLabel(source)}`}
                                          className="w-full"
                                          disabled={editingDisabled}
                                          allowClear
                                          placeholder="None (public repository)"
                                          value={selectedRepository.accountId ?? undefined}
                                          onChange={(value?: number) => updateRepository(selectedRepository, { accountId: value })}
                                          options={accountOptions}
                                          loading={options.loadingAccounts}
                                          showSearch
                                          optionFilterProp="label"
                                        />
                                      </div>
                                    </div>
                                    <div className="mt-1.5 text-[11.5px] leading-4 text-[var(--sq-text-tertiary)]">
                                      Choose a Username/Password or Token deployment account for a private repository.
                                      Leave the credential empty for a public repository.
                                      <div className="mt-1 break-words">
                                        Private repository access is denied by default. An administrator must allow the repository’s
                                        exact HTTPS origin (host and port) for this account in the server setting{' '}
                                        <code>GitSource:CredentialOrigins:{selectedRepository.accountId ?? '<accountId>'}</code>.
                                      </div>
                                    </div>
                                    {options.accountError && (
                                      <div className="mt-1 text-[11.5px] text-amber-700">
                                        {options.accountError}{' '}
                                        <button
                                          type="button"
                                          className="cursor-pointer border-0 bg-transparent p-0 text-[11.5px] font-medium text-[var(--sq-accent-text)] hover:underline"
                                          onClick={options.retryAccounts}
                                        >
                                          Retry
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td className="min-w-0 px-4 py-3 align-top">
                                {source.stepNames.length === 0 ? (
                                  <span className="text-[12.5px] text-[var(--sq-text-tertiary)]">
                                    {options.completeSourceList ? 'Not referenced by the deployment process' : 'No step reference available'}
                                  </span>
                                ) : source.stepNames.map((stepName) => (
                                  <div key={stepName} className="flex items-center gap-1.5 text-[13px] text-[var(--sq-text-primary)]">
                                    <AppstoreOutlined className="text-[var(--sq-accent-text)]" aria-hidden />
                                    <span className="truncate">{stepName}</span>
                                  </div>
                                ))}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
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
    <>
      <TriggerEditorForm
      form={form}
      initial={initial}
      title={current ? current.name : 'Create Git Repository Trigger'}
      backLabel={current ? 'Triggers' : 'Choose a type'}
      editing={!!trigger}
      cancelPath={cancelPath}
      saving={saving}
      saveDisabled={saveDisabled}
      saveLabel="Save"
      banner={current?.isDisabled ? 'This trigger is currently disabled' : undefined}
      requireDirty
      dirty={dirty}
      headerActions={current && renderActions?.(current, dirty, editingDisabled)}
      onFinish={save}
      sections={sections}
      afterSections={current && ((expansion) => <GitRepositoryTriggerHistory scope={scope} trigger={current} expansion={expansion} />)}
    >
      {repositoryConflict && (
        <Alert type="warning" showIcon
          message="Repository settings changed on the server and in your draft."
          description="Review your draft before loading the latest repositories. Reapply your repository changes afterwards."
          action={<button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" onClick={() => {
            form.setFieldValue('repositories', initial.repositories)
            setRepositoryConflict(false)
            setConflict('')
          }}>Discard local repository edits and reload</button>}
        />
      )}
      {conflict && !repositoryConflict && (
        <Alert
          type="warning"
          showIcon
          message={conflict}
          description={refreshRequired
            ? 'Load the latest revision to continue. Your edits are still in the form.'
            : `Latest revision is ${current?.revision}. Review your edits before saving them against this revision.`}
          action={refreshRequired && (
            <button
              type="button"
              className="sq-btn sq-btn-neutral sq-btn-sm"
              disabled={reloading}
              aria-busy={reloading}
              onClick={() => { void readLatest() }}
            >
              {reloading ? <><span className="sq-btn-spinner" aria-hidden />Reloading…</> : 'Reload revision'}
            </button>
          )}
        />
      )}
      {!canUpdate && (
        <Alert type="warning" showIcon message="The latest revision cannot be edited." />
      )}
      {current && canUpdate && current.configuration == null && (
        <Alert type="warning" showIcon message="Select a channel and repositories to replace the unavailable configuration." />
      )}
      {error && <Alert type="error" showIcon message={error} />}
      </TriggerEditorForm>
      <Modal
        open={filterRepositoryId != null}
        title={filterDialogTitle}
        footer={null}
        width={680}
        centered
        destroyOnHidden
        onCancel={closeFilterDialog}
      >
        <p className="m-0 text-[13px] leading-5 text-[var(--sq-text-secondary)]">
          Enter paths relative to the repository root, one pattern per line. Use <code>*</code> and <code>?</code> within a path segment,{' '}
          <code>**</code> across directories, and ranges such as <code>[0-9]</code> for one character. Use the Exclude field for paths to ignore.
          Clear both fields to watch all paths.
        </p>
        <label htmlFor="git-trigger-include-paths" className="mb-1 mt-5 block text-[13px] font-medium text-[var(--sq-text-secondary)]">
          Include
        </label>
        <Input.TextArea
          id="git-trigger-include-paths"
          aria-label="Include"
          value={filterInclude}
          onChange={(event) => setFilterInclude(event.target.value)}
          placeholder="src/Api/**"
          autoSize={{ minRows: 3, maxRows: 8 }}
        />
        <label htmlFor="git-trigger-exclude-paths" className="mb-1 mt-4 block text-[13px] font-medium text-[var(--sq-text-secondary)]">
          Exclude
        </label>
        <Input.TextArea
          id="git-trigger-exclude-paths"
          aria-label="Exclude"
          value={filterExclude}
          onChange={(event) => setFilterExclude(event.target.value)}
          placeholder="tests/**"
          autoSize={{ minRows: 3, maxRows: 8 }}
        />
        {filterError && <Alert className="mt-3" type="error" showIcon message={filterError} />}
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className="sq-btn sq-btn-neutral" onClick={closeFilterDialog}>
            Cancel
          </button>
          <button type="button" className="sq-btn sq-btn-primary" disabled={editingDisabled} onClick={saveFilterDialog}>
            Save
          </button>
        </div>
      </Modal>
    </>
  )
}
