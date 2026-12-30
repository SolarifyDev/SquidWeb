import type { StatusTone } from 'components/listPage/ListPage'
import type { AppDetail, AppDto, AppProblem, AppStatus, AppVersionOrigin } from 'pages/apis/apps'
import type { PackageFacts, PackagePart, BuildDescription, RecipeRecommendations } from 'pages/apis/builtInPackages'
import { isFixedInSettings } from './help'
import { namedIn, type NamedVariable } from './variables'
import type { ServerTaskActivityNodeDto, ServerTaskDetailsDto } from 'pages/apis/serverTask'

/** Why nobody can upload a new version of this app here, for somebody who could publish it. */
export function uploadRefusalOf(app: Pick<AppDetail, 'name' | 'uploadRefusal'>) {
  if (!app.uploadRefusal) return null

  const reason = app.uploadRefusal === 'used_elsewhere' ? `the package of ${app.name} is also used elsewhere` : `${app.name} has no single package of its own`

  return `You cannot upload a new version here, because ${reason}. Ask a space owner, or anybody who may edit packages in this space.`
}

export const PUBLISH_PERMISSIONS = ['FeedView', 'FeedEdit', 'MachineView', 'ProjectCreate', 'ProcessEdit', 'ReleaseCreate', 'ReleaseEdit', 'DeploymentCreate']

export const STATUS: Record<AppStatus, { tone: StatusTone; label: string }> = {
  Online: { tone: 'success', label: 'Online' },
  Publishing: { tone: 'info', label: 'Publishing' },
  NeedsAttention: { tone: 'warning', label: 'Needs attention' },
  NotOnline: { tone: 'danger', label: 'Not online yet' },
}

export interface ProblemText {
  title: string
  help: string
  /** Changing the port or the health check page is what fixes it. */
  fixInSettings?: boolean
  /** Somebody has to act on the project's tasks. */
  fixInTasks?: boolean
}

type ProblemWriter = (detail: string | null, kind?: string) => ProblemText

/** The kind of an app whose Dockerfile Squid wrote, so the person has none to look at. */
const BUILT_BY_SQUID = 'build'

