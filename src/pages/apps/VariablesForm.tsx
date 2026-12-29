import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { Checkbox, Input } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import type { AppVariable } from 'pages/apis/apps'
import { canMaskMultilineText } from 'utils/maskText'
import { isOther, isOwnVariable, listed, newRow, rowProblem, type VariableRow } from './variables'

/** Neither the browser nor a password manager may keep, correct or send what is typed. */
const PRIVATE = { autoComplete: 'off', autoCorrect: 'off', autoCapitalize: 'off', spellCheck: false, 'data-1p-ignore': true, 'data-lpignore': 'true' } as const

interface ValueProps {
  id: string
  row: VariableRow
  disabled: boolean
  describedBy: string
  onChange: (value: string) => void
}

function Value({ id, row, disabled, describedBy, onChange }: ValueProps) {
  const [canMask] = useState(canMaskMultilineText)
  const [hasLines, setHasLines] = useState(false)
  const shared = { ...PRIVATE, id, disabled, value: row.value, 'aria-describedby': describedBy, placeholder: row.stored?.isSensitive ? 'Set. Type to replace it' : row.known?.value ? `For example ${row.known.value}` : '' }

  if (row.isSensitive && !canMask) {
    // A field for one line would drop the line ends of a key without a word.
    return (
      <>
        <Input.Password {...shared} autoComplete="new-password" onChange={(event) => { setHasLines(false); onChange(event.target.value) }} onPaste={(event) => {
          if (!/[\r\n]./.test(event.clipboardData.getData('text'))) return
          event.preventDefault()
          setHasLines(true)
        }} />
        {hasLines ? <p className="apps-error" role="alert">This value has several lines, and your browser cannot hide them. Nothing was pasted. Use another browser for it.</p> : null}
      </>
    )
  }

  return <Input.TextArea {...shared} autoSize={{ minRows: 1, maxRows: 6 }} className={row.isSensitive ? 'apps-secret' : undefined} onChange={(event) => onChange(event.target.value)} />
}

/** What is known of it, before what the person decides. */
function about(row: VariableRow, version?: string | null) {
  const { known, stored } = row
  const place = known?.source ? `${known.source.file}${known.source.line ? `, line ${known.source.line}` : ''}` : null

  return [
    row.part ? `Only for the part ${row.part}.` : '',
    known?.needsPerson && !stored ? 'Your project needs it.' : '',
    row.besidePage ? 'For the place this app runs in only. The one on the Variables page stays as it is.' : '',
    place ? `Named in ${place}.` : '',
    known?.givenBySquid && !stored && !row.value ? `Leave it empty, and Squid sets it to the port of your app${known.givenBySquid === 'always' ? '' : ', if your image does not set one'}.` : '',
    known?.namesLocalhost ? 'The example there says localhost. For your app that is the app itself, not your server.' : '',
    stored && version && stored.inUse === true ? `Version ${version}, which is online, has it.` : '',
    stored && version && stored.inUse === false ? 'Your app gets it from the next publish on.' : '',
    stored && version && stored.inUse === null ? `It cannot be told whether version ${version}, which is online, has this value yet.` : '',
  ].filter(Boolean).join(' ')
}

interface RowProps {
  row: VariableRow
  rows: VariableRow[]
  tried: boolean
  disabled: boolean
  version?: string | null
  onChange: (change: Partial<VariableRow>) => void
  onDrop: () => void
}

