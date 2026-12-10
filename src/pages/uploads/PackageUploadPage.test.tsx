import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { fakeUploadXhr, ticketFor, type FakeUploadAnswer } from './fakeUploadXhr'
import PackageUploadPage from '.'

// The person signed in on this browser, as utils/auth reads it (the test environment has no localStorage).
const session = vi.hoisted(() => ({ userId: null as number | null }))

vi.mock('utils/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('utils/auth')>()
  return {
    ...actual,
    isAuthenticated: () => session.userId != null,
    getAuthToken: () => (session.userId == null ? null : `session-of-${session.userId}`),
    getAuthUser: () => (session.userId == null ? null : { id: session.userId, userName: `user${session.userId}`, displayName: `User ${session.userId}` }),
    clearAuthSession: () => { session.userId = null },
  }
})

// SHA-256 of the three bytes "abc".
const ABC_SHA = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
const MINUTE = 60_000

const ticket = (overrides: Record<string, unknown> = {}) => ticketFor({ pkg: 'Acme.Web', ver: '1.2.3', size: 3, sha: ABC_SHA, exp: Math.floor((Date.now() + 10 * MINUTE) / 1000), ...overrides })

const stored = { code: 200, msg: null, data: { package: { packageId: 'Acme.Web', version: '1.2.3', sizeBytes: 3, sha256: ABC_SHA }, deduplicated: false } }

// A page-mode ticket for an AI tool without a shell: no size or SHA-256, its mode and the largest file it takes instead.
const pageTicket = (overrides: Record<string, unknown> = {}) => ticketFor({ pkg: 'Acme.Web', ver: null, size: 0, sha: null, mode: 'Page', max: 2 * 1024 * 1024 * 1024, exp: Math.floor((Date.now() + 10 * MINUTE) / 1000), ...overrides })
const refused = (status: number, msg: string, errorKind: string): FakeUploadAnswer => ({ status, body: { code: status, msg, errorKind } })

function SignInProbe() {
  const location = useLocation()
  return <div>Sign-in page {location.search}</div>
}

// Signs a person in on this browser (the ticket's owner is user 7).
function signIn(userId: number) {
  session.userId = userId
}

function renderPage(forTicket: string) {
  return render(
    <MemoryRouter initialEntries={[`/uploads/${forTicket}`]}>
      <Routes>
        <Route path="/uploads/:ticket" element={<PackageUploadPage />} />
        <Route path="/users/sign-in" element={<SignInProbe />} />
      </Routes>
    </MemoryRouter>,
  )
}

const fileInput = () => document.getElementById('package-upload-file') as HTMLInputElement

function choose(content: string, name = 'site.zip') {
  fireEvent.change(fileInput(), { target: { files: [new File([content], name)] } })
}

