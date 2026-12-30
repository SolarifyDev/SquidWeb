import type { AxiosRequestConfig, InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

type Request = typeof import('./request')

let request: Request
let sent: string[]
let answers: Array<() => void>

const nameOf = ({ method, url, params }: AxiosRequestConfig) => [String(method).toUpperCase(), url, params && new URLSearchParams(params).toString()].filter(Boolean).join(' ')

/** Every request waits for its turn in `answers`; its data is its place in the order of requests. */
function holdRequests() {
  sent = []
  answers = []
  request.axiosInstance.defaults.adapter = (config: InternalAxiosRequestConfig) => {
    const place = sent.push(nameOf(config))
    return new Promise((resolve, reject) => {
      answers.push(() => (String(config.url).includes('fails') ? reject(Object.assign(new Error('timeout'), { config })) : resolve({ data: { code: 200, msg: null, data: place }, status: 200, statusText: 'OK', headers: {}, config })))
    })
  }
}

const requestsToLeave = () => new Promise((resolve) => setTimeout(resolve))

async function answerAll() {
  await requestsToLeave()
  answers.splice(0).forEach((answer) => answer())
}

async function read(url: string, params?: Record<string, unknown>) {
  const answer = request.apiV2.get<number>(url, { params })
  await answerAll()
  return answer
}

beforeEach(async () => {
  vi.stubEnv('MODE', 'production')
  vi.resetModules()
  request = await import('./request')
  holdRequests()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

it.each(['/v2/projects', '/v2/project-groups', '/v2/environments', '/v2/lifecycles', '/v2/channels', '/v2/spaces', '/v2/users/me/permissions'])('asks the server once for %s while pages move from one to the next', async (url) => {
  expect(await read(url, { take: 500 })).toBe(1)
  expect(await read(url, { take: 500 })).toBe(1)
  expect(await read(url, { take: 100 })).toBe(2)
})

it('asks again once a shared list is older than 20 seconds', async () => {
  const start = Date.now()
  expect(await read('/v2/environments')).toBe(1)

  vi.spyOn(Date, 'now').mockReturnValue(start + 21_000)
  expect(await read('/v2/environments')).toBe(2)
})

it('asks again for anything that is not a shared list', async () => {
  expect(await read('/v2/deployments/7')).toBe(1)
  expect(await read('/v2/deployments/7')).toBe(2)
})

it('joins a read that is already on its way', async () => {
  const both = Promise.all([request.apiV2.get('/v2/deployments/7'), request.apiV2.get('/v2/deployments/7')])
  await answerAll()

  expect(await both).toEqual([1, 1])
})

it('does not join a read that differs only in the query of its address', async () => {
  const both = Promise.all([request.apiV2.get('/v2/notes?package=a'), request.apiV2.get('/v2/notes?package=b')])
  await answerAll()

  expect(await both).toEqual([1, 2])
})

it.each([
  ['a write', () => request.apiV2.post('/v2/environments', {})],
  ['a write through the axios instance', () => request.axiosInstance.request({ method: 'POST', url: '/octopus-import' })],
  ['a write that failed, which may still have reached the server', () => request.apiV2.delete('/v2/fails')],
])('reads again after %s', async (_, write) => {
  expect(await read('/v2/environments')).toBe(1)

  const written = write().catch(() => null)
  await answerAll()
  await written

  expect(await read('/v2/environments')).toBe(3)
})

it('does not keep or join a read that started before a write', async () => {
  const early = request.apiV2.get('/v2/environments')
  await requestsToLeave()
  const [answerEarly] = answers.splice(0)

  const written = request.apiV2.post('/v2/environments', {})
  await answerAll()
  await written

  const late = request.apiV2.get('/v2/environments')
  await requestsToLeave()
  answerEarly()
  expect(await early).toBe(1)
  await answerAll()

  expect(await late).toBe(3)
  expect(await read('/v2/environments')).toBe(3)
})