export const PROBLEMS: Record<string, ProblemWriter> = {
  no_docker: () => ({ title: 'The server has no Docker', help: 'Apps run in Docker. Install it on the server, then publish again.' }),
  docker_unreachable: () => ({ title: 'Docker on the server is not answering', help: 'Start Docker, or allow the account Squid uses there to use it, then publish again.' }),
  build_failed: (nodeVersion, kind) => ({
    title: 'Your app could not be built',
    help: `${nodeVersion ? `It was built with Node ${nodeVersion}, but the project asks for another version. ` : ''}The technical log shows the ${kind === BUILT_BY_SQUID ? 'step' : 'line in your Dockerfile'} that failed. Fix it and publish a new version.`,
  }),
  agent_too_old: () => ({ title: 'The Squid agent on the server is too old for this project', help: 'The project holds scripts that Squid Apps does not run, and this agent cannot leave them out. The new version was not started. Update the agent, then publish again.' }),
  build_too_long: (minutes) => ({ title: 'Building your app took too long', help: `Squid gave up${minutes ? ` after ${minutes} minutes` : ''}. The technical log shows how far it got. Make the build shorter or use a faster server, then publish again.` }),
  server_too_small: (detail) => ({
    title: detail === 'memory' ? 'The server has too little free memory to build your app' : detail === 'disk' ? 'The server has too little free disk space to build your app' : 'The server is too small to build your app',
    help: detail === 'disk' ? 'Free some disk space on it, then publish again.' : 'Stop something else on it or use a larger server, then publish again.',
  }),
  exited_at_start: (detail) => ({ title: 'Your app stopped right after it started', help: `${detail && detail !== '0' ? `It ended with exit code ${detail}. ` : ''}The end of the technical log shows what it said before it stopped.` }),
  restart_loop: (detail) => ({ title: 'Your app keeps stopping and starting again', help: `${detail && detail !== '0' ? `It ended with exit code ${detail}. ` : ''}Often it needs something it does not have, such as a database or a variable. The end of the technical log shows what it said before it stopped.` }),
  out_of_memory: () => ({ title: 'Your app ran out of memory', help: 'The server stopped it because it used more memory than it may. Let it use less, or free memory on the server, then publish again.' }),
  port_mismatch: (detail) => ({ title: 'Your app started, but on a different port than expected', help: `Your app is listening on port ${detail ?? 'another one'}. Set that port and publish again.`, fixInSettings: true }),
  localhost_only: () => ({ title: 'Your app only accepts connections from inside itself', help: 'It listens on localhost (127.0.0.1). Make it listen on 0.0.0.0, then publish a new version.' }),
  error_status: (detail) => ({ title: `Your app answered with an error${detail ? ` (${detail})` : ''}`, help: 'Squid opens one page to check the app. If it has no page there, choose another one, such as /health.', fixInSettings: true }),
  no_answer: () => ({ title: 'Your app started, but did not answer', help: 'Squid waited a minute. Check that the port is right and that the app finishes starting.', fixInSettings: true }),
  port_taken: (detail) => ({ title: `Port ${detail ?? ''} on the server is already used`.replace('  ', ' '), help: 'Something else on the server is using it. Stop that, then publish again.' }),
  server_unreachable: () => ({ title: 'Squid cannot reach the server', help: 'Your app may still be running. Check that the server is on and connected.' }),
  waiting: () => ({ title: 'Publishing is waiting for someone', help: 'Somebody has to let it continue, or stop it. Until then no other version of this app can be published.', fixInTasks: true }),
  cancelled: () => ({ title: 'Publishing was stopped', help: 'Publish again when you are ready.' }),
  superseded: (detail) => ({ title: `${detail ? `Version ${detail}` : 'A newer version'} went online first`, help: 'This one waited meanwhile, so Squid left it out and nothing of it was started. Publish it again if you want to go back to it.' }),
  timed_out: () => ({ title: 'Publishing took too long', help: 'Publish again; if it keeps happening, the technical log shows where it waits.' }),
}

const titleOfPart = (title: string, part: string) => (title.startsWith('Your app ') ? `The part ${part} ${title.slice('Your app '.length)}` : `${title}, because of the part ${part}`)

export function describeProblem(problem: AppProblem, kind?: string): ProblemText {
  const written = PROBLEMS[problem.code]?.(problem.detail ?? null, kind) ?? { title: 'Publishing did not finish', help: 'The technical log shows what happened.' }
  const text = problem.part ? { ...written, title: titleOfPart(written.title, problem.part) } : written

  return problem.help ? { ...text, fixInSettings: isFixedInSettings(problem.help) } : text
}

/** What to say about scripts in a project that are meant to run on the server itself. */
export function scriptsText(files: string): ProblemText {
  return {
    title: `Squid Apps does not run ${files}`,
    help: 'It never runs scripts on the server itself. Work your app needs before it starts, such as updating its database, can go into the start command of your Dockerfile.',
  }
}

/** What to say when a new version would replace steps that somebody changed. */
export function stepsText(names: string[]): ProblemText {
  if (names.length === 0) return { title: 'The steps Squid made for this app are gone', help: 'Without them this version cannot go online.' }

  const [step, are] = names.length === 1 ? ['step', 'is'] : ['steps', 'are']

  return { title: `The ${step} of this app ${are} not as Squid made ${names.length === 1 ? 'it' : 'them'}: ${names.join(', ')}`, help: 'This version needs new steps, and Squid does not replace what somebody changed without asking.' }
}

/** What the app's visitors get while there is a problem. */
export function consequenceOf(app: AppDto): string {
  if (app.problem?.code === 'server_unreachable') return ''

  return app.version ? `Version ${app.version} is still online, visitors notice nothing.` : 'Nothing is online yet.'
}

