import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Input, message, Modal } from 'antd'
import { AppstoreOutlined, CheckCircleOutlined, CopyOutlined, ExportOutlined, WarningOutlined } from '@ant-design/icons'
import PageContainer from 'components/PageContainer'
import { DetailHeader, DetailTabs, EmptyState, ListRows, ListSkeleton, ResourceRow, StatusChip } from 'components/listPage/ListPage'
import { usePermissions } from 'contexts/PermissionContext'
import { useSpace } from 'contexts/SpaceContext'
import { getApp, goBackTo, type AppDetail, type AppVersion } from 'pages/apis/apps'
import { apiErrorMessage } from 'pages/packages/packageUi'
import { decidesOf, type AccessChange } from 'pages/project-access/accessModel'
import { ProjectAccess } from 'pages/project-access/ProjectAccess'
import { ShareButton } from 'pages/project-access/ShareProject'
import { useMyProjectPermissions } from 'pages/project-access/useMyProjectPermissions'
import { canDeployApp, canPublishStored, mayDeleteProject, mayEditProject, onlyPublishesApps, uploadsTo } from './access'
import { consequenceOf, describeProblem, displayAddress, folderError, originOf, portError, POSTGRESQL, STATUS, timeAgo, uploadRefusalOf, variableNameError, whereItRuns } from './appsModel'
import { DatabaseCard } from './DatabaseCard'
import { DatabaseField } from './DatabaseField'
import { FailureAdviceModal } from './FailureAdviceModal'
import { helpsTo, needsVariables } from './help'
import { KeepFolderField } from './KeepFolderField'
import { KeptFilesCard } from './KeptFilesCard'
import { NewVersionModal } from './NewVersionModal'
import { PublishProgress } from './PublishProgress'
import { RepositoryFact } from './RepositoryFact'
import { openSetups, pathOfSetup, pathOfStarted, reachedTheServer, startPublish, stateOfStarted, type Started } from './setups'
import type { SettingsFill } from './suggestions'
import { useAppSteps } from './useAppSteps'
import { useDatabases } from './useDatabases'
import { useKeptFiles } from './useKeptFiles'
import { useAppVariables } from './useAppVariables'
import { usePolling } from './usePolling'
import { usePublishQuestions, type Answers } from './usePublishQuestions'
import { hasProblem, inputsOf, isOwnVariable } from './variables'
import { AppVariablesField } from './AppVariablesField'
import './apps.css'

const PUBLISHING_POLL_MS = 2_000
const IDLE_POLL_MS = 30_000

type Tab = 'overview' | 'versions' | 'settings' | 'access'

function Address({ address }: { address: string }) {
  const copy = () => navigator.clipboard.writeText(address).then(() => message.success('Address copied'), () => message.error('Copy it by hand: the browser did not allow it.'))

  return (
    <div className="apps-address">
      <a href={address} target="_blank" rel="noopener noreferrer">{displayAddress(address)}</a>
      <button type="button" className="sq-btn sq-btn-neutral" onClick={() => void copy()}><CopyOutlined aria-hidden />Copy</button>
      <a className="sq-btn sq-btn-primary" href={address} target="_blank" rel="noopener noreferrer"><ExportOutlined aria-hidden />Open</a>
    </div>
  )
}

interface ProblemBannerProps {
  app: AppDetail
  spaceId: number
  tasksPath: string
  /** Each absent where the reader may not do it. */
  onSettings: (() => void) | null
  onNewVersion: (() => void) | null
  onPublished: ((started: Started) => void) | null
  onAsk: (() => void) | null
}

