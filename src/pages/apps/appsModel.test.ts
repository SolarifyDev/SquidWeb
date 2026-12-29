import { describe, expect, it } from 'vitest'
import type { AppDto } from 'pages/apis/apps'
import type { RecipeRecommendations } from 'pages/apis/builtInPackages'
import type { ServerTaskActivityNodeDto, ServerTaskDetailsDto } from 'pages/apis/serverTask'
import { consequenceOf, describeProblem, findingOf, freePackageId, logLines, nameOfRepository, originOf, packageIdFrom, packageProblemOf, portError, publishSteps, readGitAddress, timeAgo, whereItRuns } from './appsModel'

const app = (over: Partial<AppDto> = {}): AppDto => ({ projectId: 7, name: 'Shop', slug: 'shop', packageId: 'shop', kind: 'dockerfile', status: 'Online', version: '1.0.1', servers: [{ id: 1, name: 'web-1' }], canPublish: true, ...over })

const recommendations = (kinds: string[], values: Record<string, string> = {}) => ({ selection: { candidates: kinds.map((kind) => ({ kind, score: 80, reasons: [] })) }, facts: { values } }) as unknown as RecipeRecommendations

let nextId = 1
const line = (text: string, category: 'Info' | 'Error' = 'Info') => ({ id: nextId, sequenceNumber: nextId++, category, messageText: text, detail: null, source: null, occurredAt: '' })
const node = (name: string, status: ServerTaskActivityNodeDto['status'], lines: ReturnType<typeof line>[] = []) => ({ id: nextId++, parentId: null, name, nodeType: 'Step', status, startedAt: '', endedAt: null, sortOrder: 0, logElements: lines, children: [] }) as ServerTaskActivityNodeDto
const task = (state: string, ...nodes: ServerTaskActivityNodeDto[]) => ({ task: { state }, activityLogs: nodes }) as unknown as ServerTaskDetailsDto

describe('problems in plain words', () => {
  it.each([
    ['port_mismatch', '3000', /port 3000/, true],
    ['error_status', '404', /error \(404\)/, true],
    ['no_answer', null, /did not answer/, true],
    ['server_too_small', 'memory', /too little free memory.*Stop something else/, undefined],
    ['server_too_small', 'disk', /too little free disk space.*Free some disk space/, undefined],
    ['server_too_small', null, /too small to build/, undefined],
    ['build_failed', null, /could not be built The technical log shows the line in your Dockerfile/, undefined],
    ['agent_too_old', null, /agent on the server is too old.*Update the agent, then publish again\./, undefined],
    ['build_too_long', '20', /took too long Squid gave up after 20 minutes\./, undefined],
    ['build_too_long', null, /took too long Squid gave up\. The technical log/, undefined],
    ['exited_at_start', '1', /exit code 1/, undefined],
    ['restart_loop', '137', /exit code 137/, undefined],
    ['restart_loop', null, /starting again Often it needs something it does not have, such as a database or a variable. The end of the technical log/, undefined],
    ['out_of_memory', null, /memory/, undefined],
    ['port_taken', '8080', /Port 8080 on the server/, undefined],
    ['superseded', '1.0.1', /^Version 1\.0\.1 went online first .*Publish it again if you want to go back to it\./, undefined],
    ['superseded', null, /^A newer version went online first/, undefined],
    ['something_newer', null, /did not finish/, undefined],
  ])('%s', (code, detail, expected, fixInSettings) => {
    const text = describeProblem({ code, detail })

    expect(`${text.title} ${text.help}`).toMatch(expected)
    expect(text.fixInSettings).toBe(fixInSettings)
  })

  it.each([
    ['dockerfile', null, 'The technical log shows the line in your Dockerfile that failed. Fix it and publish a new version.'],
    ['build', null, 'The technical log shows the step that failed. Fix it and publish a new version.'],
    ['build', '22', 'It was built with Node 22, but the project asks for another version. The technical log shows the step that failed. Fix it and publish a new version.'],
  ])('build_failed_OfKind_%s_WithDetail_%s_PointsAtWhatThePersonHas', (kind, detail, help) => expect(describeProblem({ code: 'build_failed', detail }, kind).help).toBe(help))

  it('saysWhatVisitorsGet_ExceptWhenTheServerCannotBeAsked', () => {
    expect(consequenceOf(app())).toBe('Version 1.0.1 is still online, visitors notice nothing.')
    expect(consequenceOf(app({ version: null }))).toBe('Nothing is online yet.')
    expect(consequenceOf(app({ problem: { code: 'server_unreachable' } }))).toBe('')
  })
})

