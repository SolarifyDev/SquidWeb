import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { envelope, fakeApiServer, type FakeAnswer } from 'utils/fakeApiServer'
import { canMaskMultilineText } from 'utils/maskText'
import SecretSlotPage from '.'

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

  describe('a reveal slot (a value Squid kept for the person to view once)', () => {
    const KEPT = 'hunter2-REVEALED-api-key'
    const revealSlot = (overrides: Record<string, unknown> = {}) => slot({ kind: 2, label: 'API key for deploy-bot', purpose: 'Made by your AI tool', target: 'API key deploy-bot of you', state: 2, filledDate: new Date().toISOString(), ...overrides })
    const revealedField = () => screen.getByLabelText('Your value') as HTMLInputElement
    let writeText: Mock<[string], Promise<void>>

    beforeEach(() => {
      writeText = vi.fn<[string], Promise<void>>(() => Promise.resolve())
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    })

    async function reveal() {
      await screen.findByRole('heading', { name: 'API key for deploy-bot' })
      fireEvent.click(screen.getByRole('button', { name: 'Reveal' }))
    }

    it('shows who it is for, the server-written target and the shown-once warning, with no value until revealed', async () => {
      server = fakeApiServer(ok(revealSlot()))
      renderPage()

      expect(await screen.findByRole('heading', { name: 'API key for deploy-bot' })).toBeInTheDocument()
      expect(screen.getByText('Made by your AI tool')).toBeInTheDocument()
      expect(screen.getByText('Secret for you')).toBeInTheDocument()
      expect(screen.getByTestId('secret-slot-target')).toHaveTextContent('API key deploy-bot of you')
      expect(screen.getByTestId('secret-slot-state')).toHaveTextContent('Ready to view')
      expect(screen.getByRole('note')).toHaveTextContent(/Shown once — copy it now/)
      expect(screen.getByRole('button', { name: 'Reveal' })).toBeEnabled()
      expect(queryValueField()).toBeNull()
      expect(document.getElementById('secret-slot-revealed')).toBeNull()
      expect(server.sent).toHaveLength(1)
    })

    it('reveals the value once into a masked read-only field, copies it and says it will not be shown again', async () => {
      server = fakeApiServer(ok(revealSlot()), ok({ slot: revealSlot({ state: 3 }), value: KEPT }))
      renderPage()
      await reveal()

      const field = await waitFor(revealedField)
      expect(server.sent[1]).toEqual({ method: 'POST', url: '/v2/secret-slots/s1/reveal', params: undefined, data: {} })
      expect(field.value).toBe(KEPT)
      expect(field).toHaveAttribute('readonly')
      expect(field).toHaveAttribute('type', 'password')
      expect(field).toHaveAttribute('data-masked', 'true')
      expect(screen.getByText(/will not show this value again/)).toBeInTheDocument()
      expect(screen.getByTestId('secret-slot-state')).toHaveTextContent('Already shown')
      expect(screen.queryByRole('button', { name: 'Reveal' })).toBeNull()

      fireEvent.click(screen.getByRole('button', { name: /Show/ }))
      expect(revealedField()).toHaveAttribute('type', 'text')
      expect(revealedField().value).toBe(KEPT)
      fireEvent.click(screen.getByRole('button', { name: /Hide/ }))
      expect(revealedField()).toHaveAttribute('type', 'password')

      fireEvent.click(screen.getByRole('button', { name: /Copy/ }))
      expect(await screen.findByText('Copied to your clipboard.')).toBeInTheDocument()
      expect(writeText).toHaveBeenCalledWith(KEPT)
      expect(document.body.textContent).not.toContain('hunter2')
      expectValueNotLeaked()
    })

    it('tells the person to copy by hand when the browser refuses the clipboard', async () => {
      writeText.mockImplementation(() => Promise.reject(new Error('denied')))
      server = fakeApiServer(ok(revealSlot()), ok({ slot: revealSlot({ state: 3 }), value: KEPT }))
      renderPage()
      await reveal()
      await waitFor(revealedField)

      fireEvent.click(screen.getByRole('button', { name: /Copy/ }))

      expect(await screen.findByRole('alert')).toHaveTextContent(/did not allow copying/)
      expectValueNotLeaked()
    })

    it('clears the value from the field when the page is left', async () => {
      server = fakeApiServer(ok(revealSlot()), ok({ slot: revealSlot({ state: 3 }), value: KEPT }))
      const { unmount } = renderPage()
      await reveal()

      const field = await waitFor(revealedField)
      expect(field.value).toBe(KEPT)

      unmount()

      expect(field.value).toBe('')
    })

    it.each([
      ['already shown', revealSlot({ state: 3 }), 'Already shown', /already shown once, and Squid no longer has it/],
      ['already shown (kind and state by name)', revealSlot({ kind: 'Reveal', state: 'Consumed' }), 'Already shown', /already shown once, and Squid no longer has it/],
      ['expired', revealSlot({ expiresAt: new Date(Date.now() - MINUTE).toISOString() }), 'Expired', /expired before it was viewed/],
    ])('offers no reveal once the value was %s', async (_name, answer, stateText, message) => {
      server = fakeApiServer(ok(answer))
      renderPage()

      expect(await screen.findByTestId('secret-slot-state')).toHaveTextContent(stateText)
      expect(screen.getByText(message)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Reveal' })).toBeNull()
      expect(screen.queryByTestId('secret-slot-countdown')).toBeNull()
    })

    it('shows the closed state when the value was shown or expired before the reveal (409 SecretRevealClosed)', async () => {
      server = fakeApiServer(ok(revealSlot()), refused(409, 'This value was already shown once', 'SecretRevealClosed'), ok(revealSlot({ state: 3 })))
      renderPage()
      await reveal()

      expect(await screen.findByText(/already shown once, and Squid no longer has it/)).toBeInTheDocument()
      expect(server.sent.map((request) => request.method)).toEqual(['GET', 'POST', 'GET'])
      expect(screen.queryByRole('button', { name: 'Reveal' })).toBeNull()
      expect(document.getElementById('secret-slot-revealed')).toBeNull()
    })

    it('says the slot is not theirs on a 404 from the reveal', async () => {
      server = fakeApiServer(ok(revealSlot()), refused(404, 'No secret slot of yours has that id'))
      renderPage()
      await reveal()

      expect(await screen.findByRole('alert')).toHaveTextContent(/No secret request with this link belongs to you/)
      expect(screen.queryByRole('button', { name: 'Reveal' })).toBeNull()
    })

    it('explains that only the person signed in to the browser may view it (403)', async () => {
      server = fakeApiServer(ok(revealSlot()), refused(403, 'Only an interactive session may do this', 'InteractiveSessionOnly'))
      renderPage()
      await reveal()

      expect(await screen.findByRole('alert')).toHaveTextContent(/Only you, signed in to Squid in your browser, can view this value/)
      expect(screen.getByRole('button', { name: 'Reveal' })).toBeEnabled()
    })

    it('keeps the reveal on offer when Squid cannot be reached', async () => {
      server = fakeApiServer(ok(revealSlot()), { status: 0, body: undefined })
      renderPage()
      await reveal()

      expect(await screen.findByRole('alert')).toHaveTextContent(/could not be reached/)
      await waitFor(() => expect(screen.getByRole('button', { name: 'Reveal' })).toBeEnabled())
    })
  })
})
