import { Component, type ReactNode } from 'react'

// What the browsers (and Vite, for a stylesheet) say when a file of the app is no longer on the server.
const MISSING_FILE = /dynamically imported module|importing a module script failed|unable to preload css/i
const RELOADED_AT_KEY = 'squid:reloadedAt'
const RETRY_AFTER_MS = 60_000

function reloadedJustNow(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOADED_AT_KEY))
    sessionStorage.setItem(RELOADED_AT_KEY, String(Date.now()))

    return Date.now() - last < RETRY_AFTER_MS
  } catch {
    // Without storage nobody can tell, and a message beats a page that reloads forever.
    return true
  }
}

/** Gets the new release, unless that was tried a moment ago or the server is away. Answers whether the page is on its way out. */
async function loadNewRelease(): Promise<boolean> {
  if (reloadedJustNow()) return false

  const answer = await fetch('/', { cache: 'no-store' }).catch(() => null)
  if (!answer?.ok) return false

  window.location.reload()
  return true
}

function PageFailed() {
  return (
    <div role="alert" className="flex min-h-[60vh] flex-col items-center justify-center px-6 text-center">
      <div className="text-[17px] font-semibold text-slate-900">This page couldn&apos;t be loaded</div>
      <p className="m-0 mt-1.5 max-w-[400px] text-[13.5px] leading-6 text-slate-500">Squid may have been updated since you opened it. Reload to get the current version.</p>
      <button type="button" className="sq-btn sq-btn-primary mt-5" onClick={() => window.location.reload()}>Reload</button>
    </div>
  )
}

function PartFailed() {
  return (
    <div role="alert" className="fixed bottom-6 left-1/2 z-[1100] flex -translate-x-1/2 items-center gap-3 rounded-[12px] border border-slate-200 bg-white px-4 py-2.5 text-[13px] text-slate-700 shadow-card">
      <span>This part of the page couldn&apos;t be loaded. Save your work, then reload.</span>
      <button type="button" className="sq-btn sq-btn-secondary sq-btn-sm" onClick={() => window.location.reload()}>Reload</button>
    </div>
  )
}

interface PageErrorBoundaryProps {
  children: ReactNode
  /** Another path is another page, which gets its own chance. */
  path?: string
  /** For a dialog or panel: the page around it stays, with whatever someone was typing there, and nothing reloads by itself. */
  part?: boolean
}

type View = 'content' | 'recovering' | 'failed'

/**
 * Keeps one failure from blanking the whole app. The usual one is a new release: the files that an open tab still refers to are gone,
 * and loading the app again gets the new ones.
 */
export class PageErrorBoundary extends Component<PageErrorBoundaryProps, { view: View }> {
  state: { view: View } = { view: 'content' }

  static getDerivedStateFromError() {
    return { view: 'recovering' }
  }

  componentDidCatch(error: Error) {
    void this.recover(error)
  }

  componentDidUpdate(previous: PageErrorBoundaryProps, { view }: { view: View }) {
    if (view !== 'content' && previous.path !== this.props.path) this.setState({ view: 'content' })
  }

  async recover(error: Error) {
    const canReload = !this.props.part && MISSING_FILE.test(error.message)
    if (canReload && await loadNewRelease()) return

    this.setState({ view: 'failed' })
  }

  render() {
    if (this.state.view === 'content') return this.props.children
    if (this.state.view === 'recovering') return null

    return this.props.part ? <PartFailed /> : <PageFailed />
  }
}
