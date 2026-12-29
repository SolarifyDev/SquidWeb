import { useEffect, useId, useRef, useState } from 'react'
import { Input } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { StatusChip } from 'components/listPage/ListPage'
import { askedText, FEWEST_PARTS, howItRuns, MOST_PARTS, newPart, problemsOf, withPublic, withSetting, type PartRow, type PartSetting } from './parts'
import type { PartsForm } from './usePartsForm'
import { VariablesForm } from './VariablesForm'

const SETTINGS: { name: PartSetting; label: string; placeholder?: string; numeric?: boolean }[] = [
  { name: 'name', label: 'Name', placeholder: 'worker' },
  { name: 'dockerfile', label: 'Dockerfile', placeholder: 'worker/Dockerfile' },
  { name: 'folder', label: 'Folder', placeholder: 'The whole project' },
  { name: 'stage', label: 'Stage', placeholder: 'The last one' },
  { name: 'command', label: 'Start command', placeholder: 'The one of its Dockerfile' },
  { name: 'port', label: 'Port', numeric: true },
]

const PLAIN = { autoComplete: 'off', autoCorrect: 'off', autoCapitalize: 'off', spellCheck: false } as const

const nameOf = (row: PartRow) => row.name.trim() || 'the new part'

interface SettingsProps {
  row: PartRow
  rows: PartRow[]
  tried: boolean
  disabled: boolean
  idOf: (setting: PartSetting) => string
  /** Says that a secret does not belong in a command. */
  commandHelp: string
  /** The app gave variables to the part under the name it had. */
  leavesVariables: boolean
  onChange: (by: Partial<PartRow>) => void
  /** Absent when there would be too few left. */
  onRemove?: () => void
}

function Settings({ row, rows, tried, disabled, idOf, commandHelp, leavesVariables, onChange, onRemove }: SettingsProps) {
  const asked = askedText(row)
  const problems: ReturnType<typeof problemsOf> = tried ? problemsOf(row, rows, true) : asked

  return (
    <div role="group" aria-label={`Part ${nameOf(row)}`}>
      <div className="apps-part-settings">
        {SETTINGS.map(({ name, label, placeholder, numeric }) => {
          const problem = problems[name]

          return (
            <div key={name} className="min-w-0">
              <label className="apps-muted" htmlFor={idOf(name)}>{label}</label>
              <Input {...PLAIN} id={idOf(name)} inputMode={numeric ? 'numeric' : undefined} value={row[name]} placeholder={placeholder} disabled={disabled} status={problem ? 'error' : undefined} aria-describedby={[name === 'command' ? commandHelp : '', problem ? `${idOf(name)}-problem` : ''].filter(Boolean).join(' ') || undefined} onChange={(event) => onChange({ [name]: event.target.value })} />
              {problem ? <p id={`${idOf(name)}-problem`} className="apps-error" role={tried ? 'alert' : undefined}>{problem}</p> : null}
            </div>
          )
        })}
      </div>
      {asked.settings ? <p className="apps-error" role={tried ? 'alert' : undefined}>{asked.settings}</p> : null}
      {leavesVariables && row.was && row.was !== row.name.trim() ? <p className="apps-muted m-0">Variables that only {row.was} has do not move to the new name.</p> : null}
      {onRemove ? <div><button type="button" className="sq-btn sq-btn-quiet sq-btn-sm -ml-2" disabled={disabled} aria-label={`Remove ${nameOf(row)}`} onClick={onRemove}>Remove</button></div> : null}
    </div>
  )
}

function Shown({ row, hasPublic, tried }: { row: PartRow; hasPublic: boolean; tried: boolean }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2"><span className="apps-strong min-w-0 break-words">{nameOf(row)}</span>{hasPublic ? <StatusChip tone={row.isPublic ? 'info' : 'neutral'}>{row.isPublic ? 'Opened by people' : 'Internal'}</StatusChip> : null}</div>
      <p className="apps-muted m-0 break-words empty:hidden">{howItRuns(row)}</p>
      {Object.values(askedText(row)).map((text) => <p key={text} className="apps-error" role={tried ? 'alert' : undefined}>{text}</p>)}
    </>
  )
}

function PublicQuestion({ rows, tried, disabled, onChoose }: { rows: PartRow[]; tried: boolean; disabled: boolean; onChoose: (key: string) => void }) {
  const id = useId()
  const isMissing = tried && !rows.some(({ isPublic }) => isPublic)

  return (
    <div className="mb-3">
      <p id={id} className="apps-strong m-0">Which part do people open?</p>
      <p id={`${id}-help`} className="apps-muted m-0 mb-2">It gets the web address of the app. The others are reached only by the parts of the app.</p>
      <div className="grid gap-2" role="radiogroup" aria-labelledby={id} aria-describedby={`${id}-help`}>
        {rows.map((row) => (
          <label key={row.key} className="apps-option">
            <input type="radio" name={id} checked={row.isPublic} disabled={disabled} onChange={() => onChoose(row.key)} />
            <span className="min-w-0 break-words">{row.name.trim() || 'The new part'}</span>
          </label>
        ))}
      </div>
      {isMissing ? <p className="apps-error" role="alert">Choose the part people open.</p> : null}
    </div>
  )
}