function ProblemBanner({ app, spaceId, tasksPath, onSettings, onNewVersion, onPublished, onAsk }: ProblemBannerProps) {
  const [starting, setStarting] = useState(false)
  const { ask, questionOf } = usePublishQuestions()

  if (!app.problem || app.status === 'Publishing') return null

  const { help, version: failedVersion } = app.problem
  // About the server alone there is nothing to publish again.
  const failed = helpsTo(help, 'retry') && onPublished ? app.versions.find(({ version }) => version === failedVersion) : undefined

  const publishAgain = async (answers: Answers = {}) => {
    if (!failed || !onPublished) return
    setStarting(true)

    try {
      onPublished(await startPublish({ spaceId, projectId: app.projectId, packageId: app.packageId, version: failed.version, packageSha256: failed.packageSha256, ...answers }))
    } catch (error) {
      if (!ask(error, answers)) message.error(apiErrorMessage(error, 'Publishing could not be started.'))
    } finally {
      setStarting(false)
    }
  }

  const question = questionOf(starting, (answers) => void publishAgain(answers))
  if (question) return question

  const text = describeProblem(app.problem, app.kind)

  return (
    <div className="apps-banner" data-tone={app.version ? 'warning' : 'danger'} role="alert">
      <WarningOutlined className="apps-banner-icon" aria-hidden />
      <div className="min-w-0 flex-1 basis-[280px]">
        <div className="apps-strong">{app.problem.version && app.version ? `Version ${app.problem.version} did not go online: ` : ''}{text.title}</div>
        <div className="text-[13px] leading-5 text-[var(--sq-text-secondary)]">{[text.help, consequenceOf(app)].filter(Boolean).join(' ')}</div>
      </div>
      {text.fixInSettings && onSettings ? <button type="button" className="sq-btn sq-btn-neutral" onClick={onSettings}>Change settings</button> : null}
      {helpsTo(help, 'new_version') && onNewVersion ? <button type="button" className="sq-btn sq-btn-neutral" onClick={onNewVersion}>Publish a fixed version</button> : null}
      {failed ? <button type="button" className="sq-btn sq-btn-neutral" disabled={starting} onClick={() => void publishAgain()}>Publish again</button> : null}
      {onAsk ? <button type="button" className="sq-btn sq-btn-neutral" onClick={onAsk}>Ask AI why</button> : null}
      {text.fixInTasks ? <Link className="sq-btn sq-btn-neutral" to={tasksPath}>Open its tasks</Link> : null}
    </div>
  )
}

