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
import { findingOf, findingOfRepository, folderError, isAboutDatabase, nameOfRepository, packageProblemOf, portError, POSTGRESQL, variableNameError, type Finding } from './appsModel'
import { BuildShown } from './BuildShown'
import { DatabaseField } from './DatabaseField'
import { DropZone } from './DropZone'
import { GitSource } from './GitSource'
import { KeepFolderField } from './KeepFolderField'
import { PublicNames, unconfirmedOf } from './PublicNames'
import { ScriptsQuestion } from './ScriptsQuestion'
import { ServerChoice } from './ServerChoice'
import { pathOfStarted, publicNamesRefusedBy, scriptsRefusedBy, startPublish, stateOfStarted, type PublicName, type Started } from './setups'
import { StepRow } from './StepRow'
import { SuggestionsCard } from './SuggestionsCard'
import type { Suggestion } from './suggestions'
import { hasProblem, inputsOf, listed, missingIn, rowsOf, withSuggested } from './variables'
import { useCanMakeDatabases } from './useDatabases'
import { useCanKeepFiles } from './useKeptFiles'
import { VariablesForm } from './VariablesForm'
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
  const [keepFolder, setKeepFolder] = useState('')
  const canKeep = useCanKeepFiles() && !finding.severalParts && finding.kind !== 'static-site' && finding.build?.kind !== 'static'
  const [wantsDatabase, setWantsDatabase] = useState(false)
  const [databaseVariable, setDatabaseVariable] = useState('')
  const canHaveDatabase = useCanMakeDatabases() && finding.kind !== 'static-site' && finding.build?.kind !== 'static'
  const [rows, setRows] = useState(() => rowsOf(finding.variables ?? []))
  const [asked, setAsked] = useState<PublicName[]>(() => (finding.build?.publicValues ?? []).filter((value) => value.looksPrivate && !value.confirmed))
  const [confirmed, setConfirmed] = useState<string[]>([])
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

  // What Squid builds is told its port.
  const hasPort = finding.kind === 'dockerfile' || finding.kind === 'git'
  const nameProblem = name.trim() ? null : 'Give your app a name.'
  const portProblem = hasPort ? portError(port, finding.needsPort) : null
  const folderProblem = canKeep ? folderError(keepFolder) : null
  const databaseProblem = canHaveDatabase && wantsDatabase ? variableNameError(databaseVariable) : null
  // Shown at once when the project asks for something; else they wait with the run details.
  const asksVariables = rowsOf(finding.variables ?? []).some(({ known }) => known?.needsPerson || known?.kind === 'RandomSecret')
  const variablesProblem = hasProblem(rows)
  // Squid says itself where the database is.
  const missing = missingIn(rows).filter((name) => !(canHaveDatabase && wantsDatabase && isAboutDatabase(name)))
  const serverName = servers?.find((server) => server.id === machineId)?.name

  const publish = async (withoutScripts = false) => {
    setTried(true)
    if (portProblem || (folderProblem && !finding.writesFiles) || (databaseProblem && !finding.needsDatabase) || (variablesProblem && !asksVariables)) setDetails(true)
    if (nameProblem || portProblem || folderProblem || databaseProblem || variablesProblem || unconfirmedOf(asked, confirmed).length > 0 || machineId === null) return

    setBusy(true)
    setFailure(null)

    try {
      const changedPort = hasPort && port.trim() && Number(port) !== finding.port
      const variables = inputsOf(rows)
      const changedPath = healthPath.trim() && healthPath.trim() !== finding.healthPath
      onPublished(await startPublish({
        spaceId: space.id,
        name: name.trim(),
        machineId,
        ...what,
        ...(changedPort ? { containerPort: Number(port) } : {}),
        ...(changedPath ? { healthPath: healthPath.trim() } : {}),
        // Left empty where Squid asked, it is an answer, and is not asked with the next version.
        ...(canKeep && (keepFolder.trim() || finding.writesFiles) ? { keepFolder: keepFolder.trim() } : {}),
        ...(canHaveDatabase && (wantsDatabase || finding.needsDatabase) ? { database: wantsDatabase ? POSTGRESQL : '' } : {}),
        ...(canHaveDatabase && wantsDatabase && databaseVariable.trim() ? { databaseVariable: databaseVariable.trim() } : {}),
        ...(variables.length > 0 ? { variables } : {}),
        ...(confirmed.length > 0 ? { confirmedPublicNames: confirmed } : {}),
        ...(withoutScripts ? { withoutPackageScripts: true } : {}),
      }))
    } catch (error) {
      const refusedFor = scriptsRefusedBy(error)
      const names = publicNamesRefusedBy(error, confirmed)
      setScripts(refusedFor)
      if (names.length > 0) setAsked((before) => [...before, ...names])
      else if (!refusedFor) setFailure(fieldErrorFor(readFieldErrors(error), 'sourceAddress') ?? apiErrorMessage(error, 'Publishing could not be started.'))
      setBusy(false)
    }
  }

  // Only fills the form; the person can change it, and publishes it.
  const takeSuggestion = ({ kind, name, value, isSecret }: Suggestion) => {
    if (kind === 'port') setPort(value ?? '')
    if (kind === 'healthPath') setHealthPath(value ?? '')
    if (kind === 'variable') setRows((now) => withSuggested(now, name ?? '', value ?? null, Boolean(isSecret)))
    if (kind !== 'variable' || !asksVariables) setDetails(true)
  }

  const buildTime = (finding.variables ?? []).filter((variable) => variable.buildTime).map((variable) => variable.name)
  const variablesField = (
    <div className="apps-field">
      <span className="apps-field-label">Variables</span>
      <div className="min-w-0">
        <p className="apps-muted m-0 pt-1.5">Values your app reads when it starts, such as the address of its database.</p>
        <VariablesForm rows={rows} onChange={setRows} tried={tried} disabled={busy} buildTime={buildTime} />
      </div>
    </div>
  )

  const keepField = canKeep ? <KeepFolderField id="app-keep" value={keepFolder} writes={finding.writesFiles} tried={tried} disabled={busy} onChange={setKeepFolder} /> : null
  const databaseField = canHaveDatabase ? <DatabaseField id="app-database" wanted={wantsDatabase} variable={databaseVariable} neededBy={finding.needsDatabase} tried={tried} disabled={busy} onChange={setWantsDatabase} onVariable={setDatabaseVariable} /> : null

  return (
    <>
      <button type="button" className={`${BACK_CLASS} cursor-pointer border-0 bg-transparent p-0`} disabled={busy} onClick={onRestart}><LeftOutlined style={{ fontSize: 10 }} />Choose another project</button>
      <ListHeader title="Check and publish" description={finding.kind === 'git' ? 'Squid gets the project from the repository when you publish, and works out how to run it.' : 'Squid filled this in from your project. Nothing goes online until you publish.'} />
      {scripts ? <ScriptsQuestion files={scripts} busy={busy} onWithout={() => void publish(true)} /> : null}
      <div className="apps-review">
        <div className="min-w-0">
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
            {asked.length > 0 ? (
              <div className="apps-field">
                <span className="apps-field-label">Public values</span>
                <PublicNames asked={asked} confirmed={confirmed} onChange={setConfirmed} tried={tried} disabled={busy} />
              </div>
            ) : null}
            {asksVariables ? variablesField : null}
            {finding.writesFiles ? keepField : null}
            {finding.needsDatabase ? databaseField : null}
            <div className="border-t border-[var(--sq-border-hairline)] px-5 py-3">
              <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm -ml-2" aria-expanded={details} onClick={() => setDetails(!details)}>{details ? 'Hide' : 'Show'} run details</button>
            </div>
            {details ? (
              <>
                {finding.build ? (
                  <div className="apps-field">
                    <span className="apps-field-label">How it is built</span>
                    <BuildShown build={finding.build} ignoresIgnoreFile={finding.ignoresIgnoreFile} />
                  </div>
                ) : null}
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
                {finding.writesFiles ? null : keepField}
                {finding.needsDatabase ? null : databaseField}
                {finding.variables && !asksVariables ? variablesField : null}
              </>
            ) : null}
          </div>
          {what.packageId && what.version && what.packageSha256 ? <SuggestionsCard spaceId={space.id} packageId={what.packageId} version={what.version} packageSha256={what.packageSha256} form={{ port: hasPort ? port : null, healthPath, rows: finding.variables ? rows : null, buildTime }} disabled={busy} onUse={takeSuggestion} /> : null}
        </div>
        <aside className="sq-list-card apps-summary">
          <h2 className="apps-heading">When you publish</h2>
          <ul>
            {finding.kind === 'git' ? <li><CheckOutlined /><span>Squid gets what the repository holds now</span></li> : null}
            {finding.kind === 'dockerfile' || finding.kind === 'build' ? <li><CheckOutlined /><span>Your server builds the app</span></li> : null}
            <li><CheckOutlined /><span>It is checked before anyone sees it</span></li>
            <li><CheckOutlined /><span>It goes online on {serverName ?? 'your server'}</span></li>
            <li><CheckOutlined /><span>You can go back to an older version at any time</span></li>
          </ul>
          {missing.length > 0 ? <p className="apps-muted mb-0 mt-3">{listed(missing)} {missing.length === 1 ? 'has' : 'have'} no value. The app may not start without {missing.length === 1 ? 'it' : 'them'}.</p> : null}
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

const NOT_AN_APP = 'Squid found nothing in it that it knows how to run. Add a Dockerfile, or drop the folder your website is built into (often called dist, build or public).'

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