export function displayAddress(address: string) {
  return address.replace(/^https?:\/\//, '')
}

export function whereItRuns(app: AppDto) {
  if (app.servers.length === 0) return app.canPublish ? 'Several servers' : 'Kubernetes'

  return app.servers.map((server) => server.name).join(', ')
}

const RELATIVE = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
const UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [['day', 86_400_000], ['hour', 3_600_000], ['minute', 60_000]]

/** Where a version came from, in words; '' when nothing is known. A kind this page does not know yet says only its commit. */
export function originOf(origin: AppVersionOrigin | null | undefined) {
  const parts = [
    origin?.kind === 'upload' && origin.uploadedBy ? `uploaded by ${origin.uploadedBy}` : '',
    origin?.kind === 'git' && origin.repository ? `from ${origin.repository.replace(/^https:\/\/|\.git$/g, '')}${origin.folder ? `, folder ${origin.folder}` : ''}` : '',
    origin?.commit ? `commit ${origin.commit.slice(0, 7)}` : '',
  ]

  return parts.filter(Boolean).join(', ')
}

export function timeAgo(value: string | null | undefined, now = Date.now()) {
  if (!value) return ''

  const elapsed = new Date(value).getTime() - now

  if (Number.isNaN(elapsed)) return ''
  if (Math.abs(elapsed) > 30 * 86_400_000) return new Date(value).toLocaleDateString()

  const unit = UNITS.find(([, size]) => Math.abs(elapsed) >= size)

  return unit ? RELATIVE.format(Math.round(elapsed / unit[1]), unit[0]) : 'just now'
}

// ── What was dropped ─────────────────────────────────────────────────────────

/** A package id the server takes, from a file or folder name: letters, digits, dots, dashes and underscores. */
export function packageIdFrom(name: string) {
  const id = name.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '').slice(0, 60)

  return id || 'app'
}

/** The first of `app`, `app-2`, `app-3`… no package has yet: a new app must never become a new version of somebody else's package. */
export function freePackageId(wanted: string, taken: string[]) {
  const used = new Set(taken.map((id) => id.toLowerCase()))
  let candidate = wanted

  for (let n = 2; used.has(candidate); n++) candidate = `${wanted}-${n}`

  return candidate
}

export interface Finding {
  kind: 'dockerfile' | 'build' | 'static-site' | 'git'
  title: string
  detail: string
  /** The port its package declares; null when it declares none and the person has to say it. */
  port: number | null
  needsPort: boolean
  healthPath: string
  /** The variables its files name; null when it takes none, as a website, of which nothing runs. */
  variables: NamedVariable[] | null
  /** Set when Squid builds it. */
  build?: BuildDescription
  /** The project's `.dockerignore`, which a build by Squid does not use. */
  ignoresIgnoreFile?: boolean
  /** The programs it runs as, when there are several. */
  parts?: PackagePart[]
  /** What it is when it is published as one program; absent when it cannot be. */
  asOne?: Finding
}

/** Nothing is known of a repository before it is published. */
export const findingOfRepository = (address: string): Finding => ({ kind: 'git', title: 'A public Git repository', detail: address, port: null, needsPort: false, healthPath: '', variables: [] })

function declaredPort(facts: PackageFacts | null | undefined) {
  const port = Number(facts?.values['squid.run.port'] ?? facts?.values['dockerfile.expose.port'])

  return Number.isInteger(port) && port > 0 ? port : null
}

const PUBLISHABLE = ['dockerfile', 'build', 'static-site']

const BUILT: Record<string, string> = { node: 'A Node app without a Dockerfile', static: 'A website that has to be built' }

const bestOf = (recommendations: RecipeRecommendations) => recommendations.selection.candidates.find((candidate) => PUBLISHABLE.includes(candidate.kind))

const ABOUT_THE_PACKAGE = /^The input 'package' is missing or invalid: /

