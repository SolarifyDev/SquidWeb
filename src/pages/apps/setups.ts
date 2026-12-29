import { publishApp, type PublishAppCommand } from 'pages/apis/apps'
import { listOpenAppSetups, startAppSetup, type AppSetup } from 'pages/apis/appSetups'
import { isNotFound } from 'pages/packages/packageUi'
import { fieldErrorFor, readFieldErrors } from 'utils/apiErrors'
import { whoHelps } from './help'
import { reasonAboutParts } from './parts'
import { rememberVariables, withoutValues } from './variables'
import { describeProblem, scriptsText, stepsText, type ProblemText } from './appsModel'

/** `command` is kept with the page, to publish the same again once a question about it is answered. It has no values of variables and no parts, as the browser writes it to its disk. */
export type Started = { setupId: number; command: PublishAppCommand } | { projectId: number }

/** Publishes as a run that goes on without this page; a server that has no runs yet publishes at once. */
export async function startPublish(command: PublishAppCommand): Promise<Started> {
  try {
    const { id } = await startAppSetup(command)
    rememberVariables(id, command.variables)

    return { setupId: id, command: withoutValues(command) }
  } catch (error) {
    if (!isNotFound(error) || command.sourceAddress) throw error
  }

  return { projectId: (await publishApp(command)).projectId }
}

/** The scripts a publish was refused for, as the server names them; null when it was refused for something else. */
export const scriptsRefusedBy = (error: unknown): string | null => fieldErrorFor(readFieldErrors(error), 'withoutPackageScripts') ?? null

/** A value the build makes public, although it looks private. `file` is absent when it is not known. */
export interface PublicName {
  name: string
  file?: string
}

const CONFIRMED = 'confirmedpublicnames.'

/** The names a publish was refused for, because nobody said that everybody may read them; empty when it was refused for something else. Also when all of them were `given`: asking once more would not help, and the server says why. */
export function publicNamesRefusedBy(error: unknown, given: string[] = []): PublicName[] {
  const names = readFieldErrors(error)
    .filter(({ field }) => field.toLowerCase().startsWith(CONFIRMED))
    .map(({ field, message }) => ({ name: field.slice(CONFIRMED.length), file: / in (.+) looks private$/.exec(message)?.[1] }))

  return names.every(({ name }) => given.includes(name)) ? [] : names
}

/** The scripts a publish ended for; null when it ended otherwise. */
export const scriptsThatEnded = ({ status, resultCode, resultDetail }: AppSetup) => (status === 'Failed' && resultCode === 'package_scripts_not_run' && resultDetail ? resultDetail : null)

/** It ended because nobody said that values that look private may be public. */
export const endedForPublicNames = ({ status, resultCode }: AppSetup) => status === 'Failed' && resultCode === 'public_values_not_confirmed'

/** The steps a publish ended for because somebody changed them; empty when they are gone, null when it ended otherwise. */
export const stepsThatEnded = ({ status, resultCode, resultDetail }: AppSetup) => (status === 'Failed' && resultCode === 'steps_changed_by_hand' ? (resultDetail ?? '').split(', ').filter(Boolean) : null)

/** Where a publish that was started is shown. */
export function pathOfStarted(spaceSlug: string, started: Started) {
  return 'setupId' in started ? pathOfSetup(spaceSlug, started.setupId) : `/${spaceSlug}/apps/${started.projectId}`
}

export const pathOfSetup = (spaceSlug: string, setupId: number) => `/${spaceSlug}/apps/publishing/${setupId}`

/** What the page of a started publish is given. */
export const stateOfStarted = (started: Started) => ({ published: true, ...('setupId' in started ? { command: started.command } : {}) })

/** What the person may not expect of what was fetched from a repository, in sentences. */
export function notesOfSource({ source }: AppSetup): string[] {
  if (!source) return []

  const secrets = source.leftOutCount ?? 0
  const links = source.linksLeftOutCount ?? 0

  return [
    secrets > 0 ? `Left out because ${secrets === 1 ? 'it looks' : 'they look'} like a secret: ${namesOf(source.leftOut, secrets)}.` : '',
    links > 0 ? `Left out because ${links === 1 ? 'it is a link' : 'they are links'} to a place outside: ${namesOf(source.linksLeftOut, links)}.` : '',
    source.hasSubmodules ? 'The repository has submodules. Their files are missing.' : '',
    source.usesLfs ? 'The repository keeps files in Git LFS. Those files are missing, only their pointers are there.' : '',
    source.accessNotKept ? 'Squid could not keep the access token. You will be asked for it again with the next version.' : '',
  ].filter(Boolean)
}

function namesOf(names: string[] | undefined, count: number) {
  const shown = (names ?? []).slice(0, 5)
  const more = count - shown.length

  return [...shown, ...(more > 0 ? [shown.length > 0 ? `${more} more` : `${more} files`] : [])].join(', ')
}

