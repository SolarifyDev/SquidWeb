import { Suspense, lazy, useState, type ComponentType } from 'react'
import { PageErrorBoundary } from './PageErrorBoundary'

/** A dialog whose code loads the first time it opens. It stays mounted from then on, so closing it still animates. */
export function lazyDialog<P extends { open: boolean }>(load: () => Promise<ComponentType<P>>) {
  const Dialog = lazy(() => load().then((component) => ({ default: component }))) as unknown as ComponentType<P>

  return function LazyDialog(props: P) {
    const [everOpened, setEverOpened] = useState(props.open)

    if (props.open && !everOpened) setEverOpened(true)
    if (!everOpened) return null

    return <PageErrorBoundary part><Suspense fallback={null}><Dialog {...props} /></Suspense></PageErrorBoundary>
  }
}