/** The reason alone: that the package is an input is the server's own view of it. */
function reasonOf(problem: string) {
  if (!ABOUT_THE_PACKAGE.test(problem)) return problem

  const reason = problem.replace(ABOUT_THE_PACKAGE, '')
  const startsWithAFile = /^\S+\.\w/.test(reason)

  return `${startsWithAFile ? reason : reason.charAt(0).toUpperCase() + reason.slice(1)}${/[.!?]$/.test(reason) ? '' : '.'}`
}

/** Why the server would refuse the package as it is, or null. A port that is not declared is no reason: the person is asked for it. */
export function packageProblemOf(recommendations: RecipeRecommendations): string | null {
  const best = bestOf(recommendations)

  if (!best?.problem || (best.kind === 'dockerfile' && declaredPort(recommendations.facts) === null)) return null

  return reasonOf(best.problem)
}

/** What the package is as one program, or null when it cannot be published as one. */
function findingOfOne(recommendations: RecipeRecommendations): Finding | null {
  const best = bestOf(recommendations)
  const healthPath = recommendations.facts?.values['squid.health.path'] ?? '/'

  const variables = best?.passesVariables ? namedIn(recommendations.facts, best.kind) : null

  if (packageProblemOf(recommendations)) return null

  if (best?.kind === 'dockerfile') {
    const port = declaredPort(recommendations.facts)

    return { kind: 'dockerfile', title: 'An app with a Dockerfile', detail: port ? `It listens on port ${port}` : 'It does not say which port it listens on', port, needsPort: port === null, healthPath, variables }
  }

  if (best?.kind === 'build' && best.build) {
    const { build } = best
    const detail = build.leavesOwnDockerfile ? 'Squid builds it. The Dockerfile in your project is not used.' : 'Squid builds it, your project needs no Dockerfile'

    return { kind: 'build', title: BUILT[build.kind] ?? 'A project without a Dockerfile', detail, port: null, needsPort: false, healthPath, variables: build.kind === 'static' ? null : variables, build, ignoresIgnoreFile: recommendations.facts?.findings?.some(({ key }) => key === 'build.ignore-file-not-used') }
  }

  if (best?.kind === 'static-site') return { kind: 'static-site', title: 'A ready-made website', detail: 'Its files are served as they are', port: null, needsPort: false, healthPath, variables }

  return null
}

/** A Dockerfile of its own at the top, from which the project can be published as one program. */
export const hasTopDockerfile = ({ facts, selection }: RecipeRecommendations) => facts?.values['marker.dockerfile'] === 'true' || Boolean(selection?.candidates.some(({ kind }) => kind === 'dockerfile'))

/** The project's parts, when Squid can publish it as those: each has to be built from a Dockerfile, and the project asks for no other way. */
function partsOfProject(recommendations: RecipeRecommendations) {
  const parts = recommendations.facts?.parts ?? []
  const { requestedKind } = recommendations.selection
  const canBeBuilt = hasTopDockerfile(recommendations) || parts.every(({ dockerfile }) => dockerfile)

  return parts.length > 1 && canBeBuilt && (!requestedKind || requestedKind === 'dockerfile') ? parts : null
}

/** What kind of app the package is, or null when it is none that can be published from here. */
export function findingOf(recommendations: RecipeRecommendations): Finding | null {
  const one = findingOfOne(recommendations)
  const parts = partsOfProject(recommendations)

  if (!parts) return one

  const { facts } = recommendations
  const files = [...new Set(parts.flatMap(({ source }) => source?.file ?? []))]

  return { kind: 'dockerfile', title: `An app of ${parts.length} parts`, detail: files.length === 1 ? `Read from ${files[0]}` : 'Read from the Dockerfiles in your project', port: null, needsPort: false, healthPath: facts?.values['squid.health.path'] ?? '/', variables: facts?.variables ?? [], parts, ...(one ? { asOne: one } : {}) }
}