describe('package upload page', () => {
  let consoleCalls: { mock: { calls: unknown[][] } }[] = []

  beforeEach(() => {
    consoleCalls = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => vi.spyOn(console, method))
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    session.userId = null
    document.body.innerHTML = ''
  })

  function expectTicketNotLogged(value: string) {
    const logged = consoleCalls.flatMap((spy) => spy.mock.calls).map((args) => args.map(String).join(' ')).join('\n')

    expect(logged).not.toContain(value)
    expect(logged).not.toContain(value.split('.')[2])
  }

  it('shows the file the link is for: package, version, size, SHA-256 and time left', () => {
    renderPage(ticket())

    expect(screen.getByTestId('upload-package')).toHaveTextContent('Acme.Web 1.2.3')
    expect(screen.getByTestId('upload-size')).toHaveTextContent('3 B (3 bytes)')
    expect(screen.getByTestId('upload-sha256')).toHaveTextContent(ABC_SHA)
    expect(screen.getByTestId('upload-countdown').textContent).toMatch(/^(9m|10m)/)
    expect(screen.getByRole('button', { name: 'Choose file' })).toBeInTheDocument()
  })

  it('uploads the checked file with progress and tells the person to return to their AI tool', async () => {
    const value = ticket()
    const { sent } = fakeUploadXhr({ status: 200, body: stored })
    renderPage(value)

    choose('abc')

    expect(await screen.findByText('Uploaded Acme.Web 1.2.3 — return to your AI tool.')).toBeInTheDocument()
    expect(sent).toHaveLength(1)
    expect(sent[0].url).toBe(`${window.location.origin}/api/v2/package-uploads/${value}`)
    expect(sent[0].headers).toEqual({ 'Content-Type': 'application/octet-stream' })
    expect((sent[0].body as File).name).toBe('site.zip')
    expect(fileInput()).toBeNull()
    expectTicketNotLogged(value)
  })

  it('shows the progress while the file is sent', async () => {
    let finish: () => void = () => {}
    vi.stubGlobal('XMLHttpRequest', class {
      status = 200
      responseText = JSON.stringify(stored)
      withCredentials = false
      upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null }
      onload: (() => void) | null = null
      open() {}
      setRequestHeader() {}
      send() {
        setTimeout(() => this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 4 }), 0)
        finish = () => this.onload?.()
      }
    })
    renderPage(ticket())

    choose('abc')

    await waitFor(() => expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25'))
    expect(screen.getByText('Uploading site.zip')).toBeInTheDocument()

    finish()

    expect(await screen.findByText(/return to your AI tool/)).toBeInTheDocument()
  })

  it.each([
    ['of another size', 'abcd', /This file is 4 B, but the upload link is for a file of exactly 3 B/],
    ['with other content', 'abd', /different content \(its SHA-256 does not match\)/],
  ])('refuses a file %s in the browser, sends nothing, and lets the person choose again', async (_case, content, message) => {
    const { sent } = fakeUploadXhr({ status: 200, body: stored })
    renderPage(ticket())

    choose(content)

    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(sent).toHaveLength(0)
    expect(fileInput()).not.toBeNull()
  })

  it.each([
    ['a digest mismatch', refused(400, 'The upload does not match the SHA-256', 'UploadDigestMismatch'), /content \(SHA-256\) is not what the upload link was issued for/, true],
    ['a size mismatch', refused(400, 'The upload is 4 bytes', 'UploadSizeMismatch'), /its size is not the size the upload link was issued for/, true],
    ['an expired link (410)', refused(410, 'The ticket expired', 'UploadTicketExpired'), /This upload link has expired\. Ask your AI tool for a new one\./, false],
    ['a used link (409)', refused(409, 'The ticket was used', 'UploadTicketUsed'), /This upload link was already used\./, false],
    ['an invalid link (401)', refused(401, 'The ticket is not valid', 'UploadTicketInvalid'), /This upload link is not valid/, false],
    ['a server failure', refused(500, 'Squid failed on the server', 'Internal'), /Squid failed on the server/, true],
  ])('shows %s from the server', async (_case, answer, message, canRetry) => {
    const value = ticket()
    fakeUploadXhr(answer)
    renderPage(value)

    choose('abc')

    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(fileInput() != null).toBe(canRetry)
    expectTicketNotLogged(value)
  })

  it('says so when Squid cannot be reached, and lets the person try again', async () => {
    fakeUploadXhr({ status: 0, networkError: true })
    renderPage(ticket())

    choose('abc')

    expect(await screen.findByRole('alert')).toHaveTextContent('Squid could not be reached.')
    expect(fileInput()).not.toBeNull()
  })

  it('takes no file once the link has expired', () => {
    renderPage(ticket({ exp: Math.floor((Date.now() - MINUTE) / 1000) }))

    expect(screen.getByText('This upload link has expired. Ask your AI tool for a new one.')).toBeInTheDocument()
    expect(fileInput()).toBeNull()
  })

  it('says a link it cannot read is not valid', () => {
    renderPage('squ1.not-json.c2ln')

    expect(screen.getByRole('alert')).toHaveTextContent('This upload link is not valid')
    expect(fileInput()).toBeNull()
  })

  it('takes a dropped file too', async () => {
    const { sent } = fakeUploadXhr({ status: 200, body: stored })
    renderPage(ticket())

    fireEvent.drop(screen.getByTestId('upload-drop-zone'), { dataTransfer: { files: [new File(['abc'], 'dropped.zip')] } })

    expect(await screen.findByText(/return to your AI tool/)).toBeInTheDocument()
    expect((sent[0].body as File).name).toBe('dropped.zip')
  })

  describe('a page-mode link (the AI tool has no shell)', () => {
    beforeEach(() => signIn(7))

    it('sends a signed-out person to sign in, and back to this page afterwards', () => {
      session.userId = null
      const value = pageTicket()
      renderPage(value)

      expect(screen.getByText(/Sign-in page/)).toHaveTextContent(`?redirect=${encodeURIComponent(`/uploads/${value}`)}`)
      expect(fileInput()).toBeNull()
    })

    it('takes no file from another signed-in person, and lets them switch to the right one', async () => {
      signIn(8)
      const { sent } = fakeUploadXhr({ status: 200, body: stored })
      renderPage(pageTicket())

      expect(screen.getByRole('alert')).toHaveTextContent('This upload link was issued to someone else')
      expect(fileInput()).toBeNull()

      fireEvent.click(screen.getByRole('button', { name: 'Sign in as someone else' }))

      expect(await screen.findByText(/Sign-in page/)).toBeInTheDocument()
      expect(session.userId).toBeNull()
      expect(sent).toHaveLength(0)
    })

    it('shows the package, that the version rule picks the version, and the largest file it takes', () => {
      renderPage(pageTicket())

      expect(screen.getByTestId('upload-package')).toHaveTextContent('Acme.Web')
      expect(screen.getByTestId('upload-version')).toHaveTextContent("Picked by the package's version rule")
      expect(screen.getByTestId('upload-size')).toHaveTextContent('Any .zip or .tar.gz up to 2.0 GB')
      expect(screen.queryByTestId('upload-sha256')).toBeNull()
      expect(screen.getByRole('button', { name: 'Choose file' })).toBeInTheDocument()
    })

    it('measures the chosen file, declares its size and SHA-256 with the upload, and shows what was stored', async () => {
      const value = pageTicket()
      const { sent } = fakeUploadXhr({ status: 200, body: stored })
      renderPage(value)

      choose('abc')

      expect(await screen.findByText('Uploaded Acme.Web 1.2.3 — return to your AI tool.')).toBeInTheDocument()
      expect(sent).toHaveLength(1)
      expect(sent[0].headers).toEqual({ 'Content-Type': 'application/octet-stream', 'X-Squid-File-Size': '3', 'X-Squid-File-Sha256': ABC_SHA, Authorization: 'Bearer session-of-7' })
      expect(sent[0].withCredentials).toBe(false)
      expect(screen.getByTestId('upload-result-version')).toHaveTextContent('Acme.Web 1.2.3')
      expect(screen.getByTestId('upload-result')).toHaveTextContent(ABC_SHA)
      expect(fileInput()).toBeNull()
      expectTicketNotLogged(value)
    })

    it.each([
      ['an empty file', '', /This file is empty/],
      ['a file over its limit', 'abcd', /This file is 4 B, larger than the 3 B Squid accepts\./],
    ])('refuses %s in the browser and sends nothing', async (_case, content, message) => {
      const { sent } = fakeUploadXhr({ status: 200, body: stored })
      renderPage(pageTicket({ max: 3 }))

      choose(content)

      expect(await screen.findByRole('alert')).toHaveTextContent(message)
      expect(sent).toHaveLength(0)
      expect(fileInput()).not.toBeNull()
    })

    it('says so when Squid refuses the session, and takes no other file', async () => {
      fakeUploadXhr(refused(401, 'This upload link names no file', 'UploadSignInRequired'))
      renderPage(pageTicket())

      choose('abc')

      expect(await screen.findByRole('alert')).toHaveTextContent('only for the person who asked for it, signed in')
      expect(fileInput()).toBeNull()
    })

    it('shows a cut-off upload the server refused, and lets the person send the file again', async () => {
      fakeUploadXhr(refused(400, 'The upload is 2 bytes but the ticket is for a file of 3 bytes; nothing was stored', 'UploadSizeMismatch'))
      renderPage(pageTicket())

      choose('abc')

      expect(await screen.findByRole('alert')).toHaveTextContent(/its size is not the size/)
      expect(fileInput()).not.toBeNull()
    })
  })

  it('takes a file for a link that names its file without a sign-in, and sends no credential even when someone is signed in', async () => {
    signIn(8)
    const { sent } = fakeUploadXhr({ status: 200, body: stored })
    renderPage(ticket())

    choose('abc')

    expect(await screen.findByText(/return to your AI tool/)).toBeInTheDocument()
    expect(sent[0].headers).toEqual({ 'Content-Type': 'application/octet-stream' })
  })

  it('shows what was stored for a link that names its file too, without declaring anything', async () => {
    const { sent } = fakeUploadXhr({ status: 200, body: { ...stored, data: { ...stored.data, deduplicated: true } } })
    renderPage(ticket())

    choose('abc')

    expect(await screen.findByTestId('upload-result')).toHaveTextContent('already held these exact bytes')
    expect(sent[0].headers).toEqual({ 'Content-Type': 'application/octet-stream' })
  })
})
