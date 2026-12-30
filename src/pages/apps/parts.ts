import type { AppPart, AppVariableInput, PublishAppCommand } from 'pages/apis/apps'
import type { PackagePart } from 'pages/apis/builtInPackages'
import { fieldErrorFor, readFieldErrors } from 'utils/apiErrors'
import { portError } from './appsModel'
import { hasProblem, inputsOf, missingIn, rowsOf, type VariableRow } from './variables'

export const FEWEST_PARTS = 2
export const MOST_PARTS = 10

/** What only a person can say of a part: its command, its Dockerfile, or something this page does not know, for which they look at its settings. */
type Asked = 'command' | 'dockerfile' | 'settings'

/** One part as the form holds it. */
export interface PartRow {
  key: string
  /** The name it had, by which what belongs to it is found when it gets another. */
  was?: string
  name: string
  dockerfile: string
  folder: string
  stage: string
  command: string
  port: string
  healthPath: string
  isPublic: boolean
  asks: Asked[]
  /** Those its project names for it alone. */
  variables: VariableRow[]
  buildTime: string[]
}

export type PartSetting = 'name' | 'dockerfile' | 'folder' | 'stage' | 'command' | 'port'

const EMPTY = { name: '', dockerfile: '', folder: '', stage: '', command: '', port: '', healthPath: '', isPublic: false, asks: [], variables: [], buildTime: [] }

const settingsOf = ({ name, dockerfile, folder, stage, command, port, healthPath }: AppPart | PackagePart) => ({ name, dockerfile: dockerfile ?? '', folder: folder ?? '', stage: stage ?? '', command: command ?? '', port: port ? String(port) : '', healthPath: healthPath ?? '' })

/** The one people open, when the project leaves no doubt: one says so, or none does and one alone has a port. Else it is asked. */
function publicOf(parts: PackagePart[]) {
  const said = parts.filter((part) => part.public)
  const likely = said.length > 0 ? said : parts.filter(({ port }) => port)

  return likely.length === 1 ? likely[0] : undefined
}

function askedOf({ needsPerson, commandLeftOut, dockerfile }: PackagePart): Asked[] {
  const asks: Asked[] = [...(commandLeftOut ? ['command' as const] : []), ...(needsPerson && !dockerfile ? ['dockerfile' as const] : [])]

  return needsPerson && asks.length === 0 ? ['settings'] : asks
}

/** What was found in a project. */
export function rowsOfFound(parts: PackagePart[]): PartRow[] {
  const open = publicOf(parts)

  return parts.map((part) => ({ ...EMPTY, ...settingsOf(part), key: `part-${part.name}`, isPublic: part === open, asks: askedOf(part), variables: rowsOf(part.variables ?? []), buildTime: (part.variables ?? []).filter(({ buildTime }) => buildTime).map(({ name }) => name) }))
}

/** What an app has, or a publish was given. */
export const rowsOfParts = (parts: AppPart[]): PartRow[] => parts.map((part) => ({ ...EMPTY, ...settingsOf(part), key: `part-${part.name}`, was: part.name, isPublic: Boolean(part.public) }))

/** With what a person took from a suggestion: a port and a page are those of the part people open. */
export const withFilled = (rows: PartRow[], filled: { port?: string; healthPath?: string } | undefined) => rows.map((row) => (row.isPublic ? { ...row, port: filled?.port ?? row.port, healthPath: filled?.healthPath ?? row.healthPath } : row))

let added = 0

export const newPart = (): PartRow => ({ ...EMPTY, key: `new-${(added += 1)}` })

export const withPublic = (rows: PartRow[], key: string) => rows.map((row) => ({ ...row, isPublic: row.key === key }))

export const withSetting = (rows: PartRow[], key: string, by: Partial<PartRow>) => rows.map((row) => (row.key === key ? { ...row, ...by, asks: row.asks.filter((asked) => asked !== 'settings') } : row))

/** The list a publish is given; what was left empty is not in it. */
export function partsOf(rows: PartRow[]): AppPart[] {
  return rows.map((row) => {
    const text = (setting: 'dockerfile' | 'folder' | 'stage' | 'command' | 'healthPath') => (row[setting].trim() ? { [setting]: row[setting].trim() } : {})

    return { name: row.name.trim(), ...text('dockerfile'), ...text('folder'), ...text('stage'), ...text('command'), ...(row.port.trim() ? { port: Number(row.port) } : {}), ...(row.isPublic ? { public: true } : {}), ...text('healthPath') }
  })
}

const NAME = /^[a-z]([a-z0-9-]{0,28}[a-z0-9])?$/

