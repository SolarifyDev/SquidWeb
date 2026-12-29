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
import { BuildShown } from './BuildShown'
import { DropZone } from './DropZone'
import { GitSource } from './GitSource'
import { PublicNames, unconfirmedOf } from './PublicNames'
import { hasVariableProblem, isAskedByPart, missingInParts, rowsOfFound, variablesOfParts } from './parts'
import { PartsField, PartVariables } from './PartsField'
import { ScriptsQuestion } from './ScriptsQuestion'
import { ServerChoice } from './ServerChoice'
import { pathOfStarted, publicNamesRefusedBy, scriptsRefusedBy, startPublish, stateOfStarted, type PublicName, type Started } from './setups'
import { StepRow } from './StepRow'
import { SuggestionsCard } from './SuggestionsCard'
import type { Suggestion } from './suggestions'
import { usePartsForm } from './usePartsForm'
import { hasProblem, inputsOf, listed, missingIn, rowsOf, withSuggested, type VariableRow } from './variables'
import { VariablesForm } from './VariablesForm'
import { discardProject, projectNameOf, uploadProject, type UploadedProject } from './uploadProject'
import './apps.css'

const BACK_CLASS = 'mb-3 inline-flex items-center gap-1 text-[12.5px] text-[var(--sq-text-tertiary)]'

function BackToApps({ slug }: { slug: string }) {
  return <Link to={`/${slug}/apps`} className={BACK_CLASS}><LeftOutlined style={{ fontSize: 10 }} />Apps</Link>
}

const WHAT_IS_SENT: Record<DroppedContent['kind'], string> = { folder: 'Secret files are left out.', archive: 'Your file is sent as it is, with everything in it.' }

