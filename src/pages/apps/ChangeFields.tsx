import { useEffect, useState } from 'react'
import { Input } from 'antd'
import { listAppServers, type AppServer, type PublishAppCommand } from 'pages/apis/apps'
import { useSpace } from 'contexts/SpaceContext'
import { AccessTokenField, accessTokenOf, accessTokenProblem } from './AccessTokenField'
import { portError, readGitAddress } from './appsModel'
import type { ChangeableField } from './help'
import { publicPartOf, rowsOfParts, variablesFor, withPublicSettings } from './parts'
import { PartsField } from './PartsField'
import { ServerChoice } from './ServerChoice'
import { usePartsForm } from './usePartsForm'
import { hasProblem, inputsOf, rowsAgain } from './variables'
import { VariablesForm } from './VariablesForm'

interface ChangeFieldsProps {
  fields: ChangeableField[]
  /** What was published, so everything else stays as it was. */
  command: PublishAppCommand
  busy: boolean
  /** Whether sending the very same again can help. */
  mayRepeat: boolean
  onPublish: (command: PublishAppCommand) => void
}

type TextField = Exclude<ChangeableField, 'machineId' | 'variables' | 'accessToken' | 'parts'>

const TEXTS: Record<TextField, { label: string; help: string; numeric?: boolean; problem: (value: string) => string | null }> = {
  name: { label: 'Name', help: 'Every app in a space has a name of its own.', problem: (value) => (value ? null : 'Give your app a name.') },
  sourceAddress: { label: 'Repository', help: 'The https address of the repository, or of a folder in it.', problem: (value) => (readGitAddress(value) ? null : 'Use the https address of a repository.') },
  containerPort: { label: 'Port', help: 'The port your app listens on. Leave it empty to use the one its project names.', numeric: true, problem: (value) => portError(value, false) },
  healthPath: { label: 'Page to check', help: 'Squid opens this page to see that a new version works.', problem: () => null },
}

const valueOf = (field: TextField, text: string) => (text === '' ? undefined : field === 'containerPort' ? Number(text) : field === 'sourceAddress' ? readGitAddress(text) ?? text : text)

/** Asks again for what was refused, and publishes the same with it. */
export function ChangeFields({ fields, command, busy, mayRepeat, onPublish }: ChangeFieldsProps) {
  const { space } = useSpace()
  const publicPart = publicPartOf(command.parts)
  const [texts, setTexts] = useState(() => ({ name: command.name ?? '', sourceAddress: command.sourceAddress ?? '', containerPort: String(command.containerPort ?? publicPart?.port ?? ''), healthPath: command.healthPath ?? publicPart?.healthPath ?? '' }))
  const [servers, setServers] = useState<AppServer[] | null>(null)
  const [machineId, setMachineId] = useState(command.machineId ?? null)
  const [rows, setRows] = useState(() => rowsAgain(command.variables ?? []))
  const [access, setAccess] = useState({ token: '', user: '' })
  const [tried, setTried] = useState(false)
  const asksParts = fields.includes('parts')
  const parts = usePartsForm(() => rowsOfParts(command.parts ?? []), { alwaysOpen: true })
  // The port of the public part is among the settings of the parts.
  const textFields = fields.filter((field): field is TextField => field !== 'machineId' && field !== 'variables' && field !== 'accessToken' && field !== 'parts' && !(asksParts && field === 'containerPort'))
  const asksServer = fields.includes('machineId')
  const asksVariables = fields.includes('variables')
  const asksToken = fields.includes('accessToken')
  const isSameAddress = readGitAddress(texts.sourceAddress) === command.sourceAddress
  const tokenProblem = asksToken ? accessTokenProblem(access) ?? (!mayRepeat && isSameAddress && !access.token.trim() ? 'Give an access token, or correct the address.' : null) : null
  const problemOf = (field: TextField) => (field === 'containerPort' && publicPart ? portError(texts[field], true) : TEXTS[field].problem(texts[field].trim()))

  useEffect(() => {
    if (!asksServer) return
    let stopped = false

    listAppServers().then((found) => {
      if (stopped) return
      setServers(found)
      // The one that was refused stays chosen when there is no other: it may work by the time they publish.
      setMachineId((chosen) => (found.some((server) => server.id === chosen && server.available) ? chosen : found.find((server) => server.available)?.id ?? chosen))
    }, () => { if (!stopped) setServers([]) })

    return () => { stopped = true }
  }, [asksServer])

  const publish = () => {
    setTried(true)
    if ((asksParts && !parts.check()) || textFields.some(problemOf) || tokenProblem || (asksVariables && hasProblem(rows))) return

    const variables = inputsOf(rows)

    const changed: PublishAppCommand = { ...command, ...Object.fromEntries(textFields.map((field) => [field, valueOf(field, texts[field].trim())])), ...(asksToken ? accessTokenOf(access) : {}), ...(asksServer && machineId ? { machineId } : {}), ...(asksVariables ? { variables: variables.length > 0 ? variables : undefined } : {}) }

    onPublish(withPublicSettings(asksParts ? { ...changed, parts: parts.given, ...(changed.variables ? { variables: variablesFor(parts.rows, changed.variables) } : {}) } : changed))
  }

  return (
    <div className="sq-list-card mb-4">
      {asksParts ? <PartsField form={parts} tried={tried} disabled={busy} /> : null}
      {textFields.map((field) => {
        const problem = tried ? problemOf(field) : null

        return (
          <div key={field} className="apps-field">
            <label className="apps-field-label" htmlFor={`change-${field}`}>{TEXTS[field].label}</label>
            <div>
              <Input id={`change-${field}`} inputMode={TEXTS[field].numeric ? 'numeric' : undefined} className="max-w-[420px]" value={texts[field]} disabled={busy} status={problem ? 'error' : undefined} onChange={(event) => setTexts({ ...texts, [field]: event.target.value })} />
              <p className="apps-muted m-0 mt-1">{TEXTS[field].help}</p>
              {problem ? <p className="apps-error" role="alert">{problem}</p> : null}
            </div>
          </div>
        )
      })}
      {asksToken ? <AccessTokenField given={access} address={texts.sourceAddress} problem={tried ? tokenProblem : null} disabled={busy} onChange={setAccess} /> : null}
      {asksServer ? (
        <div className="apps-field">
          <span className="apps-field-label">Where it runs</span>
          <ServerChoice servers={servers} chosen={machineId} slug={space.slug} onChoose={setMachineId} />
        </div>
      ) : null}
      {asksVariables ? (
        <div className="apps-field">
          <span className="apps-field-label">Variables</span>
          <VariablesForm rows={rows} onChange={setRows} tried={tried} disabled={busy} />
        </div>
      ) : null}
      <div className="border-t border-[var(--sq-border-hairline)] px-5 py-4">
        <button type="button" className={`sq-btn sq-btn-primary ${busy ? 'is-loading' : ''}`} aria-busy={busy} disabled={busy} onClick={publish}>
          {busy ? <span className="sq-btn-spinner" aria-hidden /> : null}Publish again
        </button>
      </div>
    </div>
  )
}
