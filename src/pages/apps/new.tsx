import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Input } from 'antd'
import { CheckOutlined, LeftOutlined } from '@ant-design/icons'
import PageContainer from 'components/PageContainer'
import { ListHeader } from 'components/listPage/ListPage'
import { useSpace } from 'contexts/SpaceContext'
import { listAppServers, type AppServer, type PublishAppCommand } from 'pages/apis/apps'
import { fieldErrorFor, readFieldErrors } from 'utils/apiErrors'
import type { DroppedContent } from 'pages/packages/dropEntries'
import { apiErrorMessage } from 'pages/packages/packageUi'
import { findingOf, findingOfRepository, nameOfRepository, packageProblemOf, portError, type Finding } from './appsModel'
import { DropZone } from './DropZone'
import { GitSource } from './GitSource'
import { ScriptsQuestion } from './ScriptsQuestion'
import { pathOfStarted, scriptsRefusedBy, startPublish, stateOfStarted, type Started } from './setups'
import { StepRow } from './StepRow'
import { discardProject, projectNameOf, uploadProject, type UploadedProject } from './uploadProject'
import './apps.css'

const BACK_CLASS = 'mb-3 inline-flex items-center gap-1 text-[12.5px] text-[var(--sq-text-tertiary)]'

function BackToApps({ slug }: { slug: string }) {
  return <Link to={`/${slug}/apps`} className={BACK_CLASS}><LeftOutlined style={{ fontSize: 10 }} />Apps</Link>
}

function Scanning({ name, percent }: { name: string; percent: number }) {
  const sent = percent >= 100

  return (
    <>
      <ListHeader title={`Looking at ${name}`} description="This usually takes a few seconds." />
      <div className="sq-list-card max-w-[620px] px-5 py-2" aria-live="polite">
        <StepRow title="Reading your files" detail={percent > 0 ? `${percent}% uploaded` : 'Secret files are left out'} state={sent ? 'done' : 'now'} />
        <StepRow title="Working out what kind of app it is" detail="" state={sent ? 'now' : 'wait'} />
      </div>
    </>
  )
}

function ServerChoice({ servers, chosen, slug, onChoose }: { servers: AppServer[] | null; chosen: number | null; slug: string; onChoose: (id: number) => void }) {
  if (!servers) return <p className="apps-muted m-0 pt-2">Looking for your servers…</p>
  if (servers.length === 0) return <p className="apps-muted m-0 pt-2">Squid has no server to run apps on yet. <Link to={`/${slug}/deployment/targets/add`}>Add a Linux server with Docker</Link>, then come back.</p>

  return (
    <div className="grid gap-2" role="radiogroup" aria-label="Where it runs">
      {servers.map((server) => (
        <label key={server.id} className="apps-option">
          <input type="radio" name="server" checked={chosen === server.id} disabled={!server.available} onChange={() => onChoose(server.id)} />
          <span className="min-w-0">
            <span className="apps-strong block">{server.name}</span>
            <span className="apps-muted block">{server.reason ?? 'Your own Linux server'}</span>
          </span>
        </label>
      ))}
    </div>
  )
}

/** What a publish is of: an uploaded version, or a repository. */
type Published = Pick<PublishAppCommand, 'packageId' | 'version' | 'packageSha256' | 'sourceAddress'>

interface ReviewProps {
  initialName: string
  finding: Finding
  what: Published
  onPublished: (started: Started) => void
  onRestart: () => void
}