describe('what was dropped', () => {
  it.each([['My Shop (final)', 'my-shop-final'], ['..Site_2', 'site_2'], ['商店', 'app']])('packageIdFrom %s', (name, id) => expect(packageIdFrom(name)).toBe(id))

  it('freePackageId_NeverTakesAnExistingPackage_WhateverItsCase', () => {
    expect(freePackageId('shop', ['shopping'])).toBe('shop')
    expect(freePackageId('shop', ['Shop', 'shop-2'])).toBe('shop-3')
  })

  it('findingOf_ReadsThePort_AndSquidYamlWinsOverExpose', () => {
    expect(findingOf(recommendations(['dockerfile'], { 'dockerfile.expose.port': '3000' }))).toMatchObject({ kind: 'dockerfile', port: 3000, needsPort: false, healthPath: '/' })
    expect(findingOf(recommendations(['dockerfile'], { 'dockerfile.expose.port': '3000', 'squid.run.port': '8080', 'squid.health.path': '/ok' }))).toMatchObject({ port: 8080, healthPath: '/ok' })
    expect(findingOf(recommendations(['dockerfile']))).toMatchObject({ port: null, needsPort: true })
    expect(findingOf(recommendations(['static-site', 'dockerfile']))).toMatchObject({ kind: 'static-site', needsPort: false })
    expect(findingOf(recommendations(['kubernetes-containers']))).toBeNull()
  })

  it.each([
    ['static-site', {}, 'Build it first.', 'Build it first.'],
    ['static-site', {}, undefined, null],
    ['dockerfile', { 'dockerfile.expose.port': '3000' }, 'squid.yaml asks for something else.', 'squid.yaml asks for something else.'],
    ['dockerfile', {}, 'The Dockerfile has no EXPOSE.', null],
  ])('packageProblemOf %s %j: %s', (kind, values, problem, expected) => {
    const read = recommendations([kind], values as Record<string, string>)
    read.selection.candidates[0].problem = problem

    expect(packageProblemOf(read)).toBe(expected)
    expect(findingOf(read) === null).toBe(expected !== null)
  })

  it.each([['', true, false], ['', false, true], ['0', false, false], ['65536', false, false], ['80a', false, false], [' 8080 ', true, true]])('portError %j required=%s', (value, required, ok) => expect(portError(value, required) === null).toBe(ok))
})

describe('publishing steps', () => {
  const states = (details: ServerTaskDetailsDto | null) => publishSteps(details).map((step) => step.state)

  it('goForward_AsTheTaskDoes', () => {
    expect(states(null)).toEqual(['now', 'wait'])
    expect(states(task('Pending', node('Step 1: Deploy package', 'Running'), node('Step 2: Build and run', 'Pending')))).toEqual(['now', 'wait', 'wait'])
    expect(states(task('Executing', node('Step 1: Deploy package', 'Success'), node('Step 2: Build and run', 'Running', [line('Building image shop:1')])))).toEqual(['done', 'now', 'wait'])
    expect(states(task('Executing', node('Step 2: Build and run', 'Running', [line('Building image shop:1'), line('Starting the new version on a temporary port')])))).toEqual(['done', 'done', 'now'])
    expect(states(task('Executing', node('Step 2: Build and run', 'Running', [line("##squid[note 'Starting the new version']")])))).toEqual(['done', 'now', 'wait'])
    expect(states(task('Success', node('Step 2: Build and run', 'Success')))).toEqual(['done', 'done', 'done'])
  })

  it('aFailure_IsMarkedOnTheStepItHappenedIn', () => {
    expect(states(task('Failed', node('Step 1: Deploy package', 'Success'), node('Step 2: Build and run', 'Failed', [line('Building image shop:1')])))).toEqual(['done', 'failed', 'wait'])
  })

  it('sayingWhatWasLeftOut_IsNotForTheStepsOnTheServer_WhichDoNotKnowHowTheProjectCame', () => {
    expect(publishSteps(task('Executing', node('Step 1: Deploy package', 'Running')))[0]).toEqual({ title: 'Sending your project to the server', detail: '', state: 'now' })
  })

  it('aReadyMadeSite_HasNoBuildStep', () => {
    expect(publishSteps(task('Executing', node('Step 2: Serve site', 'Running'))).map((step) => step.title)).toEqual(['Sending your project to the server', 'Starting it and checking that it works'])
  })

  it('theLog_IsInOrder_WithoutServiceMessages', () => {
    const second = line('second', 'Error')
    const first = { ...line('first'), sequenceNumber: 0 }

    expect(logLines(task('Executing', node('a', 'Running', [second, line("##squid[setVariable name='x']"), first])))).toMatchObject([{ text: 'first', error: false }, { text: 'second', error: true }])
  })
})

