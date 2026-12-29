import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { message, Modal } from 'antd'
import { AppstoreOutlined, WarningOutlined } from '@ant-design/icons'
import PageContainer from 'components/PageContainer'
import { DetailHeader, EmptyState, ListSkeleton } from 'components/listPage/ListPage'
import { usePermissions } from 'contexts/PermissionContext'
import { useSpace } from 'contexts/SpaceContext'
import { getApp, type AppDetail, type PublishAppCommand } from 'pages/apis/apps'
import { cancelAppSetup, type AppSetup, type AppSetupItem, type AppSetupItemState } from 'pages/apis/appSetups'
import { apiErrorMessage } from 'pages/packages/packageUi'
import { PUBLISH_PERMISSIONS, type PublishStep, type StepState } from './appsModel'
import { uploadsTo } from './access'
import { ChangeFields } from './ChangeFields'
import { fieldsToChange, helpsTo } from './help'
import { PublishProgress } from './PublishProgress'
import { copyNoteOf, endedForPublicNames, endOfSetup, isSetupOver, nameOfSetup, notesOfSource, pathOfStarted, portRepairOf, reachedTheServer, scriptsThatEnded, startPublish, stateOfStarted, stepsThatEnded } from './setups'
import { partsRefusedBy } from './parts'
import { PublicNamesQuestion } from './PublicNames'
import { ScriptsQuestion } from './ScriptsQuestion'
import { StepRow } from './StepRow'
import { StepsQuestion } from './StepsQuestion'
import { useAppSetup } from './useAppSetup'
import { useAppSteps } from './useAppSteps'
import { usePublicNames } from './usePublicNames'
import { forgetVariables, holdVariables, withValues } from './variables'
import './apps.css'

const STEP_STATE: Record<AppSetupItemState, StepState> = { Pending: 'wait', Active: 'now', NeedsPerson: 'now', Done: 'done', Failed: 'failed', Cancelled: 'failed' }

const ITEM_TEXT: Record<string, { title: string; detail: string }> = {
  fetch: { title: 'Getting your project from the repository', detail: 'Secret files are left out' },
  prepare: { title: 'Getting your app ready', detail: 'Squid checks the project and sets the app up' },
  deploy: { title: 'Putting it online', detail: 'Your server gets the project and starts it' },
}

/** What the server says is needed, as rows. An item this page does not know is left out. */
function stepsOf(items: AppSetupItem[]): PublishStep[] {
  return items.filter((item) => ITEM_TEXT[item.code]).map((item) => ({ ...ITEM_TEXT[item.code], state: STEP_STATE[item.state] ?? 'wait' }))
}

function Steps({ setup, onOver }: { setup: AppSetup; onOver: () => void }) {
  if (!setup.taskId) return <div className="sq-list-card mb-4 px-5 py-3" aria-live="polite">{stepsOf(setup.items).map((step) => <StepRow key={step.title} {...step} />)}</div>

  // The steps on the server say more than the one item they belong to.
  return <PublishProgress key={setup.taskId} taskId={setup.taskId} before={stepsOf(setup.items.filter((item) => item.code !== 'deploy'))} onOver={onOver} />
}

/** The app a publish belongs to, once it has one. Without it the page has the package's name and no link to the tasks. */
function useAppOf(projectId: number | null | undefined) {
  const [app, setApp] = useState<AppDetail | null>(null)

  useEffect(() => {
    if (!projectId) return
    let stopped = false
    getApp(projectId).then((found) => { if (!stopped) setApp(found) }, () => {})

    return () => { stopped = true }
  }, [projectId])

  return app
}

/** A deployment that waits for a person holds the app: nothing else of it can be published until then. */
function WaitingBanner({ slug, spaceSlug }: { slug?: string; spaceSlug: string }) {
  return (
    <div className="apps-banner" data-tone="warning" role="status">
      <WarningOutlined className="apps-banner-icon" aria-hidden />
      <div className="min-w-0 flex-1 basis-[280px]">
        <div className="apps-strong">Publishing is waiting for someone</div>
        <div className="text-[13px] leading-5 text-[var(--sq-text-secondary)]">Somebody has to let it continue, or stop it. Until then no other version of this app can be published.</div>
      </div>
      {slug ? <Link className="sq-btn sq-btn-neutral" to={`/${spaceSlug}/projects/${encodeURIComponent(slug)}/tasks`}>Open its tasks</Link> : null}
    </div>
  )
}

