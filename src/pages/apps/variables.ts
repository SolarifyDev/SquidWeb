import type { AppVariable, AppVariableInput, PublishAppCommand } from 'pages/apis/apps'
import type { PackageFacts, PackageVariable } from 'pages/apis/builtInPackages'

/** One the project's files name, and when Squid gives it to the app: always, or unless the image of the project's own Dockerfile sets it. */
export type NamedVariable = PackageVariable & { givenBySquid?: 'always' | 'unless-the-image-does' }

/** What the project's files name. Only a server that tells an app its port records that they name PORT, so an older one is not said to do it; nor is it for an app of several parts, of which only one has a port. */
export function namedIn(facts: PackageFacts | null | undefined, kind: string, hasParts = false): NamedVariable[] {
  const variables = facts?.variables ?? []
  if (facts?.values['port.named'] !== 'true' || hasParts || (kind !== 'build' && kind !== 'dockerfile')) return variables

  return variables.map((variable) => (variable.name === 'PORT' && variable.kind === 'Platform' ? { ...variable, givenBySquid: kind === 'build' ? 'always' : 'unless-the-image-does' } : variable))
}

/** One variable as the form holds it. What the person typed is in `value`; a stored secret has none to show. */
export interface VariableRow {
  key: string
  name: string
  /** The part it is for, where rows of several stand together. */
  part?: string
  /** Typed by the person, so they may still change it. */
  isOwnName: boolean
  value: string
  isSensitive: boolean
  generate: boolean
  remove: boolean
  /** Asked for again, so it does not go without a value. */
  required?: boolean
  /** Has the name of one from the Variables page, which stays as it is. */
  besidePage?: boolean
  /** Taken from a suggestion, so it is in sight. */
  suggested?: boolean
  stored?: AppVariable
  known?: NamedVariable
}

const EMPTY = { value: '', generate: false, remove: false }

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** One the app itself has here. The others are read only: made on the Variables page, or for one part of the app. */
export const isOwnVariable = (variable: AppVariable) => !variable.isFromVariablesPage && !variable.part

/** What the app has, then what the project's files name besides. Those read while it is built are left out: a value given here would come too late. So are those the Variables page gives: they are shown with it, and have a value. */
export function rowsOf(known: NamedVariable[] = [], stored: AppVariable[] = []): VariableRow[] {
  const own = stored.filter(isOwnVariable)
  const named = known.filter((variable) => !variable.buildTime && !stored.some(({ name, part }) => !part && sameName(name, variable.name)))

  return [
    ...own.map((variable) => ({ ...EMPTY, key: `stored-${variable.name}`, name: variable.name, isOwnName: false, value: variable.value ?? '', isSensitive: variable.isSensitive, stored: variable, known: known.find(({ name }) => name === variable.name) })),
    ...named.map((variable) => ({ ...EMPTY, key: `known-${variable.name}`, name: variable.name, isOwnName: false, isSensitive: variable.secret, known: variable })),
  ]
}

/** What was given before, to be given again. */
export function rowsAgain(given: AppVariableInput[]): VariableRow[] {
  return given.map((variable) => ({ key: `again-${variable.part ?? ''}/${variable.name}`, name: variable.name, ...(variable.part ? { part: variable.part } : {}), isOwnName: false, value: variable.value ?? '', isSensitive: variable.isSensitive !== false, generate: Boolean(variable.generate), remove: Boolean(variable.remove), required: true }))
}

let added = 0

export const newRow = (name = ''): VariableRow => ({ ...EMPTY, key: `new-${(added += 1)}`, name, isOwnName: !name, isSensitive: true })

const isTyped = ({ stored, value, isSensitive }: VariableRow) => (!stored ? value !== '' : stored.isSensitive ? value !== '' : value !== (stored.value ?? '') || isSensitive)

export const isChanged = (row: VariableRow) => row.remove || row.generate || isTyped(row)

/** What the publish is told: only what changes, as a variable that is not named keeps what it has. */
export function inputsOf(rows: VariableRow[]): AppVariableInput[] {
  return rows.filter(isChanged).map(({ name, part, value, isSensitive, generate, remove }) => ({ name: name.trim(), ...(part ? { part } : {}), ...(remove ? { remove } : generate ? { isSensitive: true, generate } : { value, isSensitive }) }))
}

