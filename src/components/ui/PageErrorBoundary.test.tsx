import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { PageErrorBoundary } from './PageErrorBoundary'

const missingFile = new TypeError('Failed to fetch dynamically imported module: http://squid/assets/Releases-old.js')

function Page({ error }: { error?: Error }) {
  if (error) throw error

  return <div>the page</div>
}

function open(error?: Error, path = '/a') {
  return render(<PageErrorBoundary path={path}><Page error={error} /></PageErrorBoundary>)
}

const notice = () => screen.queryByRole('alert')

describe('PageErrorBoundary', () => {
  const reload = vi.fn()
  const kept = new Map<string, string>()

  beforeEach(() => {
    kept.clear()
    reload.mockReset()
    vi.stubGlobal('sessionStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value) } })
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 200 })))
    vi.spyOn(window.location, 'reload').mockImplementation(reload)
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('shows the page when nothing fails', () => {
    open()

    expect(screen.getByText('the page')).toBeInTheDocument()
    expect(notice()).toBeNull()
  })

  it.each([
    ['Chrome', 'Failed to fetch dynamically imported module: http://squid/assets/Releases-old.js'],
    ['Firefox', 'error loading dynamically imported module: http://squid/assets/Releases-old.js'],
    ['Safari', 'Importing a module script failed.'],
    ['a stylesheet', 'Unable to preload CSS for /assets/Releases-old.css'],
  ])('loads the new release when a file of the old one is gone (%s)', async (_browser, message) => {
    open(new Error(message))

    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
  })

  it('does not reload again when that did not help', async () => {
    const first = open(missingFile)
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    first.unmount()

    open(missingFile)
    expect(await screen.findByRole('alert')).toHaveTextContent("This page couldn't be loaded")
    expect(reload).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it('stays in the app while the server is away', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    open(missingFile)

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(reload).not.toHaveBeenCalled()
  })

  it('explains a page that breaks, without reloading by itself', async () => {
    open(new Error('Cannot read properties of undefined'))

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })

  it('leaves the page around a failed dialog alone', async () => {
    render(<div>unsaved work<PageErrorBoundary part><Page error={missingFile} /></PageErrorBoundary></div>)

    expect(await screen.findByRole('alert')).toHaveTextContent('Save your work, then reload')
    expect(screen.getByText(/unsaved work/)).toBeInTheDocument()
    expect(reload).not.toHaveBeenCalled()
  })

  it('shows the next page after a broken one', async () => {
    const { rerender } = open(new Error('broken'))
    await screen.findByRole('alert')

    rerender(<PageErrorBoundary path="/b"><Page /></PageErrorBoundary>)
    expect(screen.getByText('the page')).toBeInTheDocument()
  })
})
