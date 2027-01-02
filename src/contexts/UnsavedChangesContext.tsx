import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Modal } from 'antd'

type Guard = () => boolean

interface PendingNavigation {
  proceed: () => void
}

interface UnsavedChangesContextValue {
  registerGuard: (guard: Guard) => () => void
  confirmNavigation: (proceed: () => void) => void
}

const defaultValue: UnsavedChangesContextValue = {
  registerGuard: () => () => {},
  confirmNavigation: (proceed) => proceed(),
}

const UnsavedChangesContext = createContext<UnsavedChangesContextValue>(defaultValue)

export function useUnsavedChanges() {
  return useContext(UnsavedChangesContext)
}

/** Registers the current page as having unsaved changes while `isDirty` is true. */
export function useUnsavedChangesGuard(isDirty: boolean) {
  const { registerGuard } = useUnsavedChanges()
  const dirtyRef = useRef(isDirty)
  dirtyRef.current = isDirty
  useEffect(() => registerGuard(() => dirtyRef.current), [registerGuard])
}

/** Plain left clicks only: new-tab and modified clicks stay browser-native. */
function isPlainLeftClick(event: MouseEvent) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
}

/** Same-origin, same-tab router link target, or null when the router does not own the click. */
function routerTarget(anchor: HTMLAnchorElement): string | null {
  if (anchor.target && anchor.target !== '_self') return null
  if (anchor.hasAttribute('download')) return null

  const href = anchor.getAttribute('href')
  if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return null

  const url = new URL(anchor.href, window.location.href)
  if (url.origin !== window.location.origin) return null
  return `${url.pathname}${url.search}${url.hash}`
}

function locationKey(location: { pathname: string; search: string; hash: string }) {
  return `${location.pathname}${location.search}${location.hash}`
}

export function UnsavedChangesProvider({ children }: { children: ReactNode }) {
  const guards = useRef(new Set<Guard>())
  const [pending, setPending] = useState<PendingNavigation | null>(null)
  const navigate = useNavigate()
  const location = useLocation()

  // Mirrors the routed location for native listeners, which fire before React re-renders.
  const locationRef = useRef(location)
  const historyIndex = useRef<number | undefined>(undefined)
  const restoringDelta = useRef<number | null>(null)
  const replaying = useRef(false)
  useLayoutEffect(() => {
    locationRef.current = location
    historyIndex.current = window.history.state?.idx
  }, [location])

  const registerGuard = useCallback((guard: Guard) => {
    guards.current.add(guard)
    return () => {
      guards.current.delete(guard)
    }
  }, [])

  const isDirty = useCallback(
    () =>
      Array.from(guards.current).some((guard) => {
        try {
          return guard()
        } catch {
          return false
        }
      }),
    [],
  )

  const confirmNavigation = useCallback(
    (proceed: () => void) => {
      if (!isDirty()) {
        proceed()
        return
      }
      setPending({ proceed })
    },
    [isDirty],
  )

  // Every in-app link (deploy sidebar, space switcher, breadcrumbs, page links) asks before leaving.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || !isPlainLeftClick(event)) return

      const anchor = (event.target as Element | null)?.closest?.('a[href]')
      if (!(anchor instanceof HTMLAnchorElement)) return

      const target = routerTarget(anchor)
      if (target == null || target === locationKey(locationRef.current) || !isDirty()) return

      event.preventDefault()
      setPending({ proceed: () => navigate(target) })
    }

    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [isDirty, navigate])

  // Restore the original history entry before React Router handles the pop. Replaying the same
  // offset after confirmation preserves both Back and Forward entries and their navigation state.
  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      if (replaying.current) {
        replaying.current = false
        return
      }
      if (restoringDelta.current != null) {
        const delta = restoringDelta.current
        restoringDelta.current = null
        event.stopImmediatePropagation()
        setPending({
          proceed: () => {
            replaying.current = true
            window.history.go(delta)
          },
        })
        return
      }
      const current = historyIndex.current
      const attempted = window.history.state?.idx
      if (!isDirty() || typeof current !== 'number' || typeof attempted !== 'number' || attempted === current) return

      const delta = attempted - current
      event.stopImmediatePropagation()
      restoringDelta.current = delta
      window.history.go(-delta)
    }

    window.addEventListener('popstate', onPopState, true)
    return () => window.removeEventListener('popstate', onPopState, true)
  }, [isDirty])

  const discard = () => {
    const target = pending
    setPending(null)
    target?.proceed()
  }

  const continueEditing = () => setPending(null)

  return (
    <UnsavedChangesContext.Provider value={{ registerGuard, confirmNavigation }}>
      {children}
      <Modal
        open={pending != null}
        title="Unsaved Changes"
        width={460}
        centered
        destroyOnHidden
        onCancel={continueEditing}
        footer={
          <div className="flex items-center justify-end gap-2 pt-2">
            <button type="button" className="sq-btn sq-btn-neutral" onClick={continueEditing}>
              Continue Editing
            </button>
            <button type="button" className="sq-btn sq-btn-destructive" onClick={discard}>
              Leave and Discard
            </button>
          </div>
        }
      >
        <p className="m-0 text-[13.5px] leading-6 text-[var(--sq-text-secondary)]">
          If you leave this page, your unsaved changes will be lost. Would you like to continue editing?
        </p>
      </Modal>
    </UnsavedChangesContext.Provider>
  )
}