it.each([
  [undefined, ''],
  [{ kind: 'upload' }, ''],
  [{ kind: 'upload', uploadedBy: 'Amy' }, 'uploaded by Amy'],
  [{ kind: 'upload', uploadedBy: 'Amy', commit: '0123456789abcdef' }, 'uploaded by Amy, commit 0123456'],
  [{ kind: 'something new', uploadedBy: 'Amy', commit: '0123456789abcdef' }, 'commit 0123456'],
])('originOf %o', (origin, words) => {
  expect(originOf(origin)).toBe(words)
})

it('timeAgo', () => {
  const now = Date.parse('2026-12-22T12:00:00Z')

  expect(timeAgo('2026-12-22T11:59:40Z', now)).toBe('just now')
  expect(timeAgo('2026-12-22T09:00:00Z', now)).toBe('3 hours ago')
  expect(timeAgo('2026-12-21T09:00:00Z', now)).toBe('yesterday')
  expect(timeAgo(null, now)).toBe('')
})

it('whereItRuns', () => {
  expect(whereItRuns(app())).toBe('web-1')
  expect(whereItRuns(app({ servers: [] }))).toBe('Several servers')
  expect(whereItRuns(app({ servers: [], canPublish: false }))).toBe('Kubernetes')
})

describe('the address of a repository', () => {
  it.each([
    [' https://github.com/acme/shop ', 'https://github.com/acme/shop', 'shop'],
    ['https://github.com/acme/shop.git/', 'https://github.com/acme/shop.git', 'shop'],
    ['https://me:pass@git.acme.io/team/sub/shop?a=b#c', 'https://git.acme.io/team/sub/shop', 'shop'],
    ['https://gitlab.com/group/sub/shop/-/tree/feature/x/web', 'https://gitlab.com/group/sub/shop/-/tree/feature/x/web', 'shop'],
    ['https://gitee.com/acme/shop/blob/master/index.html', 'https://gitee.com/acme/shop/blob/master/index.html', 'shop'],
    ['https://bitbucket.org/acme/shop/src/main/web', 'https://bitbucket.org/acme/shop/src/main/web', 'shop'],
    ['https://git.acme.io:8443/a/%E5%95%86%E5%BA%97', 'https://git.acme.io:8443/a/%E5%95%86%E5%BA%97', '商店'],
    ['https://git.acme.io/a/50%', 'https://git.acme.io/a/50%', '50%'],
  ])('isReadWithoutWhatDoesNotBelong_AndGivesTheName: %s', (typed, address, name) => {
    expect(readGitAddress(typed)).toBe(address)
    expect(nameOfRepository(address)).toBe(name)
  })

  it.each(['', 'shop', 'http://github.com/a/b', 'git@github.com:a/b.git', 'ssh://git@github.com/a/b', 'https://github.com', 'https://github.com/', 'javascript:alert(1)'])('isNone: %s', (typed) => {
    expect(readGitAddress(typed)).toBeNull()
  })

  it.each([
    [{ kind: 'git', repository: 'https://github.com/acme/shop.git', reference: 'main', folder: 'web', commit: '0123456789' }, 'from github.com/acme/shop, folder web, commit 0123456'],
    [{ kind: 'git', repository: 'https://github.com/acme/shop' }, 'from github.com/acme/shop'],
    [{ kind: 'upload', repository: 'https://github.com/acme/shop' }, ''],
  ])('isShownWithAVersion', (origin, shown) => {
    expect(originOf(origin)).toBe(shown)
  })
})
