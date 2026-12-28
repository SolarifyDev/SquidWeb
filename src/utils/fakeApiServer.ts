import { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios'
import { axiosInstance } from 'utils/request'

/** One request as the server saw it: method, path, query string and parsed body. */
export interface SentRequest {
  method: string
  url: string
  params?: Record<string, unknown>
  data?: unknown
}

/** One answer the fake server gives: the HTTP status and the body (the `{ code, msg, data }` envelope, usually). */
export interface FakeAnswer {
  status: number
  body?: unknown
  headers?: Record<string, string>
}

export const envelope = (data: unknown, code = 200, msg: string | null = null) => ({ code, msg, data })

function parseBody(data: unknown) {
  if (typeof data !== 'string' || !data) return data

  try {
    return JSON.parse(data)
  } catch {
    return data
  }
}

/**
 * Test helper: answers every request of the shared axios instance (the whole request.ts pipeline still runs), records what was sent,
 * and replies with the given answers in order (the last one repeats). A non-2xx answer rejects the way axios does for a real server.
 */
export function fakeApiServer(...answers: FakeAnswer[]) {
  const sent: SentRequest[] = []
  const original = axiosInstance.defaults.adapter

  // No space id from an earlier test may leak into the bodies under test.
  window.localStorage?.removeItem?.('CURRENT_SPACE_ID')

  axiosInstance.defaults.adapter = (async (config: InternalAxiosRequestConfig) => {
    sent.push({ method: String(config.method).toUpperCase(), url: String(config.url), params: config.params, data: parseBody(config.data) })

    const { status, body, headers } = answers[Math.min(sent.length - 1, answers.length - 1)] ?? { status: 200, body: envelope(null) }
    const response = { data: body, status, statusText: String(status), headers: headers ?? {}, config }

    if (status >= 200 && status < 300) return response

    throw new AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_REQUEST', config, null, response)
  }) as AxiosAdapter

  return { sent, restore: () => { axiosInstance.defaults.adapter = original } }
}