function Review({ initialName, finding, what, onPublished, onRestart }: ReviewProps) {
  const { space } = useSpace()
  const [name, setName] = useState(initialName)
  const [servers, setServers] = useState<AppServer[] | null>(null)
  const [machineId, setMachineId] = useState<number | null>(null)
  const [port, setPort] = useState(finding.port ? String(finding.port) : '')
  const [healthPath, setHealthPath] = useState(finding.healthPath)
  const [details, setDetails] = useState(finding.needsPort)
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [scripts, setScripts] = useState<string | null>(null)

  useEffect(() => {
    let stopped = false

    listAppServers()
      .then((found) => {
        if (stopped) return
        setServers(found)
        setMachineId(found.find((server) => server.available)?.id ?? null)
      })
      .catch((error) => !stopped && setFailure(apiErrorMessage(error, 'Your servers could not be loaded.')))

    return () => { stopped = true }
  }, [space.id])

  const hasPort = finding.kind !== 'static-site'
  const nameProblem = name.trim() ? null : 'Give your app a name.'
  const portProblem = hasPort ? portError(port, finding.needsPort) : null
  const serverName = servers?.find((server) => server.id === machineId)?.name

  const publish = async (withoutScripts = false) => {
    setTried(true)
    if (portProblem) setDetails(true)
    if (nameProblem || portProblem || machineId === null) return

    setBusy(true)
    setFailure(null)

    try {
      const changedPort = hasPort && port.trim() && Number(port) !== finding.port
      const changedPath = healthPath.trim() && healthPath.trim() !== finding.healthPath
      onPublished(await startPublish({
        spaceId: space.id,
        name: name.trim(),
        machineId,
        ...what,
        ...(changedPort ? { containerPort: Number(port) } : {}),
        ...(changedPath ? { healthPath: healthPath.trim() } : {}),
        ...(withoutScripts ? { withoutPackageScripts: true } : {}),
      }))
    } catch (error) {
      const refusedFor = scriptsRefusedBy(error)
      setScripts(refusedFor)
      if (!refusedFor) setFailure(fieldErrorFor(readFieldErrors(error), 'sourceAddress') ?? apiErrorMessage(error, 'Publishing could not be started.'))
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" className={`${BACK_CLASS} cursor-pointer border-0 bg-transparent p-0`} disabled={busy} onClick={onRestart}><LeftOutlined style={{ fontSize: 10 }} />Choose another project</button>
      <ListHeader title="Check and publish" description={finding.kind === 'git' ? 'Squid gets the project from the repository when you publish, and works out how to run it.' : 'Squid filled this in from your project. Nothing goes online until you publish.'} />
      {scripts ? <ScriptsQuestion files={scripts} busy={busy} onWithout={() => void publish(true)} /> : null}
      <div className="apps-review">
        <div className="sq-list-card">
          <div className="apps-field">
            <span className="apps-field-label">What we found</span>
            <div className="pt-1.5"><span className="apps-strong block">{finding.title}</span><span className="apps-muted block">{finding.detail}</span></div>
          </div>
          <div className="apps-field">
            <label className="apps-field-label" htmlFor="app-name">Name</label>
            <div>
              <Input id="app-name" value={name} maxLength={200} disabled={busy} status={tried && nameProblem ? 'error' : undefined} onChange={(event) => setName(event.target.value)} />
              {tried && nameProblem ? <p className="apps-error" role="alert">{nameProblem}</p> : null}
            </div>
          </div>
          <div className="apps-field">
            <span className="apps-field-label">Where it runs</span>
            <div>
              <ServerChoice servers={servers} chosen={machineId} slug={space.slug} onChoose={setMachineId} />
              {tried && servers && servers.length > 0 && machineId === null ? <p className="apps-error" role="alert">None of your servers can run it now.</p> : null}
            </div>
          </div>
          <div className="border-t border-[var(--sq-border-hairline)] px-5 py-3">
            <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm -ml-2" aria-expanded={details} onClick={() => setDetails(!details)}>{details ? 'Hide' : 'Show'} run details</button>
          </div>
          {details ? (
            <>
              {hasPort ? (
                <div className="apps-field">
                  <label className="apps-field-label" htmlFor="app-port">Port</label>
                  <div>
                    <Input id="app-port" inputMode="numeric" className="max-w-[160px]" value={port} disabled={busy} status={tried && portProblem ? 'error' : undefined} onChange={(event) => setPort(event.target.value)} />
                    <p className="apps-muted m-0 mt-1">The port your app listens on. {finding.kind === 'git' ? 'Leave it empty to use the one its Dockerfile names. ' : ''}Its web address gets a port of its own.</p>
                    {tried && portProblem ? <p className="apps-error" role="alert">{portProblem}</p> : null}
                  </div>
                </div>
              ) : null}
              <div className="apps-field">
                <label className="apps-field-label" htmlFor="app-health">Page to check</label>
                <div>
                  <Input id="app-health" className="max-w-[320px]" value={healthPath} disabled={busy} onChange={(event) => setHealthPath(event.target.value)} />
                  <p className="apps-muted m-0 mt-1">Squid opens this page to see that a new version works before it replaces the old one.</p>
                </div>
              </div>
            </>
          ) : null}
        </div>
        <aside className="sq-list-card apps-summary">
          <h2 className="apps-heading">When you publish</h2>
          <ul>
            {finding.kind === 'git' ? <li><CheckOutlined /><span>Squid gets what the repository holds now</span></li> : null}
            {finding.kind === 'dockerfile' ? <li><CheckOutlined /><span>Your server builds the app</span></li> : null}
            <li><CheckOutlined /><span>It is checked before anyone sees it</span></li>
            <li><CheckOutlined /><span>It goes online on {serverName ?? 'your server'}</span></li>
            <li><CheckOutlined /><span>You can go back to an older version at any time</span></li>
          </ul>
          <button type="button" className={`sq-btn sq-btn-primary mt-4 w-full ${busy ? 'is-loading' : ''}`} aria-busy={busy} disabled={busy || !servers || servers.length === 0} onClick={() => void publish()}>
            {busy ? <span className="sq-btn-spinner" aria-hidden /> : null}{busy ? 'Starting…' : 'Publish'}
          </button>
          {failure ? <p className="apps-error" role="alert">{failure}</p> : null}
        </aside>
      </div>
    </>
  )
}

type Stage =
  | { step: 'choose'; error?: string }
  | { step: 'scan'; name: string }
  | { step: 'review'; name: string; what: Published; finding: Finding }

const NOT_AN_APP = 'Squid found neither a Dockerfile nor an index.html in it, so it does not know how to run it. Add a Dockerfile, or drop the folder your website is built into (often called dist, build or public).'

const reviewOf = (address: string): Stage => ({ step: 'review', name: nameOfRepository(address), what: { sourceAddress: address }, finding: findingOfRepository(address) })

const NewApp = () => {
  const { space } = useSpace()
  const navigate = useNavigate()
  const given = useLocation().state as { content?: DroppedContent; sourceAddress?: string } | null
  const dropped = given?.content
  const [stage, setStage] = useState<Stage>(() => (given?.sourceAddress ? reviewOf(given.sourceAddress) : { step: 'choose' }))
  const [percent, setPercent] = useState(0)
  const abort = useRef<AbortController | null>(null)
  // A version uploaded to be looked at; it is removed again unless it gets published.
  const unpublished = useRef<UploadedProject | null>(null)

  const discard = useCallback(() => {
    abort.current?.abort()
    if (unpublished.current) void discardProject(space.id, unpublished.current)
    unpublished.current = null
  }, [space.id])

  const look = useCallback(async (content: DroppedContent) => {
    const controller = new AbortController()
    const name = projectNameOf(content)

    abort.current = controller
    setPercent(0)
    setStage({ step: 'scan', name })

    try {
      const project = await uploadProject(content, space.id, { onProgress: setPercent, signal: controller.signal })

      if (controller.signal.aborted) return void discardProject(space.id, project)

      const finding = findingOf(project.recommendations)

      if (finding) {
        unpublished.current = project
        setStage({ step: 'review', name, what: { packageId: project.packageId, version: project.version, packageSha256: project.sha256 }, finding })
      } else {
        void discardProject(space.id, project)
        setStage({ step: 'choose', error: packageProblemOf(project.recommendations) ?? NOT_AN_APP })
      }
    } catch (error) {
      if (!controller.signal.aborted) setStage({ step: 'choose', error: apiErrorMessage(error, 'Your project could not be uploaded.') })
    }
  }, [space.id])

  // The drop on the empty Apps page lands here. The file handles do not survive a reload, so a restored page simply asks again.
  const started = useRef(false)
  useEffect(() => {
    if (started.current || !dropped || (dropped.kind === 'archive' ? !(dropped.file instanceof File) : !(dropped.files[0]?.file instanceof File))) return
    started.current = true
    void look(dropped)
  }, [dropped, look])

  useEffect(() => () => {
    started.current = false
    discard()
  }, [discard])

  const published = (started: Started) => {
    unpublished.current = null
    navigate(pathOfStarted(space.slug, started), { replace: true, state: stateOfStarted(started) })
  }

  return (
    <PageContainer>
      {stage.step === 'review' ? null : <BackToApps slug={space.slug} />}
      {stage.step === 'choose' ? (
        <>
          <ListHeader title="New app" description="Give Squid your project. It works out the rest and shows you before anything goes online." />
          {stage.error ? <div className="apps-banner" data-tone="danger" role="alert">{stage.error}</div> : null}
          <DropZone onChosen={(content) => void look(content)} />
          <GitSource action="Continue" onChosen={(address) => setStage(reviewOf(address))} />
        </>
      ) : null}
      {stage.step === 'scan' ? <Scanning name={stage.name} percent={percent} /> : null}
      {stage.step === 'review' ? <Review initialName={stage.name} finding={stage.finding} what={stage.what} onPublished={published} onRestart={() => { discard(); setStage({ step: 'choose' }) }} /> : null}
    </PageContainer>
  )
}

export default NewApp