/** The publishes that go on now. They stand beside what the page is about, so a server without them, or a failure, shows none. */
export function openSetups(projectId?: number): Promise<AppSetup[]> {
  return listOpenAppSetups(projectId).catch(() => [])
}

export const isSetupOver = ({ status }: AppSetup) => status === 'Succeeded' || status === 'Failed' || status === 'Cancelled'

export const nameOfSetup = ({ name, packageId }: AppSetup) => name || packageId

/** Its deployment began, so the app's own page tells how that ended, and what to do. */
export const reachedTheServer = ({ items }: AppSetup) => items.some((item) => item.code === 'deploy' && item.state !== 'Pending')

/** That the same files got another version; null when they kept theirs. */
export const copyNoteOf = ({ version, copiedFrom }: Pick<AppSetup, 'version' | 'copiedFrom'>) => (version && copiedFrom ? `Published again as ${version}, with the same files. Version ${copiedFrom} was published with other settings and stays as it was.` : null)

const WITHOUT: Record<string, string> = { variables: 'without its variables', parts: 'with other parts', steps: 'with other steps' }

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`)

export const ENDS: Record<string, (setup: AppSetup) => ProblemText> = {
  refused: ({ resultDetail, help }) => ({ title: 'It cannot be published like this', help: [resultDetail ? reasonAboutParts(resultDetail) ?? sentence(resultDetail) : 'Check the project, then publish again.', whoHelps(help)].filter(Boolean).join(' ') }),
  source_unusable: ({ resultDetail }) => ({ title: 'Squid could not get your project from the repository', help: resultDetail || 'Check the address, then publish again.' }),
  source_needs_token: () => ({ title: 'Squid cannot read this repository', help: 'It does not exist, or it is private. Check the address, or give an access token that may read it.' }),
  source_token_refused: ({ resultDetail }) => ({ title: 'The access token does not work for this repository', help: resultDetail || 'It may have expired, or it may not read this repository. Give another one, or check the address.' }),
  unexpected_error: () => ({ title: 'Something went wrong inside Squid', help: 'This is not a fault of your app. Publish again; if it happens again, ask a Squid administrator to look in its log.' }),
  access_lost: () => ({ title: 'Whoever started this may no longer publish it', help: 'Their role, sign-in or API key ended meanwhile. Somebody who may publish can start it again.' }),
  superseded: () => ({ title: 'Somebody published this app meanwhile', help: 'Squid never publishes over the work of somebody else. Look at the version that is there now, then publish again if you still want to.' }),
  package_scripts_not_run: ({ resultDetail }) => scriptsText(resultDetail || 'the scripts in this project'),
  public_values_not_confirmed: ({ resultDetail }) => ({ title: 'Everybody could read a value that looks private', help: `${resultDetail ? `${sentence(resultDetail)} ` : ''}Publish it again, and Squid asks about each of them.` }),
  steps_changed_by_hand: (setup) => stepsText(stepsThatEnded(setup) ?? []),
  release_without_settings: ({ version, resultDetail }) => ({ title: 'This version cannot get what you chose', help: `${version ? `Version ${version}` : 'It'} was published before ${WITHOUT[resultDetail ?? ''] ?? 'with other settings'}, and stays as it was. Publish a new version.` }),
  expired: () => ({ title: 'It waited too long', help: 'It did not get to publish within a day. Publish again.' }),
  interrupted: () => ({ title: 'Squid was interrupted too often', help: 'Publish again.' }),
  app_deleted: () => ({ title: 'The app is no longer there', help: 'It was deleted while it was being published.' }),
}

/** Which port Squid changed, from what was expected at first to what it uses now; null when it changed none. */
export function portRepairOf({ repairs }: AppSetup) {
  const ports = (repairs ?? []).filter((repair) => repair.changed === 'container_port')

  return ports.length === 0 ? null : { from: ports[0].from, to: ports[ports.length - 1].to }
}

/** Why a publish ended without being online; null while it goes on, and when it worked. */
export function endOfSetup(setup: AppSetup): ProblemText | null {
  if (setup.status === 'Cancelled') return { title: 'Publishing was stopped', help: 'Publish again when you are ready.' }
  if (setup.status !== 'Failed') return null

  const end = ENDS[setup.resultCode ?? '']?.(setup)
  if (end) return end

  // It was to be published again, and then could not be: the reason is still that of the publish before.
  if (setup.resultCode && setup.repairs?.length) return describeProblem({ code: setup.resultCode, detail: setup.resultDetail, version: setup.version })

  // A newer server has more reasons than this page knows words for. Its own are shown when they are words, not a value for the page.
  const said = setup.resultDetail && /\s/.test(setup.resultDetail) ? sentence(setup.resultDetail) : ''

  return { title: 'Publishing did not finish', help: [said, whoHelps(setup.help)].filter(Boolean).join(' ') || 'Publish again.' }
}