function nameProblem({ name }: PartRow, rows: PartRow[]) {
  const wanted = name.trim()

  if (!wanted) return 'Give the part a name.'
  if (!NAME.test(wanted)) return 'Use at most 30 lower case letters, digits and dashes, with a letter first and no dash at the end.'

  return rows.filter((other) => other.name.trim() === wanted).length > 1 ? `Two parts are named ${wanted}. Give each its own name.` : null
}

/** What a person has to say before the part can be published. It is shown before anybody tries, and never holds the command. */
export function askedText({ asks, command, dockerfile }: PartRow): { command?: string; dockerfile?: string; settings?: string } {
  return {
    ...(asks.includes('command') && !command.trim() ? { command: 'Squid left out the command that starts it, because it may hold a secret or does not fit in one line. Write the command, with a variable instead of the secret.' } : {}),
    ...(asks.includes('dockerfile') && !dockerfile.trim() ? { dockerfile: 'The Dockerfile it is built from is not in your project. Say which one to use.' } : {}),
    ...(asks.includes('settings') ? { settings: 'Your project does not say all of it. Check how it is built and started.' } : {}),
  }
}

/** What is wrong with the settings of a part. That the public one has no port is left out where a field of its own asks for it. */
export function problemsOf(row: PartRow, rows: PartRow[], needsPort: boolean): Partial<Record<PartSetting | 'settings', string>> {
  const name = nameProblem(row, rows)
  const port = portError(row.port, needsPort && row.isPublic)

  return { ...askedText(row), ...(name ? { name } : {}), ...(port ? { port } : {}) }
}

export const hasPartProblem = (rows: PartRow[], needsPort: boolean) => rows.some((row) => Object.keys(problemsOf(row, rows, needsPort)).length > 0)

/** What the publish is told of the variables the parts have for themselves. */
export const variablesOfParts = (rows: PartRow[]): AppVariableInput[] => rows.flatMap((row) => inputsOf(row.variables.map((variable) => ({ ...variable, part: row.name.trim() }))))

export const hasVariableProblem = (rows: PartRow[]) => rows.some(({ variables }) => hasProblem(variables))

export const missingInParts = (rows: PartRow[]) => rows.flatMap((row) => missingIn(row.variables).map((name) => `${name} of ${row.name.trim()}`))

/** The very entry of a file that a part asks for already. By its name alone it could be one the whole app needs too. */
export const isAskedByPart = ({ known }: VariableRow, rows: PartRow[]) => Boolean(known) && rows.some(({ variables }) => variables.some((variable) => variable.known?.name === known?.name && variable.known?.source?.file === known?.source?.file))

/** Variables given before, for the parts as they are named now. Those of a part that is gone go with it. */
export function variablesFor(rows: PartRow[], variables: AppVariableInput[] | undefined) {
  return variables?.flatMap((variable) => {
    const row = rows.find(({ was }) => was === variable.part)

    return !variable.part ? variable : row ? { ...variable, part: row.name.trim() } : []
  })
}

/** How it is built and started, in one line. */
export function howItRuns({ asks, dockerfile, folder, stage, command }: PartRow) {
  const [file, place, step, start] = [dockerfile, folder, stage, command].map((text) => text.trim())
  const built = file || (asks.includes('dockerfile') ? '' : place && place !== '.' ? `${place}/Dockerfile` : 'Dockerfile')

  return [built ? `Built from ${built}${step ? `, stage ${step}` : ''}` : '', start ? `Started with ${start}` : ''].filter(Boolean).join('. ')
}

export const publicPartOf = (parts: AppPart[] | null | undefined) => parts?.find((part) => part.public)

/** While an app has parts, its port and its page are those of the public one, and are given there alone. */
export function withPublicSettings(command: PublishAppCommand): PublishAppCommand {
  if (!command.parts?.length) return command

  const { containerPort, healthPath, parts, ...others } = command
  const settings = { ...('containerPort' in command ? { port: containerPort } : {}), ...('healthPath' in command ? { healthPath } : {}) }

  return { ...others, parts: parts.map((part) => (part.public ? { ...part, ...settings } : part)) }
}

const ABOUT_PARTS = /^The input 'parts' is missing or invalid: /

/** A refusal of the parts in words for a person: that they are an input is the server's own view of it. Null when it is about something else. */
export function reasonAboutParts(text: string) {
  if (!ABOUT_PARTS.test(text)) return null

  const reason = text.replace(ABOUT_PARTS, '')

  return `${reason.charAt(0).toUpperCase()}${reason.slice(1)}${/[.!?]$/.test(reason) ? '' : '.'}`
}

/** Why the parts were refused; null when it was something else. What the field says can be a word for the page, and then the reason is in the message. */
export function partsRefusedBy(error: unknown): string | null {
  const field = fieldErrorFor(readFieldErrors(error), 'parts')
  const message = error instanceof Error ? reasonAboutParts(error.message) : null

  return field && /\s/.test(field) ? reasonAboutParts(field) ?? field : message
}