function VersionRow({ version, busy, onGoBack }: { version: AppVersion; busy: boolean; onGoBack: ((version: AppVersion) => void) | null }) {
  const running = ['Pending', 'Executing', 'Cancelling'].includes(version.state ?? '')

  return (
    <ResourceRow
      title={`Version ${version.version}`}
      badges={version.isOnline ? <StatusChip tone="success">Online now</StatusChip> : running ? <StatusChip tone="info">Publishing</StatusChip> : version.problem?.code === 'waiting' ? <StatusChip tone="warning">Waiting for someone</StatusChip> : version.problem ? <StatusChip tone="danger">Did not go online</StatusChip> : null}
      description={[timeAgo(version.at), originOf(version.origin), version.problem ? describeProblem(version.problem).title : ''].filter(Boolean).join(', ')}
      actions={version.canGoBackTo && onGoBack ? <button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" disabled={busy} onClick={() => onGoBack(version)}>Go back to this</button> : undefined}
    />
  )
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="flex gap-3 border-t border-[var(--sq-border-hairline)] px-5 py-2.5 text-[13.5px] first:border-t-0"><span className="apps-muted w-28 flex-none">{label}</span><span className="min-w-0 break-words">{children}</span></div>
}

/** The app may have stopped for want of a variable: what it has and what its files name, and the same version again with it. */
function VariablesRepair({ app, spaceId, variablesPage, onPublished }: { app: AppDetail; spaceId: number; variablesPage: string; onPublished: (started: Started) => void }) {
  const failed = versionToPublish(app)
  const { answer, rows, setRows } = useAppVariables(app, failed?.version)
  const [tried, setTried] = useState(false)
  const [starting, setStarting] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const { ask, questionOf } = usePublishQuestions()

  if (!failed || answer.state === 'none' || answer.state === 'new' || answer.state === 'loading') return null

  const canEdit = answer.state === 'shown' && answer.variables.canEdit

  const publish = async (answers: Answers = {}) => {
    setTried(true)
    if (hasProblem(rows)) return
    setStarting(true)
    setFailure(null)

    try {
      const variables = inputsOf(rows)
      onPublished(await startPublish({ spaceId, projectId: app.projectId, packageId: app.packageId, version: failed.version, packageSha256: failed.packageSha256, ...(variables.length > 0 ? { variables } : {}), ...answers }))
    } catch (error) {
      if (!ask(error, answers)) setFailure(apiErrorMessage(error, 'Publishing could not be started.'))
      setStarting(false)
    }
  }

  return (
    <>
      {questionOf(starting, (answers) => void publish(answers))}
      <section className="sq-list-card mb-4" aria-label="Variables of the app">
        <AppVariablesField answer={answer} rows={rows} tried={tried} disabled={starting} version={app.version} variablesPage={variablesPage} onChange={setRows} />
        {canEdit ? (
          <div className="flex flex-wrap items-center gap-3 border-t border-[var(--sq-border-hairline)] px-5 py-4">
            <button type="button" className={`sq-btn sq-btn-primary ${starting ? 'is-loading' : ''}`} aria-busy={starting} disabled={starting} onClick={() => void publish()}>
              {starting ? <span className="sq-btn-spinner" aria-hidden /> : null}Publish version {failed.version} again
            </button>
            {failure ? <p className="apps-error m-0 w-full" role="alert">{failure}</p> : null}
          </div>
        ) : null}
      </section>
    </>
  )
}

function Settings({ app, spaceId, canKeep, canHaveDatabase, canPublish, variablesPage, filled, onPublished }: { app: AppDetail; spaceId: number; canKeep: boolean; canHaveDatabase: boolean; canPublish: boolean; variablesPage: string; filled?: SettingsFill; onPublished: (started: Started) => void }) {
  const [port, setPort] = useState(filled?.port ?? (app.containerPort ? String(app.containerPort) : ''))
  const [healthPath, setHealthPath] = useState(filled?.healthPath ?? app.healthPath ?? '')
  const [keepFolder, setKeepFolder] = useState(app.keepFolder ?? '')
  const hasDatabase = Boolean(app.database)
  const [wantsDatabase, setWantsDatabase] = useState(hasDatabase)
  const [databaseVariable, setDatabaseVariable] = useState(app.databaseVariable ?? '')
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const { ask, questionOf } = usePublishQuestions()
  const portProblem = portError(port, false)
  const keepsNow = app.keepFolder ?? ''
  const changesFolder = canKeep && keepFolder.trim() !== keepsNow
  const folderProblem = changesFolder ? folderError(keepFolder) : null
  const changesDatabase = canHaveDatabase && (wantsDatabase !== hasDatabase || (wantsDatabase && databaseVariable.trim() !== '' && databaseVariable.trim() !== (app.databaseVariable ?? '')))
  const databaseProblem = changesDatabase && wantsDatabase ? variableNameError(databaseVariable) : null
  const chosen = versionToPublish(app)
  const { answer, rows, setRows } = useAppVariables(app, chosen?.version, filled?.rows)
  const [tried, setTried] = useState(false)
  const variables = inputsOf(rows)
  // Stored since, on the Variables page or with a publish that failed: publishing gives them to the app.
  const waits = answer.state === 'shown' && answer.variables.items.some((variable) => isOwnVariable(variable) && variable.inUse === false)
  const isDockerfile = app.kind === 'dockerfile'
  const changed = (port.trim() !== '' && Number(port) !== app.containerPort) || (healthPath.trim() !== '' && healthPath.trim() !== app.healthPath) || changesFolder || changesDatabase || variables.length > 0 || waits

  const save = async (answers: Answers = {}) => {
    setTried(true)
    if (!chosen || portProblem || folderProblem || databaseProblem || hasProblem(rows)) return

    setSaving(true)
    setFailure(null)

    try {
      onPublished(await startPublish({ spaceId, projectId: app.projectId, packageId: app.packageId, version: chosen.version, packageSha256: chosen.packageSha256, ...(variables.length > 0 ? { variables } : {}), ...(isDockerfile && port.trim() ? { containerPort: Number(port) } : {}), ...(healthPath.trim() ? { healthPath: healthPath.trim() } : {}), ...(changesFolder ? { keepFolder: keepFolder.trim() } : {}), ...(changesDatabase ? { database: wantsDatabase ? POSTGRESQL : '' } : {}), ...(changesDatabase && wantsDatabase && databaseVariable.trim() ? { databaseVariable: databaseVariable.trim() } : {}), ...answers }))
    } catch (error) {
      if (!ask(error, answers)) setFailure(apiErrorMessage(error, 'The change could not be published.'))
      setSaving(false)
    }
  }

  const disabled = !canPublish || saving
  const note = useRef<HTMLParagraphElement>(null)

  // The dialog it was filled in from is gone, with the button that opened it.
  useEffect(() => { note.current?.focus() }, [])

  return (
    <>
      {questionOf(saving, (answers) => void save(answers))}
      {filled ? <p ref={note} tabIndex={-1} className="apps-muted mb-3 mt-0">What you used of the AI&apos;s suggestions is filled in here. Nothing is published until you do it.</p> : null}
      <div className="sq-list-card">
        {isDockerfile ? (
          <div className="apps-field">
            <label className="apps-field-label" htmlFor="setting-port">Port</label>
            <div>
              <Input id="setting-port" inputMode="numeric" className="max-w-[160px]" value={port} placeholder="From your project" disabled={disabled} onChange={(event) => setPort(event.target.value)} />
              <p className="apps-muted m-0 mt-1">The port your app listens on. Its web address does not change.</p>
              {portProblem ? <p className="apps-error" role="alert">{portProblem}</p> : null}
            </div>
          </div>
        ) : null}
        <div className="apps-field">
          <label className="apps-field-label" htmlFor="setting-health">Page to check</label>
          <div>
            <Input id="setting-health" className="max-w-[320px]" value={healthPath} placeholder="From your project, else /" disabled={disabled} onChange={(event) => setHealthPath(event.target.value)} />
            <p className="apps-muted m-0 mt-1">Squid opens this page to see that a new version works before it replaces the old one.</p>
          </div>
        </div>
        {canKeep ? <KeepFolderField id="setting-keep" value={keepFolder} before={keepsNow} tried={tried} disabled={disabled} onChange={setKeepFolder} /> : null}
        {canHaveDatabase ? <DatabaseField id="setting-database" wanted={wantsDatabase} before={hasDatabase} variable={databaseVariable} tried={tried} disabled={disabled} onChange={setWantsDatabase} onVariable={setDatabaseVariable} /> : null}
        <AppVariablesField answer={answer} rows={rows} tried={tried} disabled={disabled} version={app.version} variablesPage={variablesPage} onChange={setRows} />
        {canPublish && chosen ? (
          <div className="flex flex-wrap items-center gap-3 border-t border-[var(--sq-border-hairline)] px-5 py-4">
            <button type="button" className={`sq-btn sq-btn-primary ${saving ? 'is-loading' : ''}`} aria-busy={saving} disabled={saving || !changed || Boolean(portProblem) || app.status === 'Publishing'} onClick={() => void save()}>
              {saving ? <span className="sq-btn-spinner" aria-hidden /> : null}Save and publish again
            </button>
            <span className="apps-muted">Publishes version {chosen.version} with these settings.</span>
            {failure ? <p className="apps-error m-0 w-full" role="alert">{failure}</p> : null}
          </div>
        ) : null}
      </div>
    </>
  )
}

/** The one that failed after a failure, else the one that is online: never one that nobody asked for. */
function versionToPublish({ versions, problem }: AppDetail) {
  return versions.find(({ version }) => version === problem?.version) ?? versions.find(({ isOnline }) => isOnline) ?? versions[0]
}

const AppPage = () => {
  const { space } = useSpace()
  const access = usePermissions()
  const navigate = useNavigate()
  const projectId = Number(useParams().projectId)
  const arrived = useLocation().state as { published?: boolean; newVersion?: boolean; askAbout?: number; portRepair?: { from: string; to: string }; copyNote?: string; sourceNotes?: string[] } | null
  const opensUpload = Boolean(arrived?.newVersion)
  const justPublished = Boolean(arrived?.published)
  // The task of the failure the dialog is about: it does not open again by itself for a later one.
  const [askedAbout, setAskedAbout] = useState(arrived?.askAbout ?? null)
  const opensDialog = opensUpload || Boolean(arrived?.askAbout)
  const [{ tab: chosenTab, filled }, show] = useState<{ tab: Tab; filled?: SettingsFill & { taskId: number } }>({ tab: 'overview' })
  const setTab = (next: Tab) => show({ tab: next })
  const [publishing, setPublishing] = useState(opensUpload)
  const [goingBack, setGoingBack] = useState(false)
  // The version a question is about, when going back publishes it again.
  const [backTo, setBackTo] = useState<AppVersion | null>(null)
  const { ask, questionOf } = usePublishQuestions()
  const [shared, setShared] = useState<AccessChange | null>(null)
  const { mine, reload: reloadMine } = useMyProjectPermissions(projectId)
  const decides = decidesOf(mine)
  const tab = chosenTab === 'access' && decides === 'no' ? 'overview' : chosenTab
  const { data, error, reload } = usePolling(async () => {
    const [app, setups] = await Promise.all([getApp(projectId), openSetups(projectId)])

    return { app, setup: setups[0] ?? null }
  }, `${space.id}/${projectId}`, (shown) => (shown?.setup || shown?.app.status === 'Publishing' ? PUBLISHING_POLL_MS : IDLE_POLL_MS))
  const app = data?.app
  const { kept, reload: readKept } = useKeptFiles(app ? app.projectId : null, app?.lastTaskId, app?.status)
  const { databases, reload: readDatabases } = useDatabases(app ? app.projectId : null, app?.lastTaskId, app?.status)
  const { steps, reload: readSteps } = useAppSteps(app?.canPublish ? app.projectId : null, app?.lastTaskId)

  // Once: the browser keeps it with the page, and would open the dialog again after a reload.
  useEffect(() => {
    if (opensDialog) navigate(`/${space.slug}/apps/${projectId}`, { replace: true, state: null })
  }, [opensDialog, navigate, space.slug, projectId])

  if (error) return <PageContainer><div className="sq-list-card"><EmptyState icon={<AppstoreOutlined />} title="This app could not be loaded" description={apiErrorMessage(error, 'Try again in a moment.')} action={<Link className="sq-btn sq-btn-neutral" to={`/${space.slug}/apps`}>All apps</Link>} /></div></PageContainer>
  if (!app) return <PageContainer><div className="sq-list-card"><ListSkeleton /></div></PageContainer>

  const status = STATUS[app.status]
  const canPublish = app.canPublish && canPublishStored(mine, app.environmentId, access)
  const uploads = canPublish ? uploadsTo(app, access) : null
  const refusal = canPublish && !uploads ? uploadRefusalOf(app) : null
  const isPublishing = app.status === 'Publishing'
  const setup = data.setup
  const failedNow = Boolean(app.problem && app.problem.code !== 'server_unreachable')
  const failedTask = canPublish && !setup && helpsTo(app.problem?.help, 'ask_ai') ? app.lastTaskId ?? null : null
  const showsSuccess = justPublished && app.status === 'Online'

  const variablesPage = `/${space.slug}/projects/${encodeURIComponent(app.slug)}/variables`

  const refresh = () => { setTab('overview'); reload() }
  const follow = (started: Started) => ('setupId' in started ? navigate(pathOfStarted(space.slug, started), { state: stateOfStarted(started) }) : refresh())

  // Deployed as it was, a version from before the app kept its folder or had its database would start without them.
  const hasData = Boolean(app.keepFolder || app.database)
  const publishAgain = async (version: AppVersion, answers: Answers = {}) => {
    setGoingBack(true)

    try {
      follow(await startPublish({ spaceId: space.id, projectId: app.projectId, packageId: app.packageId, version: version.version, packageSha256: version.packageSha256, ...answers }))
    } catch (failure) {
      if (ask(failure, answers)) setBackTo(version)
      else message.error(apiErrorMessage(failure, 'Going back could not be started.'))
    } finally {
      setGoingBack(false)
    }
  }

  const goBack = (version: AppVersion) => {
    Modal.confirm({
      title: `Go back to version ${version.version}?`,
      content: [app.version ? `Version ${app.version} stays online until version ${version.version} works.` : '', app.keepFolder ? `The files in ${app.keepFolder} do not go back: they stay as they are now.` : '', app.database ? 'Its database does not go back either: what a newer version changed in it stays changed.' : ''].filter(Boolean).join(' ') || undefined,
      okText: 'Go back',
      centered: true,
      onOk: async () => {
        if (hasData) return publishAgain(version)

        setGoingBack(true)
        try {
          await goBackTo(space.id, app, version)
          refresh()
        } catch (failure) {
          message.error(apiErrorMessage(failure, 'Going back could not be started.'))
        } finally {
          setGoingBack(false)
        }
      },
    })
  }

  const onGoBack = (hasData ? canPublish && !setup : canDeployApp(mine, app.environmentId, access)) ? goBack : null

  const renderVersions = (versions: AppVersion[]) => <ListRows>{versions.map((version) => <VersionRow key={version.deploymentId} version={version} busy={isPublishing || goingBack} onGoBack={onGoBack} />)}</ListRows>

  return (
    <PageContainer>
      <DetailHeader
        backTo={`/${space.slug}/apps`}
        backLabel="Apps"
        title={app.name}
        badges={<StatusChip tone={status.tone}>{status.label}</StatusChip>}
        extra={(
          <>
            <ShareButton projectId={app.projectId} projectName={app.name} decides={decides} onShared={(change) => { setShared(change); setTab('access') }} />
            {uploads ? <button type="button" className="sq-btn sq-btn-primary" disabled={isPublishing || Boolean(setup)} onClick={() => setPublishing(true)}>Publish new version</button> : null}
          </>
        )}
      />
      <DetailTabs<Tab> tabs={[{ key: 'overview', label: 'Overview' }, { key: 'versions', label: 'Versions' }, ...(app.canPublish ? [{ key: 'settings' as const, label: 'Settings' }] : []), ...(decides !== 'no' ? [{ key: 'access' as const, label: 'Access' }] : [])]} active={tab} onChange={setTab} />

      {backTo ? questionOf(goingBack, (answers) => void publishAgain(backTo, answers)) : null}
      {tab === 'overview' ? (
        <>
          {showsSuccess ? <div className="apps-banner" data-tone="success" role="status"><CheckCircleOutlined className="apps-banner-icon" aria-hidden /><div className="apps-strong">{app.name} is online</div></div> : null}
          {arrived?.portRepair ? <p className="apps-muted mb-3 mt-0">Squid changed the port your app listens on from {arrived.portRepair.from} to {arrived.portRepair.to} and published it again. Its web address did not change.</p> : null}
          {arrived?.copyNote ? <p className="apps-muted mb-3 mt-0">{arrived.copyNote}</p> : null}
          {arrived?.sourceNotes?.map((note) => <p key={note} className="apps-muted mb-3 mt-0 break-words">{note}</p>)}
          {setup && !reachedTheServer(setup) ? <div className="apps-banner" data-tone="info" role="status"><div className="min-w-0 flex-1 basis-[280px]"><div className="apps-strong">{setup.version ? `Version ${setup.version}` : 'A new version'} is being published</div></div><Link className="sq-btn sq-btn-neutral" to={pathOfSetup(space.slug, setup.id)}>See how far it is</Link></div> : null}
          {refusal ? <p className="apps-muted mb-3 mt-0">{refusal}</p> : null}
          <ProblemBanner key={`problem-${app.lastTaskId}`} app={app} spaceId={space.id} onNewVersion={uploads && !setup ? () => setPublishing(true) : null} onPublished={canPublish && !setup ? follow : null} tasksPath={`/${space.slug}/projects/${encodeURIComponent(app.slug)}/tasks`} onSettings={canPublish ? () => setTab('settings') : null} onAsk={failedTask ? () => setAskedAbout(failedTask) : null} />
          {app.problem && !isPublishing && needsVariables(app.problem.help) && canPublish && !setup ? <VariablesRepair key={`variables-${app.lastTaskId}`} app={app} spaceId={space.id} variablesPage={variablesPage} onPublished={follow} /> : null}
          {isPublishing ? <p className="apps-muted mb-3 mt-0">You can leave this page, publishing carries on.{app.version ? ` Version ${app.version} stays online until the new one works.` : ''}</p> : null}
          {app.lastTaskId && (isPublishing || failedNow) ? <PublishProgress key={app.lastTaskId} taskId={app.lastTaskId} onOver={reload} /> : null}
          {app.address ? <div className="mb-4"><Address address={app.address} /></div> : null}
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="sq-list-card">
              <h2 className="apps-heading border-b border-[var(--sq-border-hairline)] px-5 py-3.5">Recent versions</h2>
              {renderVersions(app.versions.slice(0, 3))}
            </section>
            <section className="sq-list-card self-start">
              <h2 className="apps-heading border-b border-[var(--sq-border-hairline)] px-5 py-3.5">Setup</h2>
              <Fact label="Runs on">{whereItRuns(app)}</Fact>
              <Fact label="Online version">{app.version ?? 'None yet'}</Fact>
              {app.source ? <Fact label="Repository"><RepositoryFact key={app.source.address} app={app} source={app.source} spaceId={space.id} onPublished={uploads === 'app' && !setup && !isPublishing ? follow : null} onChanged={reload} /></Fact> : null}
              {steps?.kept ? <Fact label="Steps">Managed by you. New versions use them as they are, until you let Squid make them again when you publish one.</Fact> : null}
              {onlyPublishesApps(access) ? null : <Fact label="Everything else"><Link to={`/${space.slug}/projects/${encodeURIComponent(app.slug)}`}>View in Deploy</Link></Fact>}
            </section>
          </div>
        </>
      ) : null}
      {tab === 'versions' ? <div className="sq-list-card">{renderVersions(app.versions)}</div> : null}
      {tab === 'settings' ? <Settings key={app.lastTaskId ?? 0} app={app} spaceId={space.id} canKeep={kept !== null && app.kind !== 'static-site'} canHaveDatabase={databases !== null && app.kind !== 'static-site'} canPublish={canPublish && !setup} variablesPage={variablesPage} filled={filled?.taskId === app.lastTaskId ? filled : undefined} onPublished={follow} /> : null}
      {tab === 'settings' && kept && kept.length > 0 ? <KeptFilesCard title="Kept files" files={kept} serverNames={app.servers} canDelete={mayDeleteProject(mine, access)} canForget={canPublish && app.problem?.code === 'kept_files_gone'} onChanged={readKept} /> : null}
      {tab === 'settings' && databases && databases.length > 0 ? <DatabaseCard title="Database" databases={databases} serverNames={app.servers} canBackUp={canDeployApp(mine, app.environmentId, access)} canRestore={mayEditProject(mine, access)} canDelete={mayDeleteProject(mine, access)} canForget={canPublish && ['database_files_gone', 'database_elsewhere'].includes(app.problem?.code ?? '')} onChanged={readDatabases} /> : null}
      {tab === 'access' && decides !== 'no' ? <ProjectAccess key={app.projectId} projectId={app.projectId} projectName={app.name} decides={decides} shared={shared} onChanged={() => { setShared(null); reloadMine() }} /> : null}
      {failedTask ? (
        <FailureAdviceModal
          key={`advice-${failedTask}`}
          app={app}
          taskId={failedTask}
          version={versionToPublish(app)?.version}
          open={askedAbout === failedTask}
          onClose={(taken) => {
            setAskedAbout(null)
            if (taken) show({ tab: 'settings', filled: { ...taken, taskId: failedTask } })
          }}
        />
      ) : null}
      <NewVersionModal app={app} toApp={uploads === 'app'} spaceId={space.id} canKeep={kept !== null} canHaveDatabase={databases !== null} steps={steps} onStepsStale={readSteps} open={publishing && Boolean(uploads)} onClose={() => setPublishing(false)} onPublished={(started) => { setPublishing(false); follow(started) }} />
    </PageContainer>
  )
}

export default AppPage
