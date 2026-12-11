import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Modal } from 'antd'

type Guard = () => boolean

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

export function UnsavedChangesProvider({ children }: { children: ReactNode }) {
  const guards = useRef(new Set<Guard>())
  const [pending, setPending] = useState<{ proceed: () => void } | null>(null)

  const registerGuard = useCallback((guard: Guard) => {
    guards.current.add(guard)
    return () => {
      guards.current.delete(guard)
    }
  }, [])

  const confirmNavigation = useCallback((proceed: () => void) => {
    const dirty = Array.from(guards.current).some((guard) => {
      try {
        return guard()
      } catch {
        return false
      }
    })
    if (!dirty) {
      proceed()
      return
    }
    setPending({ proceed })
  }, [])

  const discard = () => {
    const target = pending
    setPending(null)
    target?.proceed()
  }

  return (
    <UnsavedChangesContext.Provider value={{ registerGuard, confirmNavigation }}>
      {children}
      <Modal
        open={pending != null}
        title="Unsaved Changes"
        centered
        onCancel={() => setPending(null)}
        footer={[
          <button key="discard" type="button" className="sq-btn sq-btn-destructive" onClick={discard}>
            Leave and Discard
          </button>,
          <button key="continue" type="button" className="sq-btn sq-btn-primary" onClick={() => setPending(null)}>
            Continue Editing
          </button>,
        ]}
      >
        <p className="m-0 text-[14px] text-[var(--sq-text-secondary)]">
          If you leave this page, your unsaved changes will be lost. Would you like to continue editing?
        </p>
      </Modal>
    </UnsavedChangesContext.Provider>
  )
}