/** Named by the project as needed, and without a value. Whoever knows better may publish without it. */
export const missingIn = (rows: VariableRow[]) => rows.filter((row) => row.known?.needsPerson && !row.stored && !isChanged(row)).map(({ name }) => name)

/** What the project names and can do without waits behind a button, until it is used. */
export const isOther = ({ key, known, stored, suggested }: VariableRow) => key.startsWith('known-') && !stored && !suggested && !known?.needsPerson && known?.kind !== 'RandomSecret'

export const rowNamed = (rows: VariableRow[], name: string) => rows.find((row) => sameName(row.name.trim(), name))

/** Fills the row of that name, or adds one. A value that is not given is typed by the person. */
export function withSuggested(rows: VariableRow[], name: string, value: string | null, isSecret: boolean): VariableRow[] {
  const row = rowNamed(rows, name)

  if (!row) return [...rows, { ...newRow(name), value: value ?? '', isSensitive: isSecret || value === null, required: true, suggested: true }]

  return rows.map((other) => (other === row ? { ...row, value: value ?? row.value, isSensitive: isSecret || row.isSensitive, suggested: true } : other))
}

/** Why a row cannot be sent as it is; null when it can. */
export function rowProblem(row: VariableRow, rows: VariableRow[]) {
  const name = row.name.trim()

  if (row.isOwnName && !name) return row.value ? 'Give it a name.' : null
  if (row.isOwnName && (/[\s=]/.test(name) || name.startsWith('#'))) return 'A name has no spaces and no =, and does not start with #.'
  if (row.isOwnName && rows.some((other) => other !== row && !other.part && sameName(other.name.trim(), name))) return `${name} is in the list already.`
  if ((row.isOwnName || row.required) && !isChanged(row)) return `Give ${name} a value, or leave it out.`
  if (row.value === '' && !row.generate && isChanged(row) && !row.remove) return `Give ${name} a value, or take it away.`

  return null
}

export const hasProblem = (rows: VariableRow[]) => rows.some((row) => rowProblem(row, rows) !== null)

/** `A, B and C`. */
export const listed = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

// ── The values that were given ─────────────────────────────────────────────
// A publish is kept with its page, so that it can be sent again, and the browser writes that to its disk. The values of variables must not get there: they stay in the memory of this tab, and only while
// the publish they were given for is on the screen.

const given = new Map<number, AppVariableInput[]>()
const watched = new Map<number, number>()

export function rememberVariables(setupId: number, variables: AppVariableInput[] | undefined) {
  if (variables?.length) given.set(setupId, variables)
}

export const forgetVariables = (setupId: number) => { given.delete(setupId) }

/** Keeps the values of a publish while its page is open. The page may be left and opened again in one step, so they go just after. */
export function holdVariables(setupId: number) {
  watched.set(setupId, (watched.get(setupId) ?? 0) + 1)

  return () => {
    watched.set(setupId, (watched.get(setupId) ?? 1) - 1)
    setTimeout(() => {
      if (watched.get(setupId)) return
      watched.delete(setupId)
      forgetVariables(setupId)
    })
  }
}

/** The publish as it may be kept with the page: with the names, and without any value or access token. Its parts are left out, as a start command may hold a secret; the run has them. */
export function withoutValues({ accessToken: _token, accessTokenUser: _user, ...command }: PublishAppCommand): PublishAppCommand {
  const kept = { ...command }
  delete kept.parts

  return kept.variables ? { ...kept, variables: kept.variables.map(({ name, part, isSensitive, generate, remove }) => ({ name, ...(part ? { part } : {}), ...(isSensitive === undefined ? {} : { isSensitive }), ...(generate ? { generate } : {}), ...(remove ? { remove } : {}) })) } : kept
}

/** The publish that was kept, with its values when they are still there. `lost` when they are not, so nobody sends it without them. */
export function withValues(command: PublishAppCommand | undefined, setupId: number): { command?: PublishAppCommand; lost: boolean } {
  const variables = given.get(setupId)

  if (!command?.variables) return { command, lost: false }
  if (variables) return { command: { ...command, variables }, lost: false }

  return { command, lost: command.variables.some(({ generate, remove }) => !generate && !remove) }
}
