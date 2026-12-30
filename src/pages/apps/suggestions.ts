import type { PackageAdvice, PackageProposal } from 'pages/apis/builtInPackages'
import { isOther, rowNamed, type VariableRow } from './variables'

export type Suggestion = PackageProposal & { kind: 'port' | 'healthPath' | 'variable' }

/** What the form holds now, which a suggestion is held against. */
export interface PublishForm {
  /** Null when it has no such field; the same goes for the rows. */
  port: string | null
  healthPath: string | null
  rows: VariableRow[] | null
  /** Names read while the app is built: a value given here would come too late. */
  buildTime: string[]
}

/** What was taken over into an app's settings. What is absent stays as the app has it. */
export interface SettingsFill {
  port?: string
  healthPath?: string
  rows?: VariableRow[]
}

const LONGEST_REASON = 300
const LONGEST_QUOTE = 200

const shorten = (text: string, longest: number) => (text.length > longest ? `${text.slice(0, longest - 1)}…` : text)

export const reasonOf = ({ reason }: Suggestion) => shorten(reason ?? '', LONGEST_REASON)
export const quoteOf = ({ quote }: Suggestion) => shorten(quote ?? '', LONGEST_QUOTE)

/** `open`: it would change the form, where `now` stands. `held`: the form has it, or a secret that somebody typed or the app has, which cannot be shown and so is not replaced. Null when the form has no place for it. */
export function standingOf({ kind, name, value }: PackageProposal, form: PublishForm): { state: 'open' | 'held'; now?: string } | null {
  const against = (field: string) => (field.trim() === value ? { state: 'held' as const } : { state: 'open' as const, now: field.trim() })

  if (kind === 'port') return value && form.port !== null ? against(form.port) : null
  if (kind === 'healthPath') return value && form.healthPath !== null ? against(form.healthPath) : null
  if (kind !== 'variable' || !name || !form.rows || form.buildTime.some((other) => other.toLowerCase() === name.toLowerCase())) return null

  const row = rowNamed(form.rows, name)

  if (!row) return { state: 'open' }
  if (!value) return { state: isOther(row) ? 'open' : 'held' }
  if (row.value === value || row.generate || (row.isSensitive && row.value) || row.stored?.isSensitive) return { state: 'held' }

  return { state: 'open', now: row.value }
}

export const isOpenAdvice = ({ status }: PackageAdvice) => status === 'Waiting' || status === 'Running'

const NOT_ANSWERED = 'The AI did not answer.'

const FAILURES: Record<string, { text: string; canAskAgain: boolean }> = {
  not_available: { text: 'The AI cannot be asked here any more. An administrator can change that.', canAskAgain: false },
  provider_changed: { text: 'The AI model was changed after you asked, so nothing more was sent.', canAskAgain: true },
  model_refused: { text: 'The provider of the AI model refused the question. An administrator can check its key, its name and what is left of its quota.', canAskAgain: true },
  model_unreachable: { text: 'The AI model could not be reached.', canAskAgain: true },
  model_timed_out: { text: 'The AI model took too long.', canAskAgain: true },
  answer_unusable: { text: 'The AI gave an answer Squid could not use.', canAskAgain: true },
  package_changed: { text: 'The project was uploaded again with other files. Choose it again to ask about them.', canAskAgain: false },
  package_unreadable: { text: 'Squid could not read the files of this project, so the AI was not asked.', canAskAgain: false },
  text_changed: { text: 'The text became another one before it was sent, so nothing was sent. Read it again before you send it.', canAskAgain: true },
  cancelled: { text: 'It was stopped. Nothing more is sent.', canAskAgain: true },
  stopped: { text: 'Squid could not finish it, and asking again does not help.', canAskAgain: false },
}

export const failureOf = ({ resultCode }: PackageAdvice) => (resultCode && Object.hasOwn(FAILURES, resultCode) ? FAILURES[resultCode] : { text: NOT_ANSWERED, canAskAgain: true })

/** Whether there is anybody to ask, and asking can help. */
export const canAsk = (advice: PackageAdvice) => advice.available && (!advice.status || (advice.status === 'Failed' && failureOf(advice).canAskAgain))
