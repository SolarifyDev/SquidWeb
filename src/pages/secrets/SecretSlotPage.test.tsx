import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { envelope, fakeApiServer, type FakeAnswer } from 'utils/fakeApiServer'
import SecretSlotPage, { canMaskMultilineText } from '.'

const SECRET = 'hunter2-PRIVATE-value\nsecond-line'
const MINUTE = 60_000

function slot(overrides: Record<string, unknown> = {}) {
  return {
    id: 's1',
    spaceId: 1,
    label: 'SSH private key for web-01',
    purpose: 'Connect the web-01 target',
    target: 'SSH target web-01 at 10.0.0.5:22',
    state: 1,
    createdDate: new Date(Date.now() - MINUTE).toISOString(),
    expiresAt: new Date(Date.now() + 15 * MINUTE).toISOString(),
    filledDate: null,
    ...overrides,
  }
}

const ok = (data: unknown): FakeAnswer => ({ status: 200, body: envelope(data) })
const refused = (status: number, msg: string, errorKind?: string): FakeAnswer => ({ status, body: { ...envelope(null, status, msg), errorKind } })

let seenPaths: string[] = []

// The browser's CSS.supports, stubbed per test: true for Chromium/Safari (-webkit-text-security), false for Firefox.
const cssSupports = vi.fn<[string, string], boolean>(() => true)

function LocationProbe() {
  const location = useLocation()
  seenPaths.push(`${location.pathname}${location.search}${location.hash}`)
  return null
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/secrets/s1']}>
      <Routes>
        <Route path="/secrets/:slotId" element={<><SecretSlotPage /><LocationProbe /></>} />
      </Routes>
    </MemoryRouter>,
  )
}

const valueField = () => screen.getByLabelText(/value/i, { selector: '#secret-slot-value' }) as HTMLTextAreaElement & HTMLInputElement
const queryValueField = () => document.getElementById('secret-slot-value')

function enterValue(value: string) {
  const field = valueField()
  fireEvent.input(field, { target: { value } })
  return field
}

