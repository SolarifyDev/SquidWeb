import { vi } from 'vitest'

/** One upload as the fake XMLHttpRequest saw it. */
export interface SentUpload {
  method: string
  url: string
  headers: Record<string, string>
  withCredentials: boolean
  body: unknown
}

export interface FakeUploadAnswer {
  status: number
  body?: unknown
  /** Fail as a network error instead of answering. */
  networkError?: boolean
}

/** Test helper: replaces XMLHttpRequest, records each upload, reports progress halfway and at the end, then gives the answer. */
export function fakeUploadXhr(answer: FakeUploadAnswer) {
  const sent: SentUpload[] = []

  class FakeXhr {
    status = 0
    responseText = ''
    withCredentials = false
    upload: { onprogress: ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null }
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    onabort: (() => void) | null = null
    private request: SentUpload = { method: '', url: '', headers: {}, withCredentials: false, body: null }

    open(method: string, url: string) {
      this.request = { ...this.request, method, url }
    }

    setRequestHeader(name: string, value: string) {
      this.request.headers[name] = value
    }

    send(body: unknown) {
      sent.push({ ...this.request, withCredentials: this.withCredentials, body })

      setTimeout(() => {
        if (answer.networkError) return this.onerror?.()

        this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 2 })
        this.upload.onprogress?.({ lengthComputable: true, loaded: 2, total: 2 })
        this.status = answer.status
        this.responseText = answer.body === undefined ? '' : JSON.stringify(answer.body)
        this.onload?.()
      }, 0)
    }
  }

  vi.stubGlobal('XMLHttpRequest', FakeXhr)

  return { sent }
}

/** A ticket as Squid writes it (`squ1.<base64url payload>.<signature>`), for the file given. */
export function ticketFor(payload: Record<string, unknown>): string {
  const json = JSON.stringify({ v: 1, jti: 'abc', sub: 7, key: 12, org: 1, sp: 1, ...payload })
  const base64Url = btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

  return `squ1.${base64Url}.c2lnbmF0dXJl`
}