function Scanning({ name, content, percent }: { name: string; content: DroppedContent['kind']; percent: number }) {
  const sent = percent >= 100

  return (
    <>
      <ListHeader title={`Looking at ${name}`} description="This usually takes a few seconds." />
      <div className="sq-list-card max-w-[620px] px-5 py-2" aria-live="polite">
        <StepRow title="Reading your files" detail={`${WHAT_IS_SENT[content]}${percent > 0 ? ` ${percent}% uploaded` : ''}`} state={sent ? 'done' : 'now'} />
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

const needsPerson = ({ known }: VariableRow) => known?.needsPerson || known?.kind === 'RandomSecret'

function Review({ initialName, finding: found, what, onPublished, onRestart }: ReviewProps) {
  const { space } = useSpace()
  const [name, setName] = useState(initialName)
  const [servers, setServers] = useState<AppServer[] | null>(null)
  const [machineId, setMachineId] = useState<number | null>(null)
  const parts = usePartsForm(() => rowsOfFound(found.parts ?? []), { canBeOne: Boolean(found.asOne) })
  const finding = (parts.asOne && found.asOne) || found
  // As one program. While there are parts, the port and the page are those of the public one.
  const one = found.asOne ?? found
  const [ownPort, setOwnPort] = useState(one.port ? String(one.port) : '')
  const [ownPath, setOwnPath] = useState(one.healthPath)
  const [port, setPort] = parts.settingOf('port', ownPort, setOwnPort)
  const [healthPath, setHealthPath] = parts.settingOf('healthPath', ownPath, setOwnPath)
  const needsPort = parts.isUsed ? Boolean(parts.open) : finding.needsPort
  const asksPort = needsPort && !port.trim()
  const [details, setDetails] = useState(asksPort)
  const [allRows, setAllRows] = useState(() => rowsOf(found.variables ?? []))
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

  // Another part, or one program, may have no port where the one before had.
  useEffect(() => {
    if (asksPort) setDetails(true)
  }, [asksPort])

  // What Squid builds is told its port.
  const hasPort = (finding.kind === 'dockerfile' || finding.kind === 'git') && (!parts.isUsed || Boolean(parts.open))
  // What a part asks for is not asked for the whole app as well.
  const isElsewhere = (row: VariableRow) => parts.isUsed && isAskedByPart(row, parts.rows)
  const rows = finding.variables ? allRows.filter((row) => !isElsewhere(row)) : []
  const setRows = (next: VariableRow[]) => setAllRows([...allRows.filter(isElsewhere), ...next])
  const nameProblem = name.trim() ? null : 'Give your app a name.'
  const portProblem = hasPort ? portError(port, needsPort) : null
  // Shown at once when the project asks for something; else they wait with the run details.
  const asksVariables = rowsOf(finding.variables ?? []).some((row) => needsPerson(row) && !isElsewhere(row)) || (parts.isUsed && parts.rows.some(({ variables }) => variables.some(needsPerson)))
  const variablesProblem = hasProblem(rows) || (parts.isUsed && hasVariableProblem(parts.rows))
  const missing = [...missingIn(rows), ...(parts.isUsed ? missingInParts(parts.rows) : [])]
  const serverName = servers?.find((server) => server.id === machineId)?.name

  const publish = async (withoutScripts = false) => {
    setTried(true)
    if (portProblem || (variablesProblem && !asksVariables)) setDetails(true)
    const canSendParts = parts.check()
    if (nameProblem || portProblem || variablesProblem || !canSendParts || unconfirmedOf(asked, confirmed).length > 0 || machineId === null) return

    setBusy(true)
    setFailure(null)

    try {
      const changedPort = !parts.isUsed && hasPort && port.trim() && Number(port) !== finding.port
      const variables = [...inputsOf(rows), ...(parts.isUsed ? variablesOfParts(parts.rows) : [])]
      const changedPath = !parts.isUsed && healthPath.trim() && healthPath.trim() !== finding.healthPath
      onPublished(await startPublish({
        spaceId: space.id,
        name: name.trim(),
        machineId,
        ...what,
        ...(changedPort ? { containerPort: Number(port) } : {}),
        ...(changedPath ? { healthPath: healthPath.trim() } : {}),
        ...(parts.isUsed ? { parts: parts.given } : {}),
        ...(variables.length > 0 ? { variables } : {}),
        ...(confirmed.length > 0 ? { confirmedPublicNames: confirmed } : {}),
        ...(withoutScripts ? { withoutPackageScripts: true } : {}),
      }))
    } catch (error) {
      const refusedFor = scriptsRefusedBy(error)
      const names = publicNamesRefusedBy(error, confirmed)
      setScripts(refusedFor)
      if (names.length > 0) setAsked((before) => [...before, ...names])
      else if (!refusedFor && !parts.refuse(error)) setFailure(fieldErrorFor(readFieldErrors(error), 'sourceAddress') ?? apiErrorMessage(error, 'Publishing could not be started.'))
      setBusy(false)
    }
  }

  // Only fills the form; the person can change it, and publishes it.
  const takeSuggestion = ({ kind, name, value, isSecret }: Suggestion) => {
    if (kind === 'port') setPort(value ?? '')
    if (kind === 'healthPath') setHealthPath(value ?? '')
    if (kind === 'variable') setRows(withSuggested(rows, name ?? '', value ?? null, Boolean(isSecret)))
    if (kind !== 'variable' || !asksVariables) setDetails(true)
  }

  const buildTime = (finding.variables ?? []).filter((variable) => variable.buildTime).map((variable) => variable.name)
  const variablesField = (
    <div className="apps-field">
      <span className="apps-field-label">Variables</span>
      <div className="min-w-0">
        <p className="apps-muted m-0 pt-1.5">Values your app reads when it starts, such as the address of its database.</p>
        <VariablesForm rows={rows} onChange={setRows} tried={tried} disabled={busy} buildTime={buildTime} />
        <PartVariables form={parts} tried={tried} disabled={busy} />
      </div>
    </div>
  )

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
              <div className="pt-1.5"><span className="apps-strong block">{finding.title}</span><span className="apps-muted block">{finding.detail}</span>{finding.ignoresIgnoreFile ? <p className="m-0 mt-1.5 text-[13.5px]">Squid does not use this project&apos;s .dockerignore, so take keys and other private files out of the project before you publish it.</p> : null}</div>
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
            <PartsField form={parts} tried={tried} disabled={busy} />
            {asked.length > 0 ? (
              <div className="apps-field">
                <span className="apps-field-label">Public values</span>
                <PublicNames asked={asked} confirmed={confirmed} onChange={setConfirmed} tried={tried} disabled={busy} />
              </div>
            ) : null}
            {asksVariables ? variablesField : null}
            <div className="border-t border-[var(--sq-border-hairline)] px-5 py-3">
              <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm -ml-2" aria-expanded={details} onClick={() => setDetails(!details)}>{details ? 'Hide' : 'Show'} run details</button>
            </div>
            {details ? (
              <>
                {finding.build ? (
                  <div className="apps-field">
                    <span className="apps-field-label">How it is built</span>
                    <BuildShown build={finding.build} />
                  </div>
                ) : null}
                {hasPort ? (
                  <div className="apps-field">
                    <label className="apps-field-label" htmlFor="app-port">Port</label>
                    <div>
                      <Input id="app-port" inputMode="numeric" className="max-w-[160px]" value={port} disabled={busy} status={tried && portProblem ? 'error' : undefined} onChange={(event) => setPort(event.target.value)} />
                      <p className="apps-muted m-0 mt-1">The port {parts.open?.name.trim() || 'your app'} listens on. {finding.kind === 'git' ? 'Leave it empty to use the one its Dockerfile names. ' : ''}Its web address gets a port of its own.</p>
                      {tried && portProblem ? <p className="apps-error" role="alert">{portProblem}</p> : null}
                    </div>
                  </div>
                ) : null}
                {!parts.isUsed || parts.open ? (
                  <div className="apps-field">
                    <label className="apps-field-label" htmlFor="app-health">Page to check</label>
                    <div>
                      <Input id="app-health" className="max-w-[320px]" value={healthPath} placeholder={parts.isUsed ? finding.healthPath : undefined} disabled={busy} onChange={(event) => setHealthPath(event.target.value)} />
                      <p className="apps-muted m-0 mt-1">Squid opens this page to see that a new version works before it replaces the old one.</p>
                    </div>
                  </div>
                ) : null}
                {finding.variables && !asksVariables ? variablesField : null}
              </>
            ) : null}
          </div>
          {what.packageId && what.version && what.packageSha256 ? <SuggestionsCard spaceId={space.id} packageId={what.packageId} version={what.version} packageSha256={what.packageSha256} form={{ port: hasPort ? port : null, healthPath: parts.isUsed ? (parts.open ? healthPath || finding.healthPath : null) : healthPath, rows: finding.variables ? rows : null, buildTime }} disabled={busy} onUse={takeSuggestion} /> : null}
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
  | { step: 'scan'; name: string; content: DroppedContent['kind'] }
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
    setStage({ step: 'scan', name, content: content.kind })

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
      {stage.step === 'scan' ? <Scanning name={stage.name} content={stage.content} percent={percent} /> : null}
      {stage.step === 'review' ? <Review initialName={stage.name} finding={stage.finding} what={stage.what} onPublished={published} onRestart={() => { discard(); setStage({ step: 'choose' }) }} /> : null}
    </PageContainer>
  )
}

export default NewApp