describe('secret slot page', () => {
  let server: ReturnType<typeof fakeApiServer>
  let consoleCalls: { mock: { calls: unknown[][] } }[] = []

  beforeEach(() => {
    seenPaths = []
    cssSupports.mockReset().mockReturnValue(true)
    vi.stubGlobal('CSS', { supports: cssSupports })
    consoleCalls = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => vi.spyOn(console, method))
  })

  afterEach(() => {
    server?.restore()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    window.localStorage?.clear?.()
    window.sessionStorage?.clear?.()
    document.body.innerHTML = ''
  })

  function expectValueNotLeaked() {
    const loggedText = consoleCalls.flatMap((spy) => spy.mock.calls).map((args) => args.map(String).join(' ')).join('\n')
    const storage = JSON.stringify({ ...window.localStorage }) + JSON.stringify({ ...window.sessionStorage })

    expect(loggedText).not.toContain('hunter2')
    expect(seenPaths.join('\n')).not.toContain('hunter2')
    expect(window.location.href).not.toContain('hunter2')
    expect(storage).not.toContain('hunter2')
    expect(server.sent.map((request) => `${request.url} ${JSON.stringify(request.params ?? {})}`).join('\n')).not.toContain('hunter2')
  }

  it('shows who asked, what for, the server-written target, time left and a masked field for a pending slot', async () => {
    server = fakeApiServer(ok(slot()))
    renderPage()

    expect(await screen.findByRole('heading', { name: 'SSH private key for web-01' })).toBeInTheDocument()
    expect(screen.getByText('Connect the web-01 target')).toBeInTheDocument()
    expect(screen.getByTestId('secret-slot-target')).toHaveTextContent('SSH target web-01 at 10.0.0.5:22')
    expect(screen.getByText(/Check it is where you expect/)).toBeInTheDocument()
    expect(screen.getByTestId('secret-slot-state')).toHaveTextContent('Waiting for you')
    expect(screen.getByTestId('secret-slot-countdown').textContent).toMatch(/^1[45]m \d\ds$/)
    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/v2/secret-slots/s1' })

    const field = valueField()
    expect(cssSupports).toHaveBeenCalledWith('-webkit-text-security', 'disc')
    expect(field.tagName).toBe('TEXTAREA')
    expect(field.className).toContain('[-webkit-text-security:disc]')
    expect(screen.queryByRole('button', { name: 'Multi-line value' })).toBeNull()
    expect(field).toHaveAttribute('data-masked', 'true')
    expect(field).toHaveAttribute('autocomplete', 'off')
    expect(field).toHaveAttribute('spellcheck', 'false')
    expect(field).toHaveAttribute('maxlength', '65536')
    expect(screen.getByRole('button', { name: 'Save value' })).toBeDisabled()
  })

  it('reveals and hides the value on request', async () => {
    server = fakeApiServer(ok(slot()))
    renderPage()
    await screen.findByRole('heading', { name: 'SSH private key for web-01' })

    fireEvent.click(screen.getByRole('button', { name: /Show/ }))
    expect(valueField()).toHaveAttribute('data-masked', 'false')

    fireEvent.click(screen.getByRole('button', { name: /Hide/ }))
    expect(valueField()).toHaveAttribute('data-masked', 'true')
  })

  it('lets the owner replace the value of a filled slot', async () => {
    server = fakeApiServer(ok(slot({ state: 2, filledDate: new Date().toISOString() })))
    renderPage()

    expect(await screen.findByTestId('secret-slot-state')).toHaveTextContent('Saved')
    expect(screen.getByLabelText('Replace the value')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Replace value' })).toBeInTheDocument()
  })

  it.each([
    ['consumed', slot({ state: 3 }), 'Used', /already used this value/],
    ['expired', slot({ expiresAt: new Date(Date.now() - MINUTE).toISOString() }), 'Expired', /expired before it was used/],
    ['consumed (state sent by name)', slot({ state: 'Consumed' }), 'Used', /already used this value/],
  ])('is read-only once the slot is %s', async (_name, answer, stateText, message) => {
    server = fakeApiServer(ok(answer))
    renderPage()

    expect(await screen.findByTestId('secret-slot-state')).toHaveTextContent(stateText)
    expect(screen.getByText(message)).toBeInTheDocument()
    expect(queryValueField()).toBeNull()
    expect(screen.queryByRole('button', { name: /value/i })).toBeNull()
    expect(screen.queryByTestId('secret-slot-countdown')).toBeNull()
  })

  it('says the slot is not theirs (or gone) on a 404, without telling the two apart', async () => {
    server = fakeApiServer(refused(404, 'No secret slot of yours has that id'))
    renderPage()

    expect(await screen.findByRole('alert')).toHaveTextContent(/No secret request with this link belongs to you/)
    expect(queryValueField()).toBeNull()
  })

  it('tells the person Squid could not be reached when loading fails in transit', async () => {
    server = fakeApiServer({ status: 502, body: '<html>Bad gateway</html>' })
    renderPage()

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be reached/)
  })

  it('saves the value with only the value in the body, clears the field and says to return to the AI tool', async () => {
    server = fakeApiServer(ok(slot()), ok(slot({ state: 2, filledDate: new Date().toISOString() })))
    renderPage()
    await screen.findByRole('heading', { name: 'SSH private key for web-01' })

    const field = enterValue(SECRET)
    fireEvent.click(screen.getByRole('button', { name: 'Save value' }))

    expect(await screen.findByText(/Saved — you can return to your AI tool/)).toBeInTheDocument()
    expect(server.sent[1]).toEqual({ method: 'PUT', url: '/v2/secret-slots/s1/value', params: undefined, data: { value: SECRET } })
    expect(field.value).toBe('')
    expect(screen.getByTestId('secret-slot-state')).toHaveTextContent('Saved')
    expect(screen.getByRole('button', { name: 'Replace value' })).toBeDisabled()
    expectValueNotLeaked()
  })

  it('shows the read-only state when the slot closed before the save (409)', async () => {
    server = fakeApiServer(ok(slot()), refused(409, 'This secret slot expired or was already used', 'SecretSlotClosed'), ok(slot({ state: 3 })))
    renderPage()
    await screen.findByRole('heading', { name: 'SSH private key for web-01' })

    enterValue(SECRET)
    fireEvent.click(screen.getByRole('button', { name: 'Save value' }))

    expect(await screen.findByText(/already used this value/)).toBeInTheDocument()
    expect(server.sent.map((request) => request.method)).toEqual(['GET', 'PUT', 'GET'])
    expect(queryValueField()).toBeNull()
    expectValueNotLeaked()
  })

  it('explains that only a person may enter the value (403 HumanOnlyOperation)', async () => {
    server = fakeApiServer(ok(slot()), refused(403, 'Only a person may do this', 'HumanOnlyOperation'))
    renderPage()
    await screen.findByRole('heading', { name: 'SSH private key for web-01' })

    enterValue(SECRET)
    fireEvent.click(screen.getByRole('button', { name: 'Save value' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/Only a person signed in to Squid/)
    expectValueNotLeaked()
  })

  it('keeps the value in the field for a retry when the save fails in transit, and never logs it', async () => {
    server = fakeApiServer(ok(slot()), { status: 0, body: undefined })
    renderPage()
    await screen.findByRole('heading', { name: 'SSH private key for web-01' })

    const field = enterValue(SECRET)
    fireEvent.click(screen.getByRole('button', { name: 'Save value' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be reached/)
    expect(field.value).toBe(SECRET)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save value' })).toBeEnabled())
    expectValueNotLeaked()
  })

  it('answers a save on a slot that is gone with the not-yours message', async () => {
    server = fakeApiServer(ok(slot()), refused(404, 'No secret slot of yours has that id'))
    renderPage()
    await screen.findByRole('heading', { name: 'SSH private key for web-01' })

    enterValue(SECRET)
    fireEvent.click(screen.getByRole('button', { name: 'Save value' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/No secret request with this link belongs to you/)
    expect(queryValueField()).toBeNull()
    expectValueNotLeaked()
  })
  it.each([
    ['supports -webkit-text-security', { supports: () => true }, true],
    ['does not support it', { supports: () => false }, false],
    ['has no CSS.supports', {}, false],
    ['has no CSS object', undefined, false],
  ])('can mask multi-line text when the browser %s: %s', (_name, css, expected) => {
    vi.stubGlobal('CSS', css)

    expect(canMaskMultilineText()).toBe(expected)
  })

  describe('when the browser cannot mask multi-line text (e.g. Firefox)', () => {
    beforeEach(() => {
      cssSupports.mockReturnValue(false)
    })

    it('takes the value in a single-line password field by default, with a reveal toggle and no warning', async () => {
      server = fakeApiServer(ok(slot()))
      renderPage()
      await screen.findByRole('heading', { name: 'SSH private key for web-01' })

      const field = valueField()
      expect(field.tagName).toBe('INPUT')
      expect(field).toHaveAttribute('type', 'password')
      expect(field).toHaveAttribute('autocomplete', 'off')
      expect(field).toHaveAttribute('maxlength', '65536')
      expect(screen.queryByText(/will be visible on screen/)).toBeNull()

      fireEvent.click(screen.getByRole('button', { name: /Show/ }))
      expect(valueField()).toHaveAttribute('type', 'text')

      fireEvent.click(screen.getByRole('button', { name: /Hide/ }))
      expect(valueField()).toHaveAttribute('type', 'password')
    })

    it('switches to a visible multi-line field only on request, with a warning, and saves the value with its line breaks', async () => {
      server = fakeApiServer(ok(slot()), ok(slot({ state: 2, filledDate: new Date().toISOString() })))
      renderPage()
      await screen.findByRole('heading', { name: 'SSH private key for web-01' })

      fireEvent.click(screen.getByRole('button', { name: 'Multi-line value' }))

      const field = valueField()
      expect(field.tagName).toBe('TEXTAREA')
      expect(field).toHaveAttribute('data-masked', 'false')
      expect(screen.getByRole('note')).toHaveTextContent(/cannot hide multi-line text, so this value will be visible on screen/)
      expect(screen.queryByRole('button', { name: /Show/ })).toBeNull()

      enterValue(SECRET)
      fireEvent.click(screen.getByRole('button', { name: 'Save value' }))

      expect(await screen.findByText(/Saved — you can return to your AI tool/)).toBeInTheDocument()
      expect(server.sent[1]).toMatchObject({ method: 'PUT', data: { value: SECRET } })
      expectValueNotLeaked()
    })

    it('goes back to the masked single-line field, dropping what was typed', async () => {
      server = fakeApiServer(ok(slot()))
      renderPage()
      await screen.findByRole('heading', { name: 'SSH private key for web-01' })

      fireEvent.click(screen.getByRole('button', { name: 'Multi-line value' }))
      enterValue(SECRET)
      fireEvent.click(screen.getByRole('button', { name: 'Single-line value' }))

      expect(valueField().tagName).toBe('INPUT')
      expect(valueField()).toHaveAttribute('type', 'password')
      expect(valueField().value).toBe('')
      expect(screen.queryByRole('note')).toBeNull()
      expect(screen.getByRole('button', { name: 'Save value' })).toBeDisabled()
    })
  })
})
