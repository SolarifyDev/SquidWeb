import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { message, Modal } from 'antd'
import { AppstoreOutlined, WarningOutlined } from '@ant-design/icons'
import PageContainer from 'components/PageContainer'
import { DetailHeader, EmptyState, ListSkeleton } from 'components/listPage/ListPage'
import { usePermissions } from 'contexts/PermissionContext'
import { useSpace } from 'contexts/SpaceContext'
import { getApp } from 'pages/apis/apps'
import { cancelAppSetup, type AppSetup, type AppSetupItem, type AppSetupItemState } from 'pages/apis/appSetups'
import { apiErrorMessage } from 'pages/packages/packageUi'
import type { PublishStep, StepState } from './appsModel'
import { PublishProgress } from './PublishProgress'
import { endOfSetup, isSetupOver, nameOfSetup, reachedTheServer } from './setups'
import { StepRow } from './StepRow'
import { useAppSetup } from './useAppSetup'
import './apps.css'

const STEP_STATE: Record<AppSetupItemState, StepState> = { Pending: 'wait', Active: 'now', NeedsPerson: 'now', Done: 'done', Failed: 'failed', Cancelled: 'failed' }

const ITEM_TEXT: Record<string, { title: string; detail: string }> = {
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

/** A deployment that waits for a person holds the app: nothing else of it can be published until then. */
function WaitingBanner({ projectId, spaceSlug }: { projectId: number; spaceSlug: string }) {
  const [slug, setSlug] = useState<string | null>(null)

  useEffect(() => {
    let stopped = false
    getApp(projectId).then((app) => { if (!stopped) setSlug(app.slug) }, () => {})

    return () => { stopped = true }
  }, [projectId])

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
  const { hasPermission } = usePermissions()
  const navigate = useNavigate()
  const setupId = Number(useParams().setupId)
  const { setup, error, reload } = useAppSetup(setupId)
  const [stopping, setStopping] = useState(false)
  const appPath = setup?.projectId ? `/${space.slug}/apps/${setup.projectId}` : null
  const goesToApp = Boolean(setup && appPath && isSetupOver(setup) && setup.resultCode !== 'app_deleted' && reachedTheServer(setup))
  const worked = setup?.status === 'Succeeded'

  useEffect(() => {
    if (goesToApp && appPath) navigate(appPath, { replace: true, state: worked ? { published: true } : undefined })
  }, [goesToApp, appPath, worked, navigate])

  if (error && !setup) return <PageContainer><div className="sq-list-card"><EmptyState icon={<AppstoreOutlined />} title="This publish could not be loaded" description={apiErrorMessage(error, 'Try again in a moment.')} action={<Link className="sq-btn sq-btn-neutral" to={`/${space.slug}/apps`}>All apps</Link>} /></div></PageContainer>
  if (!setup || goesToApp) return <PageContainer><div className="sq-list-card"><ListSkeleton /></div></PageContainer>

  const end = endOfSetup(setup)
  const can = (action: string) => setup.items.some((item) => item.actions.includes(action))
  const canStop = can('cancel') && hasPermission('DeploymentCreate') && (!setup.taskId || hasPermission('TaskCancel'))

  // A server that does not answer can keep this waiting, so the question does not stay open until then.
  const stop = async () => {
    setStopping(true)
    try {
      await cancelAppSetup(setupId)
      // The app's own page shows how a deployment ends; the run itself can take a minute to say so.
      if (appPath && setup.taskId) navigate(appPath, { replace: true })
      else reload()
    } catch (failure) {
      message.error(apiErrorMessage(failure, 'It could not be stopped.'))
    } finally {
      setStopping(false)
    }
  }

  const askToStop = () => {
    Modal.confirm({
      title: `Stop publishing ${nameOfSetup(setup)}?`,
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
        title={`${end ? 'Publish of' : 'Publishing'} ${nameOfSetup(setup)}`}
        extra={canStop || (stopping && !end) ? <button type="button" className="sq-btn sq-btn-neutral" disabled={stopping} onClick={askToStop}>{stopping ? 'Stopping…' : 'Stop publishing'}</button> : null}
      />
      {end ? (
        <div className="apps-banner" data-tone={setup.status === 'Failed' ? 'danger' : 'warning'} role="alert">
          <WarningOutlined className="apps-banner-icon" aria-hidden />
          <div className="min-w-0 flex-1 basis-[280px]">
            <div className="apps-strong">{end.title}</div>
            <div className="text-[13px] leading-5 text-[var(--sq-text-secondary)]">{end.help}</div>
          </div>
          <Link className="sq-btn sq-btn-neutral" to={appPath && setup.resultCode !== 'app_deleted' ? appPath : `/${space.slug}/apps`}>{appPath && setup.resultCode !== 'app_deleted' ? 'Open the app' : 'All apps'}</Link>
        </div>
      ) : null}
      {can('open_task') && setup.projectId ? <WaitingBanner projectId={setup.projectId} spaceSlug={space.slug} /> : null}
      {end ? null : <p className="apps-muted mb-3 mt-0">Version {setup.version}. You can leave this page, {stopping ? 'it is being stopped' : 'publishing carries on'}.</p>}
      <Steps setup={setup} onOver={reload} />
    </PageContainer>
  )
}

export default PublishingPage