const PublishingPage = () => {
  const { space } = useSpace()
  const access = usePermissions()
  const { hasPermission } = access
  const navigate = useNavigate()
  const setupId = Number(useParams().setupId)
  const { setup, error, reload } = useAppSetup(setupId)
  const app = useAppOf(setup?.projectId)
  const changedSteps = setup ? stepsThatEnded(setup) : null
  const { steps, reload: readSteps } = useAppSteps(changedSteps ? setup?.projectId : null, setupId)
  const publicNames = usePublicNames(setup && endedForPublicNames(setup) ? setup : null)
  const [stopping, setStopping] = useState(false)
  const [starting, setStarting] = useState(false)
  // Only the page it was started from knows all that was asked for. Elsewhere, publishing again from the start asks the same question.
  const started = (useLocation().state as { command?: PublishAppCommand } | null)?.command
  // Its parts are not kept with the page, but the run has them.
  const kept = started && setup?.parts ? { ...started, parts: setup.parts } : started
  // The values of its variables are only in memory. Once they are gone it is asked for them again, and never sent without.
  const { command: asked, lost } = withValues(kept, setupId)
  const command = lost ? undefined : asked
  const appPath = setup?.projectId ? `/${space.slug}/apps/${setup.projectId}` : null
  const goesToApp = Boolean(setup && appPath && isSetupOver(setup) && setup.resultCode !== 'app_deleted' && reachedTheServer(setup))
  const worked = setup?.status === 'Succeeded'
  // The app's page can publish it once more, and what was asked for has not been done yet.
  const rebuilds = kept?.buildAgain && !worked ? setup?.taskId : null
  const portRepair = setup ? portRepairOf(setup) : null
  const [portFrom, portTo] = [portRepair?.from, portRepair?.to]
  const copyNote = setup ? copyNoteOf(setup) : null
  const notes = setup ? notesOfSource(setup).join('\n') : ''

  useEffect(() => holdVariables(setupId), [setupId])

  useEffect(() => {
    if (worked) forgetVariables(setupId)
  }, [worked, setupId])

  useEffect(() => {
    if (goesToApp && appPath) navigate(appPath, { replace: true, state: { published: worked, ...(portFrom && portTo ? { portRepair: { from: portFrom, to: portTo } } : {}), ...(rebuilds ? { rebuilds } : {}), ...(copyNote ? { copyNote } : {}), ...(notes ? { sourceNotes: notes.split('\n') } : {}) } })
  }, [goesToApp, appPath, worked, rebuilds, portFrom, portTo, copyNote, notes, navigate])

  if (error && !setup) return <PageContainer><div className="sq-list-card"><EmptyState icon={<AppstoreOutlined />} title="This publish could not be loaded" description={apiErrorMessage(error, 'Try again in a moment.')} action={<Link className="sq-btn sq-btn-neutral" to={`/${space.slug}/apps`}>All apps</Link>} /></div></PageContainer>
  if (!setup || goesToApp) return <PageContainer><div className="sq-list-card"><ListSkeleton /></div></PageContainer>

  const end = endOfSetup(setup)
  const scripts = scriptsThatEnded(setup)
  const asksNames = publicNames && command ? { ...publicNames, command } : null
  const name = app?.name ?? nameOfSetup(setup)
  const can = (action: string) => setup.items.some((item) => item.actions.includes(action))
  // Nothing can be done any more, so its deployment is over or being cancelled.
  const isEnding = Boolean(setup.taskId) && setup.items.every((item) => item.actions.length === 0)
  const canStop = can('cancel') && hasPermission('DeploymentCreate') && (!setup.taskId || hasPermission('TaskCancel'))

  // What helps, as far as the reader may do it. Only who started it here has all that was asked for, so only they can send it again.
  const fields = end ? fieldsToChange(setup.help, asked) : []
  const asksAgain = lost && Boolean(end) && (fields.length > 0 || helpsTo(setup.help, 'retry'))
  const changes = asksAgain && !fields.includes('variables') ? [...fields, 'variables' as const] : fields
  const mayMakeApps = PUBLISH_PERMISSIONS.every(hasPermission)
  const canRetry = Boolean(command) && changes.length === 0 && helpsTo(setup.help, 'retry')
  const fixesApp = helpsTo(setup.help, 'new_version') && Boolean(appPath && app?.canPublish && uploadsTo(app, access))
  // The app's page has the dialog, and the fields its answer can fill.
  const asksAi = helpsTo(setup.help, 'ask_ai') && Boolean(setup.taskId && appPath && app?.canPublish)
  const startsAnew = mayMakeApps && (helpsTo(setup.help, 'new_app') || (helpsTo(setup.help, 'new_version') && !setup.projectId))

  // A server that does not answer can keep this waiting, so the question does not stay open until then. Accepted, it stays "being stopped" until the publish is over.
  const stop = async () => {
    setStopping(true)
    try {
      await cancelAppSetup(setupId)
      reload()
    } catch (failure) {
      setStopping(false)
      message.error(apiErrorMessage(failure, 'It could not be stopped.'))
    }
  }

  const publishAgain = async (again: PublishAppCommand) => {
    setStarting(true)
    try {
      const started = await startPublish(again)
      navigate(pathOfStarted(space.slug, started), { replace: true, state: stateOfStarted(started) })
    } catch (failure) {
      message.error(partsRefusedBy(failure) ?? apiErrorMessage(failure, 'Publishing could not be started.'))
      // They may be others by now, and then the answer was about steps that are gone.
      if (again.steps) readSteps()
    } finally {
      setStarting(false)
    }
  }

  const askToStop = () => {
    Modal.confirm({
      title: `Stop publishing ${name}?`,
      content: 'What is online now stays online.',
      okText: 'Stop publishing',
      cancelText: 'Keep going',
      centered: true,
      onOk: () => { void stop() },
    })
  }

  return (
    <PageContainer>
      <DetailHeader
        backTo={appPath ?? `/${space.slug}/apps`}
        backLabel={appPath ? 'Back to the app' : 'Apps'}
        title={`${end ? 'Publish of' : 'Publishing'} ${name}`}
        extra={canStop || (stopping && !end) ? <button type="button" className="sq-btn sq-btn-neutral" disabled={stopping} onClick={askToStop}>{stopping ? 'Stopping…' : 'Stop publishing'}</button> : null}
      />
      {scripts ? <ScriptsQuestion files={scripts} busy={starting} onWithout={command ? () => void publishAgain({ ...command, withoutPackageScripts: true }) : undefined} /> : null}
      {changedSteps ? (
        <StepsQuestion
          names={changedSteps}
          steps={steps}
          cannotKeep={command?.steps === 'keep' || (command?.steps !== 'replace' && Boolean(steps?.kept))}
          slug={app?.slug}
          busy={starting}
          onKeep={command ? () => void publishAgain({ ...command, steps: 'keep', stepsSha256: undefined }) : undefined}
          onReplace={command ? (stepsSha256) => void publishAgain({ ...command, steps: 'replace', stepsSha256 }) : undefined}
        />
      ) : null}
      {asksNames ? <PublicNamesQuestion asked={asksNames.asked} busy={starting} onPublish={(confirmedPublicNames) => void publishAgain({ ...asksNames.command, ...asksNames.file, sourceAddress: undefined, confirmedPublicNames })} /> : null}
      {end && !scripts && !changedSteps && !asksNames ? (
        <div className="apps-banner" data-tone={setup.status === 'Failed' ? 'danger' : 'warning'} role="alert">
          <WarningOutlined className="apps-banner-icon" aria-hidden />
          <div className="min-w-0 flex-1 basis-[280px]">
            <div className="apps-strong">{end.title}</div>
            <div className="text-[13px] leading-5 text-[var(--sq-text-secondary)]">{end.help}</div>
          </div>
          <div className="flex flex-wrap gap-2">
            {canRetry && command ? <button type="button" className="sq-btn sq-btn-primary" disabled={starting} onClick={() => void publishAgain(command)}>Publish again</button> : null}
            {fixesApp && appPath ? <Link className="sq-btn sq-btn-primary" to={appPath} state={{ newVersion: true }}>Publish a fixed version</Link> : null}
            {asksAi && appPath ? <Link className="sq-btn sq-btn-neutral" to={appPath} state={{ askAbout: setup.taskId }}>Ask AI why</Link> : null}
            {startsAnew ? <Link className="sq-btn sq-btn-primary" to={`/${space.slug}/apps/new`}>{setup.projectId ? 'Publish it as a new app' : 'Choose the project again'}</Link> : null}
            <Link className="sq-btn sq-btn-neutral" to={appPath && setup.resultCode !== 'app_deleted' ? appPath : `/${space.slug}/apps`}>{appPath && setup.resultCode !== 'app_deleted' ? 'Open the app' : 'All apps'}</Link>
          </div>
        </div>
      ) : null}
      {end && !command && (asksAgain || setup.hadVariables) ? <p className="apps-muted mb-3 mt-0">Variables were given with this publish. Squid does not keep them after it ended, so they have to be given again with the next one.</p> : null}
      {asked && changes.length > 0 && !scripts && !changedSteps ? <ChangeFields key={setupId} fields={changes} command={asked} busy={starting} mayRepeat={helpsTo(setup.help, 'retry')} onPublish={(again) => void publishAgain(again)} /> : null}
      {portRepair && !end ? (
        <div className="apps-banner" data-tone="info" role="status">
          <div className="min-w-0 flex-1 basis-[280px]">
            <div className="apps-strong">Squid is publishing it again with another port</div>
            <div className="text-[13px] leading-5 text-[var(--sq-text-secondary)]">Your app listens on port {portRepair.to}, not on {portRepair.from}. Its web address does not change.</div>
          </div>
        </div>
      ) : null}
      {can('open_task') ? <WaitingBanner slug={app?.slug} spaceSlug={space.slug} /> : null}
      {end ? null : <p className="apps-muted mb-3 mt-0">{copyNote ? `${copyNote} ` : setup.version ? `Version ${setup.version}. ` : ''}{stopping ? 'It is being stopped.' : isEnding ? 'It is about to end.' : 'You can leave this page, publishing carries on.'}</p>}
      {notes ? <div className="apps-banner" data-tone="warning" role="status"><div className="min-w-0 flex-1 basis-[280px] break-words text-[13px] leading-5">{notes.split('\n').map((note) => <div key={note}>{note}</div>)}</div></div> : null}
      <Steps setup={setup} onOver={reload} />
    </PageContainer>
  )
}

export default PublishingPage
