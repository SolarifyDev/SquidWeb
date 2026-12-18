import { useContext, useEffect, useRef } from 'react'
import { Modal } from 'antd'
import { UNSAFE_LocationContext, UNSAFE_NavigationContext } from 'react-router-dom'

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

/** Shared browser and in-app navigation leave warning while a form has unsaved edits. */
export function useUnsavedLeaveWarning(dirty: boolean) {
  const locationContext = useContext(UNSAFE_LocationContext)
  const navigationContext = useContext(UNSAFE_NavigationContext)
  const locationRef = useRef(locationContext?.location)
  const navigatorRef = useRef(navigationContext?.navigator)
  const skipBeforeUnloadOnceRef = useRef(false)
  const confirmModalRef = useRef<{ destroy: () => void } | null>(null)

  locationRef.current = locationContext?.location
  navigatorRef.current = navigationContext?.navigator

  useEffect(() => {
    if (!dirty) return

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (skipBeforeUnloadOnceRef.current) {
        skipBeforeUnloadOnceRef.current = false
        return
      }
      event.preventDefault()
      event.returnValue = ''
    }

    const onDocumentClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return

      const target = event.target as HTMLElement | null
      const anchor = target?.closest('a') as HTMLAnchorElement | null
      if (!anchor) return
      if (anchor.target && anchor.target !== '_self') return
      if (anchor.hasAttribute('download')) return

      const rawHref = anchor.getAttribute('href')?.trim()
      if (!rawHref || rawHref === '#' || rawHref.toLowerCase().startsWith('javascript:')) return

      let nextUrl: URL
      try {
        nextUrl = new URL(anchor.href, window.location.href)
      } catch {
        return
      }

      const currentLocation = locationRef.current
      const currentPath = currentLocation
        ? `${currentLocation.pathname}${currentLocation.search}${currentLocation.hash}`
        : `${window.location.pathname}${window.location.search}${window.location.hash}`
      const nextPath = `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`
      const sameOrigin = nextUrl.origin === window.location.origin
      if (sameOrigin && nextPath === currentPath) return

      event.preventDefault()
      event.stopPropagation()

      if (confirmModalRef.current) return
      const modal = Modal.confirm({
        title: 'Discard unsaved changes?',
        content: 'You have unsaved changes. Are you sure you want to leave this page?',
        okText: 'Discard changes',
        okButtonProps: { danger: true },
        cancelText: 'Stay',
        centered: true,
        onOk: () => {
          if (confirmModalRef.current === modal) confirmModalRef.current = null
          modal.destroy()
          if (sameOrigin && navigatorRef.current) {
            navigatorRef.current.push(nextPath)
          } else {
            skipBeforeUnloadOnceRef.current = true
            window.location.assign(nextUrl.href)
          }
        },
        onCancel: () => {
          if (confirmModalRef.current === modal) confirmModalRef.current = null
          modal.destroy()
        },
      })
      confirmModalRef.current = modal
    }

    window.addEventListener('beforeunload', onBeforeUnload)
    document.addEventListener('click', onDocumentClick, true)
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      document.removeEventListener('click', onDocumentClick, true)
      confirmModalRef.current?.destroy()
      confirmModalRef.current = null
    }
  }, [dirty])
}
