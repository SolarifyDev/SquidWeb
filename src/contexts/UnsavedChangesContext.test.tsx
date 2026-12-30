import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { BrowserRouter, Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { SidebarNavLink } from 'components/ui/SidebarNav'
import { UnsavedChangesProvider, useUnsavedChangesGuard } from './UnsavedChangesContext'

vi.mock('routes', () => ({ prefetchRoute: vi.fn() }))

function Guard({ dirty }: { dirty: boolean }) {
  useUnsavedChangesGuard(dirty)
  return null
}

function renderPage(dirty: boolean) {
  return render(
    <MemoryRouter initialEntries={['/current']}>
      <UnsavedChangesProvider>
        <Guard dirty={dirty} />
        <SidebarNavLink to="/next" active={false}>Next page</SidebarNavLink>
        <Routes>
          <Route path="/current" element={<div>Current page</div>} />
          <Route path="/next" element={<div>Next page content</div>} />
        </Routes>
      </UnsavedChangesProvider>
    </MemoryRouter>,
  )
}

it('navigates from the sidebar without a dialog when nothing is dirty', async () => {
  renderPage(false)

  fireEvent.click(screen.getByRole('link', { name: 'Next page' }))

  expect(await screen.findByText('Next page content')).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('asks before leaving when a page has unsaved changes', async () => {
  renderPage(true)

  fireEvent.click(screen.getByRole('link', { name: 'Next page' }))

  expect(await screen.findByRole('dialog')).toBeInTheDocument()
  expect(screen.getByText('Current page')).toBeInTheDocument()
  expect(screen.queryByText('Next page content')).toBeNull()
})

it('keeps the draft when the user continues editing', async () => {
  renderPage(true)

  fireEvent.click(screen.getByRole('link', { name: 'Next page' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Continue Editing' }))

  await waitFor(() => expect(screen.getByText('Current page')).toBeInTheDocument())
  expect(screen.queryByText('Next page content')).toBeNull()
})

it('leaves the page when the user discards the draft', async () => {
  renderPage(true)

  fireEvent.click(screen.getByRole('link', { name: 'Next page' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Leave and Discard' }))

  expect(await screen.findByText('Next page content')).toBeInTheDocument()
})

function renderContentLinks(dirty: boolean) {
  return render(
    <MemoryRouter initialEntries={['/current']}>
      <UnsavedChangesProvider>
        <Guard dirty={dirty} />
        <Link to="/next">Content link</Link>
        <a href="https://example.com/elsewhere">External link</a>
        <Routes>
          <Route path="/current" element={<div>Current page</div>} />
          <Route path="/next" element={<div>Next page content</div>} />
        </Routes>
      </UnsavedChangesProvider>
    </MemoryRouter>,
  )
}

it('guards page and breadcrumb links, not just the sidebar', async () => {
  renderContentLinks(true)

  fireEvent.click(screen.getByRole('link', { name: 'Content link' }))

  expect(await screen.findByRole('dialog')).toBeInTheDocument()
  expect(screen.getByText('Current page')).toBeInTheDocument()
})

it('lets modified clicks through so links still open in a new tab', () => {
  renderContentLinks(true)

  fireEvent.click(screen.getByRole('link', { name: 'Content link' }), { metaKey: true })

  expect(screen.queryByRole('dialog')).toBeNull()
})

it('does not interfere with external links', () => {
  renderContentLinks(true)

  fireEvent.click(screen.getByRole('link', { name: 'External link' }))

  expect(screen.queryByRole('dialog')).toBeNull()
})

it.each([{ delta: -1, action: 'back' }, { delta: 1, action: 'forward' }])(
  'keeps the draft and replays browser $action only after confirmation',
  async ({ delta }) => {
    const originalState = window.history.state
    const originalUrl = window.location.href
    const entries = new Map([
      [1, { path: '/current', state: { idx: 1, key: 'draft' } }],
      [1 + delta, { path: '/next', state: { idx: 1 + delta, key: 'next', usr: { preserved: true } } }],
    ])
    const current = entries.get(1)!
    window.history.replaceState(current.state, '', current.path)
    // Happy DOM's history.go loads a document, so emulate same-document popstate here.
    const go = vi.spyOn(window.history, 'go').mockImplementation((offset = 0) => {
      const entry = entries.get(window.history.state.idx + offset)!
      window.history.replaceState(entry.state, '', entry.path)
      window.dispatchEvent(new PopStateEvent('popstate', { state: entry.state }))
    })
    try {
      render(
        <BrowserRouter>
          <UnsavedChangesProvider>
            <Routes>
              <Route path="/current" element={<><Guard dirty /><input aria-label="Draft" /></>} />
              <Route path="/next" element={<div>Next page content</div>} />
            </Routes>
          </UnsavedChangesProvider>
        </BrowserRouter>,
      )
      const draft = screen.getByRole('textbox', { name: 'Draft' })
      fireEvent.change(draft, { target: { value: 'unsaved edits' } })

      act(() => window.history.go(delta))
      fireEvent.click(await screen.findByRole('button', { name: 'Continue Editing' }))
      expect(window.location.pathname).toBe('/current')
      expect(draft).toBeInTheDocument()
      expect(draft).toHaveValue('unsaved edits')

      act(() => window.history.go(delta))
      fireEvent.click(await screen.findByRole('button', { name: 'Leave and Discard' }))
      expect(await screen.findByText('Next page content')).toBeInTheDocument()
      expect(window.history.state.usr).toEqual({ preserved: true })
      expect(go.mock.calls.map(([offset]) => offset)).toEqual([delta, -delta, delta, -delta, delta])
    } finally {
      go.mockRestore()
      window.history.replaceState(originalState, '', originalUrl)
    }
  },
)

it('does not push a history entry or prompt when clicking the current sidebar link', () => {
  const pushState = vi.spyOn(window.history, 'pushState')
  try {
    render(
      <MemoryRouter initialEntries={['/current']}>
        <UnsavedChangesProvider>
          <Guard dirty />
          <SidebarNavLink to="/current" active>Current page</SidebarNavLink>
          <Routes>
            <Route path="/current" element={<div>Current page</div>} />
          </Routes>
        </UnsavedChangesProvider>
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('link', { name: 'Current page' }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(pushState).not.toHaveBeenCalled()
  } finally {
    pushState.mockRestore()
  }
})