function Row({ row, rows, tried, disabled, version, onChange, onDrop }: RowProps) {
  const id = useId()
  const problem = tried ? rowProblem(row, rows) : null
  const text = about(row, version)
  const label = row.name || 'the new variable'
  // Made up, the address or the password of something else would only be wrong.
  const canBeRandom = !row.known || row.known.kind === 'RandomSecret'

  return (
    <li className="apps-variable">
      <div className="apps-variable-name">
        {row.isOwnName
          ? <Input {...PRIVATE} aria-label="Name of the variable" placeholder="DATABASE_URL" maxLength={180} value={row.name} disabled={disabled} status={problem ? 'error' : undefined} onChange={(event) => onChange({ name: event.target.value })} />
          : <label className="apps-variable-label" htmlFor={id}>{row.name}</label>}
      </div>
      <div className="min-w-0">
        {row.remove ? <p className="m-0 py-1 text-[13.5px]">{row.name} is taken away when you publish. Your app no longer gets it.</p>
          : row.generate ? <p className="m-0 py-1 text-[13.5px]">Squid makes a random secret when you publish. Nobody gets to see it.</p>
            : <Value id={id} row={row} disabled={disabled} describedBy={`${id}-about`} onChange={(value) => onChange({ value })} />}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
          {row.remove || row.generate ? <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm -ml-2" disabled={disabled} onClick={() => onChange({ remove: false, generate: false })}>{row.remove ? `Keep ${row.name}` : 'Type it instead'}</button> : (
            <>
              <Checkbox checked={row.isSensitive} disabled={disabled || (row.stored?.isSensitive && row.value === '')} aria-label={`${label} is a secret`} onChange={(event) => onChange({ isSensitive: event.target.checked })}>Secret</Checkbox>
              {canBeRandom && row.isSensitive && !row.stored && row.name && row.value === '' ? <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" disabled={disabled} aria-label={`Make a random secret for ${label}`} onClick={() => onChange({ generate: true })}>Make a random one</button> : null}
              {row.stored ? <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" disabled={disabled} aria-label={`Take ${label} away`} onClick={() => onChange({ remove: true })}>Take away</button> : null}
              {row.isOwnName || row.required ? <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" disabled={disabled} aria-label={`Leave ${label} out`} onClick={onDrop}>Leave it out</button> : null}
            </>
          )}
        </div>
        <p id={`${id}-about`} className="apps-muted m-0 empty:hidden">{text}{row.generate ? ' Only right for a secret that nothing else has to know, not for the password of a database.' : ''}{!row.isSensitive && row.value.includes('#{') ? ' Squid puts the value of a project variable where it says #{…}.' : ''}</p>
        {problem ? <p className="apps-error" role="alert">{problem}</p> : null}
      </div>
    </li>
  )
}

/** One the form does not change: made on the Variables page, or for one part of the app; or any, for somebody who may only look. */
function Shown({ variable, page, onOwn }: { variable: AppVariable; page?: string; onOwn?: () => void }) {
  return (
    <li className="apps-variable">
      <div className="apps-variable-name"><span className="apps-variable-label">{variable.name}</span></div>
      <div className="min-w-0">
        <p className="m-0 break-words py-1 text-[13.5px]">{variable.isSensitive ? 'Set, a secret' : variable.value || 'Empty'}</p>
        {variable.part ? <p className="apps-muted m-0">Only for the part {variable.part} of the app.</p> : null}
        {variable.isFromVariablesPage ? (
          <p className="apps-muted m-0">
            Set on the project&apos;s Variables page, for more or less than this app here. It can be changed only there. {page ? <Link to={page}>Open the Variables page</Link> : null}
            {onOwn ? <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={onOwn}>Give this app its own value</button> : null}
          </p>
        ) : null}
      </div>
    </li>
  )
}

export interface VariablesFormProps {
  rows: VariableRow[]
  onChange: (rows: VariableRow[]) => void
  /** Shows what is wrong with a row. */
  tried: boolean
  disabled?: boolean
  /** All the app has; those the form cannot change are shown as they are. */
  stored?: AppVariable[]
  /** Names that are read while the app is built. */
  buildTime?: string[]
  /** The version that is online. */
  version?: string | null
  /** False where only these are asked for. */
  canAdd?: boolean
  /** The project's Variables page, for somebody who can open it. */
  variablesPage?: string
}

/** The variables of an app: what it has, what its project asks for, and one's own. It only holds them, a publish sends them. */
export function VariablesForm({ rows, onChange, tried, disabled = false, stored = [], buildTime = [], version, canAdd = true, variablesPage }: VariablesFormProps) {
  const [showsOthers, setShowsOthers] = useState(false)
  const change = (row: VariableRow, by: Partial<VariableRow>) => onChange(rows.map((other) => (other === row ? { ...row, ...by } : other)))
  const others = rows.filter(isOther)
  const main = rows.filter((row) => !isOther(row))
  const fixed = stored.filter((variable) => !isOwnVariable(variable))
  const renderRow = (row: VariableRow) => <Row key={row.key} row={row} rows={rows} tried={tried} disabled={disabled} version={version} onChange={(by) => change(row, by)} onDrop={() => onChange(rows.filter((other) => other !== row))} />

  return (
    <div>
      <ul className="apps-variables">
        {main.map(renderRow)}
        {fixed.map((variable) => <Shown key={`${variable.part ?? ''}/${variable.name}/${variable.isFromVariablesPage}`} variable={variable} page={variablesPage} onOwn={variable.isFromVariablesPage && !variable.part && !disabled && !rows.some(({ name }) => name.toLowerCase() === variable.name.toLowerCase()) ? () => onChange([...rows, { ...newRow(variable.name), isSensitive: variable.isSensitive, required: true, besidePage: true }]) : undefined} />)}
        {showsOthers ? others.map(renderRow) : null}
      </ul>
      {buildTime.length > 0 ? <p className="apps-muted m-0 mb-2">{listed(buildTime)} {buildTime.length === 1 ? 'is' : 'are'} read while your app is built, so a value given here would come too late. If everybody may see {buildTime.length === 1 ? 'its value' : 'their values'}, put {buildTime.length === 1 ? 'it' : 'them'} into the .env.production file of your project and publish that.</p> : null}
      <div className="flex flex-wrap gap-2">
        {canAdd ? <button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" disabled={disabled} onClick={() => onChange([...rows, newRow()])}><span aria-hidden><PlusOutlined /></span> Add a variable</button> : null}
        {others.length > 0 ? <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" aria-expanded={showsOthers} onClick={() => setShowsOthers(!showsOthers)}>{showsOthers ? 'Hide' : 'Show'} {others.length} more your project can use</button> : null}
      </div>
    </div>
  )
}

/** For somebody who may see the app's variables and not change them. */
export function VariablesShown({ stored, variablesPage }: { stored: AppVariable[]; variablesPage?: string }) {
  return (
    <>
      {stored.length > 0 ? <ul className="apps-variables">{stored.map((variable) => <Shown key={`${variable.part ?? ''}/${variable.name}/${variable.isFromVariablesPage}`} variable={variable} page={variablesPage} />)}</ul> : null}
      <p className="apps-muted m-0">You may see the variables of this app, not change them. Somebody who may edit the project&apos;s variables can.</p>
    </>
  )
}
