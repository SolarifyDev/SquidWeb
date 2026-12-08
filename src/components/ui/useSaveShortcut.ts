import { useEffect, useRef } from 'react'

/** Shared ⌘S / Ctrl+S handler — calls `onSave` only while defined (dirty & not saving). */
export function useSaveShortcut(onSave: (() => void) | undefined) {
  const latest = useRef(onSave)
  latest.current = onSave

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') return

      event.preventDefault()
      latest.current?.()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}

/** Shared native browser leave warning while a form has unsaved edits. */
export function useUnsavedLeaveWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }

    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])
}
