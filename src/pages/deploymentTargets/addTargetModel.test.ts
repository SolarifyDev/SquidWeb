import { describe, expect, it } from 'vitest'
import type { GenerateTentacleInstallScriptData } from 'pages/apis/machine'
import { TARGET_TYPE_CARDS, basicsProblem, canonicalTagValues, cardsByCategory, deriveCommsUrl, matchesTypeQuery, normalizeTentacleDownloads, normalizeTentacleInstallScripts, normalizeTentacleUrl, parsePort, parsePositiveId, pickTentacleRecommendedScriptTab, registerSnippet, splitKnownTags, targetDetailPath, toShellScript } from './addTargetModel'

describe('type catalogue', () => {
  it('groups every card under its category, in platform order', () => {
    expect(cardsByCategory().map((group) => [group.category, group.cards.map((card) => card.kind)])).toEqual([
      ['Kubernetes', ['kubernetes-agent', 'kubernetes-api']],
      ['OpenClaw', ['openclaw']],
      ['Linux', ['linux-tentacle', 'ssh']],
      ['Windows', ['windows-tentacle']],
    ])
  })

  it.each([
    ['', 6],
    ['kubernetes', 2],
    ['ssh', 1],
    ['windows', 1],
    ['mainframe', 0],
  ])('filter "%s" → %i cards', (query, count) => {
    expect(TARGET_TYPE_CARDS.filter((card) => matchesTypeQuery(card, query))).toHaveLength(count)
  })

  it.each([
    [42, '/Spaces-1/deployment/targets/42/settings'],
    [null, '/Spaces-1/deployment/targets'],
    [undefined, '/Spaces-1/deployment/targets'],
  ])('lands on %s → %s', (machineId, path) => {
    expect(targetDetailPath('Spaces-1', machineId)).toBe(path)
  })
})

describe('target tags', () => {
  it.each([
    [[' web ', 'WEB', 'api', ''], ['Web'], ['Web', 'api']],
    [['db', 'Db'], [], ['db']],
  ])('%o with existing %o → %o', (values, existing, expected) => {
    expect(canonicalTagValues(values, existing)).toEqual(expected)
  })

  it('splits known from new tags', () => {
    expect(splitKnownTags(['Web', 'new'], ['web'])).toEqual({ known: ['Web'], unknown: ['new'] })
  })
})

describe('input checks', () => {
  it.each([
    ['22', 22],
    ['10933.7', 10933],
    ['0', null],
    ['65536', null],
    ['abc', null],
  ])('port "%s" → %s', (text, expected) => {
    expect(parsePort(text)).toBe(expected)
  })

  it.each([
    ['5', 5],
    [undefined, null],
    ['-1', null],
  ])('id %s → %s', (value, expected) => {
    expect(parsePositiveId(value)).toBe(expected)
  })

  it.each([
    ['https://host:10933/path?x=1', { url: 'https://host:10933/' }],
    ['http://host:10933', { problem: 'Tentacle URL must start with https://' }],
    ['not a url', { problem: 'Please enter a valid Tentacle URL (e.g. https://example:10933/)' }],
  ])('tentacle url %s', (raw, expected) => {
    expect(normalizeTentacleUrl(raw)).toEqual(expected)
  })

  it.each([
    ['', 1, 1, 'Please enter a display name'],
    ['t', 0, 1, 'Please select at least one environment'],
    ['t', 1, 0, 'Please add at least one target tag'],
    ['t', 1, 1, null],
  ])('basics(%s, %i, %i) → %s', (name, envs, tags, expected) => {
    expect(basicsProblem(name, envs, tags)).toBe(expected)
  })

  it.each([
    ['https://s', 'https://c:1', 10943, 'https://c:1'],
    ['https://s', '', 10943, 'https://s:10943/'],
    ['https://s', '', 0, 'https://s/'],
    ['', '', 10943, ''],
  ])('comms url from server %s / comms %s / port %s → %s', (server, comms, port, expected) => {
    expect(deriveCommsUrl(server, comms, port)).toBe(expected)
  })
})

describe('install scripts', () => {
  const data = {
    scripts: [{ id: 'a', label: 'A', content: 'echo a' }, { id: '', label: 'blank', content: 'x' }, { id: 'b', label: 'B', content: 'echo b', isRecommended: true }],
    downloads: [{ downloadUrl: 'https://d/1', isRecommended: false }, { downloadUrl: '' }, { downloadUrl: 'https://d/2', isRecommended: true }],
  } as unknown as GenerateTentacleInstallScriptData

  it('drops empty scripts and downloads, recommended first', () => {
    expect(normalizeTentacleInstallScripts(data).map((script) => script.id)).toEqual(['b', 'a'])
    expect(normalizeTentacleDownloads(data).map((download) => download.downloadUrl)).toEqual(['https://d/2', 'https://d/1'])
    expect(pickTentacleRecommendedScriptTab(data)).toBe('b')
    expect(pickTentacleRecommendedScriptTab(null)).toBe('')
  })

  it.each([
    ['bash', 'a \\\nb'],
    ['powershell', 'a `\nb'],
  ] as const)('%s line continuations', (shell, expected) => {
    expect(toShellScript('a \\\nb', shell)).toBe(expected)
  })

  it.each([
    ['# Step 1: download\nx\n# Step 2: register\ny', '# Step 2: register\ny'],
    ['register only', 'register only'],
  ])('register snippet of %j', (script, expected) => {
    expect(registerSnippet(script)).toBe(expected)
  })
})