/** The https address somebody typed, without a password, query or fragment; null when it is none. What it leads to only the server can tell. */
export function readGitAddress(text: string) {
  let url: URL
  try {
    url = new URL(text.trim())
  } catch {
    return null
  }

  return url.protocol === 'https:' && url.pathname.length > 1 ? url.origin + url.pathname.replace(/\/+$/, '') : null
}

/** The repository's name in its address, which may be that of a branch or a folder in it. */
export function nameOfRepository(address: string) {
  const path = new URL(address).pathname.split(/\/(?:-|tree|blob|src)\//)[0]
  const last = path.split('/').filter(Boolean).pop() ?? ''

  try {
    return decodeURIComponent(last).replace(/\.git$/i, '')
  } catch {
    return last
  }
}

export function portError(value: string, required: boolean) {
  const text = value.trim()

  if (!text) return required ? 'Say which port your app listens on.' : null

  return /^\d{1,5}$/.test(text) && Number(text) >= 1 && Number(text) <= 65535 ? null : 'Use a number between 1 and 65535.'
}

// ── Publishing ───────────────────────────────────────────────────────────────

export type StepState = 'done' | 'now' | 'wait' | 'failed'

export interface PublishStep {
  title: string
  detail: string
  state: StepState
}

const SEND_STEP = 'Deploy package'
const BUILD_LINE = 'Building image'
const CHECK_LINE = 'Starting the new version'

function flatten(nodes: ServerTaskActivityNodeDto[]): ServerTaskActivityNodeDto[] {
  return nodes.flatMap((node) => [node, ...flatten(node.children ?? [])])
}

export function logLines(details: ServerTaskDetailsDto | null) {
  return flatten(details?.activityLogs ?? [])
    .flatMap((node) => node.logElements ?? [])
    .sort((a, b) => a.sequenceNumber - b.sequenceNumber)
    .map((line) => ({ id: line.id, text: line.messageText, error: line.category === 'Error' || line.category === 3 }))
    // Service messages are for Squid itself.
    .filter((line) => !line.text.startsWith('##squid['))
}

/** The deployment's progress as a person sees it, read from the steps and log lines of its task. */
export function publishSteps(details: ServerTaskDetailsDto | null): PublishStep[] {
  const nodes = flatten(details?.activityLogs ?? [])
  const isLogged = (text: string) => nodes.some((node) => node.logElements?.some((line) => line.messageText.includes(text) && !line.messageText.startsWith('##squid[')))
  const state = details?.task.state
  const builds = nodes.some((node) => node.name.includes('Build and run'))
  const checking = isLogged(CHECK_LINE)
  const building = isLogged(BUILD_LINE) || nodes.some((node) => node.name.includes('Build and run') && node.status !== 'Pending' && node.status !== null)
  const running = checking || building || nodes.some((node) => node.name.includes('Serve site') && node.status !== 'Pending' && node.status !== null)
  const sent = running || nodes.some((node) => node.name.includes(SEND_STEP) && node.status === 'Success')

  const steps = [
    { title: 'Sending your project to the server', detail: '', reached: true, passed: sent },
    ...(builds ? [{ title: 'Building your app', detail: 'This can take a few minutes the first time', reached: sent, passed: checking }] : []),
    { title: 'Starting it and checking that it works', detail: 'A version that is online stays online until this one answers', reached: builds ? checking : sent, passed: false },
  ]
  const current = steps.reduce((last, step, index) => (step.reached ? index : last), 0)

  return steps.map((step, index) => ({ title: step.title, detail: step.detail, state: stateOf(step.passed || index < current, index === current, state) }))
}

function stateOf(passed: boolean, isCurrent: boolean, taskState: string | undefined): StepState {
  if (taskState === 'Success' || passed) return 'done'
  if (!isCurrent) return 'wait'

  return taskState && !['Pending', 'Executing', 'Cancelling', 'Paused'].includes(taskState) ? 'failed' : 'now'
}