interface PartsFieldProps {
  form: PartsForm
  /** Shows what is wrong. */
  tried: boolean
  disabled: boolean
  leavesVariables?: boolean
}

/** The programs an app runs as: what they are, and on demand their settings. Nothing where the app has no parts. */
export function PartsField({ form, tried, disabled, leavesVariables = false }: PartsFieldProps) {
  const { rows, setRows, editing, open, asOne } = form
  const id = useId()
  const idOf = (key: string) => (setting: PartSetting) => `${id}-${key}-${setting}`
  const toFocus = useRef<string | null>(null)
  // It stays once it was asked, so the answer can be seen and changed.
  const [wasAsked] = useState(!open)

  // The button that was pressed is gone, or the new fields are elsewhere.
  useEffect(() => {
    if (toFocus.current) document.getElementById(toFocus.current)?.focus()
    toFocus.current = null
  }, [rows])

  if (!form.hasParts) return null

  const add = () => {
    const row = newPart()
    toFocus.current = idOf(row.key)('name')
    form.setEditing(true)
    setRows([...rows, row])
  }

  const remove = (row: PartRow) => {
    const left = rows.filter((other) => other !== row)
    toFocus.current = idOf(left[Math.min(rows.indexOf(row), left.length - 1)].key)('name')
    setRows(left)
  }

  return (
    <div className="apps-field" role="group" aria-labelledby={id}>
      <span id={id} className="apps-field-label">Parts</span>
      <div className="min-w-0">
        {asOne ? <p className="apps-muted m-0 mb-3 pt-1.5">It is published as one program, built from the Dockerfile at the top of your project.</p> : (
          <>
            {editing ? <p id={`${id}-secret`} className="apps-muted m-0 pt-1.5">Never write a secret into a start command. Give it as a variable, and name the variable in the command.</p> : null}
            <ul className="apps-variables">
              {rows.map((row) => (
                <li key={row.key} className="apps-variable">
                  {editing
                    ? <Settings row={row} rows={rows} tried={tried} disabled={disabled} idOf={idOf(row.key)} commandHelp={`${id}-secret`} leavesVariables={leavesVariables} onChange={(by) => setRows(withSetting(rows, row.key, by))} onRemove={rows.length > FEWEST_PARTS ? () => remove(row) : undefined} />
                    : <Shown row={row} hasPublic={Boolean(open)} tried={tried} />}
                </li>
              ))}
            </ul>
            {wasAsked || editing || !open ? <PublicQuestion rows={rows} tried={tried} disabled={disabled} onChoose={(key) => setRows(withPublic(rows, key))} /> : null}
          </>
        )}
        <div className="flex flex-wrap gap-2">
          {!asOne && editing && rows.length < MOST_PARTS ? <button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" disabled={disabled} onClick={add}><span aria-hidden><PlusOutlined /></span> Add a part</button> : null}
          {asOne || form.alwaysOpen ? null : <button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" aria-expanded={editing} disabled={disabled} onClick={() => form.setEditing(!editing)}>{editing ? 'Hide the settings' : 'Change parts'}</button>}
          {form.canBeOne ? <button key="one" type="button" className="sq-btn sq-btn-quiet sq-btn-sm" disabled={disabled} onClick={() => form.setAsOne(!asOne)}>{asOne ? `Publish as ${rows.length} parts` : 'Publish as one program'}</button> : null}
        </div>
        {!asOne && editing && rows.length === MOST_PARTS ? <p className="apps-muted m-0 mt-2">An app has at most {MOST_PARTS} parts.</p> : null}
        {!asOne && form.refusal ? <p className="apps-error break-words" role="alert">{form.refusal}</p> : null}
      </div>
    </div>
  )
}

/** The variables that parts have for themselves, each under its part. */
export function PartVariables({ form, tried, disabled }: Pick<PartsFieldProps, 'form' | 'tried' | 'disabled'>) {
  if (!form.isUsed) return null

  return form.rows.filter(({ variables, buildTime }) => variables.length > 0 || buildTime.length > 0).map((row) => (
    <div key={row.key} className="mt-4" role="group" aria-label={`Variables of ${nameOf(row)}`}>
      <p className="apps-strong m-0">Only for {nameOf(row)}</p>
      <VariablesForm rows={row.variables} onChange={(variables) => form.setRows(form.rows.map((other) => (other === row ? { ...row, variables } : other)))} tried={tried} disabled={disabled} buildTime={row.buildTime} />
    </div>
  ))
}
