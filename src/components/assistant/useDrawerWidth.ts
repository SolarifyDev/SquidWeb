import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type TouchEvent as ReactTouchEvent,
} from 'react'
import { getAuthUser } from 'utils/auth'

export const DEFAULT_DRAWER_WIDTH = 480
export const MIN_DRAWER_WIDTH = 380
export const MAX_DRAWER_RATIO = 0.75
export const NARROW_VIEWPORT_BREAKPOINT = 640
export const SIDEBAR_SPLIT_MIN_WIDTH = 720
const KEYBOARD_STEP = 24
const KEYBOARD_BIG_STEP = 64
const STORAGE_PREFIX = 'squid:assistant:drawerWidth:v1:'
const LIVE_WIDTH_CSS_VAR = '--sq-asst-drag-width'

function storageKey(): string {
  const user = getAuthUser()
  return `${STORAGE_PREFIX}${user?.id ?? 'anon'}`
}

function getViewportWidth(): number {
  return typeof window !== 'undefined' && Number.isFinite(window.innerWidth) && window.innerWidth > 0
    ? window.innerWidth
    : 1280
}

function maxWidthFor(viewportWidth: number): number {
  return Math.max(MIN_DRAWER_WIDTH, Math.floor(viewportWidth * MAX_DRAWER_RATIO))
}

function clampWidth(value: number, viewportWidth: number): number {
  const max = maxWidthFor(viewportWidth)
  return Math.min(max, Math.max(MIN_DRAWER_WIDTH, Math.round(value)))
}

function readStoredWidth(): number | null {
  try {
    const raw = window.localStorage.getItem(storageKey())
    if (!raw) return null
    const parsed = Number(raw)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null
  } catch {
    return null
  }
}

function writeStoredWidth(width: number) {
  try {
    window.localStorage.setItem(storageKey(), String(Math.round(width)))
  } catch {
    // Ignore storage failures in private browsing.
  }
}

export interface DrawerWidthControl {
  width: number
  minWidth: number
  maxWidth: number
  isNarrowViewport: boolean
  resizable: boolean
  resizing: boolean
  setWidth: (next: number) => void
  resetWidth: () => void
  handlePointerDown: (event: ReactPointerEvent) => void
  handleMouseDown: (event: ReactMouseEvent) => void
  handleTouchStart: (event: ReactTouchEvent) => void
  handleKeyDown: (event: KeyboardEvent) => void
}

/**
 * Manages the resizable assistant drawer width:
 * - Persisted in localStorage per authenticated user.
 * - Clamped between 380px and 75vw.
 * - Full-width and non-resizable on narrow viewports (< 640px).
 * - During drag, updates a CSS custom property (`--sq-asst-drag-width`) with zero React re-renders
 *   and commits width on release, cleaning up reliably on pointer release, window blur, or unmount.
 */
export function useDrawerWidth(): DrawerWidthControl {
  const [viewportWidth, setViewportWidth] = useState<number>(getViewportWidth)
  const [preferredWidth, setPreferredWidth] = useState<number>(() => readStoredWidth() ?? DEFAULT_DRAWER_WIDTH)
  const [resizing, setResizing] = useState(false)

  const viewportRef = useRef(viewportWidth)
  viewportRef.current = viewportWidth
  const widthRef = useRef(preferredWidth)
  const dragCleanupRef = useRef<(() => void) | null>(null)

  const isNarrowViewport = viewportWidth < NARROW_VIEWPORT_BREAKPOINT
  const maxWidth = maxWidthFor(viewportWidth)
  const width = isNarrowViewport ? viewportWidth : clampWidth(preferredWidth, viewportWidth)
  widthRef.current = width

  useEffect(() => {
    const sync = () => setViewportWidth(getViewportWidth())

    window.addEventListener('resize', sync, { passive: true })
    window.visualViewport?.addEventListener('resize', sync)

    const mq = typeof window.matchMedia === 'function'
      ? window.matchMedia(`(max-width: ${NARROW_VIEWPORT_BREAKPOINT - 1}px)`)
      : null
    mq?.addEventListener?.('change', sync)

    return () => {
      window.removeEventListener('resize', sync)
      window.visualViewport?.removeEventListener('resize', sync)
      mq?.removeEventListener?.('change', sync)
    }
  }, [])

  // Ensure listeners, body styles, and CSS variables are always cleaned up if unmounted mid-drag.
  useEffect(() => () => {
    dragCleanupRef.current?.()
  }, [])

  const setWidth = useCallback((next: number) => {
    const clamped = clampWidth(next, viewportRef.current)
    setPreferredWidth(clamped)
    writeStoredWidth(clamped)
  }, [])

  const resetWidth = useCallback(() => {
    setWidth(DEFAULT_DRAWER_WIDTH)
  }, [setWidth])

  const startDrag = useCallback((startX: number, captureTarget?: HTMLElement | null, pointerId?: number) => {
    if (viewportRef.current < NARROW_VIEWPORT_BREAKPOINT) return
    if (dragCleanupRef.current) return

    const startWidth = widthRef.current
    let latestWidth = startWidth
    let finished = false

    document.documentElement.style.setProperty(LIVE_WIDTH_CSS_VAR, `${startWidth}px`)
    setResizing(true)

    const previousCursor = document.body.style.cursor
    const previousSelect = document.body.style.userSelect
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'

    if (captureTarget && pointerId != null) {
      try {
        captureTarget.setPointerCapture?.(pointerId)
      } catch {
        // Ignore capture failures in synthetic environments.
      }
    }

    const moveTo = (clientX: number) => {
      // Right-anchored drawer: dragging left (smaller clientX) widens it.
      const next = clampWidth(startWidth + (startX - clientX), viewportRef.current)
      latestWidth = next
      document.documentElement.style.setProperty(LIVE_WIDTH_CSS_VAR, `${next}px`)
      captureTarget?.setAttribute?.('aria-valuenow', String(next))
    }

    const onPointerMove = (event: PointerEvent) => moveTo(event.clientX)
    const onMouseMove = (event: MouseEvent) => moveTo(event.clientX)
    const onTouchMove = (event: TouchEvent) => {
      const touch = event.touches[0]
      if (touch) moveTo(touch.clientX)
    }

    const cleanup = (commit: boolean) => {
      if (finished) return
      finished = true
      dragCleanupRef.current = null

      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onEnd)
      window.removeEventListener('pointercancel', onEnd)
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onEnd)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('touchend', onEnd)
      window.removeEventListener('touchcancel', onEnd)
      window.removeEventListener('blur', onEnd)

      if (captureTarget && pointerId != null) {
        try {
          if (captureTarget.hasPointerCapture?.(pointerId)) captureTarget.releasePointerCapture(pointerId)
        } catch {
          // Ignore release failures.
        }
      }

      document.documentElement.style.removeProperty(LIVE_WIDTH_CSS_VAR)
      document.body.style.cursor = previousCursor
      document.body.style.userSelect = previousSelect

      if (commit) {
        setPreferredWidth(latestWidth)
        writeStoredWidth(latestWidth)
        setResizing(false)
      }
    }

    const onEnd = () => cleanup(true)

    dragCleanupRef.current = () => cleanup(false)

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onEnd)
    window.addEventListener('touchmove', onTouchMove, { passive: true })
    window.addEventListener('touchend', onEnd)
    window.addEventListener('touchcancel', onEnd)
    window.addEventListener('blur', onEnd)
  }, [])

  const handlePointerDown = useCallback((event: ReactPointerEvent) => {
    if (event.button !== 0) return
    event.preventDefault()
    startDrag(event.clientX, event.currentTarget as HTMLElement, event.pointerId)
  }, [startDrag])

  const handleMouseDown = useCallback((event: ReactMouseEvent) => {
    if (event.button !== 0) return
    event.preventDefault()
    startDrag(event.clientX, event.currentTarget as HTMLElement)
  }, [startDrag])

  const handleTouchStart = useCallback((event: ReactTouchEvent) => {
    const touch = event.touches[0]
    if (!touch) return
    startDrag(touch.clientX, event.currentTarget as HTMLElement)
  }, [startDrag])

  const handleKeyDown = useCallback((event: KeyboardEvent) => {
    if (viewportRef.current < NARROW_VIEWPORT_BREAKPOINT) return
    const step = event.shiftKey ? KEYBOARD_BIG_STEP : KEYBOARD_STEP

    switch (event.key) {
      case 'ArrowLeft':
        event.preventDefault()
        setWidth(widthRef.current + step)
        break
      case 'ArrowRight':
        event.preventDefault()
        setWidth(widthRef.current - step)
        break
      case 'Home':
        event.preventDefault()
        setWidth(MIN_DRAWER_WIDTH)
        break
      case 'End':
        event.preventDefault()
        setWidth(maxWidthFor(viewportRef.current))
        break
      case '0':
        event.preventDefault()
        resetWidth()
        break
      default:
        break
    }
  }, [resetWidth, setWidth])

  return {
    width,
    minWidth: MIN_DRAWER_WIDTH,
    maxWidth,
    isNarrowViewport,
    resizable: !isNarrowViewport,
    resizing,
    setWidth,
    resetWidth,
    handlePointerDown,
    handleMouseDown,
    handleTouchStart,
    handleKeyDown,
  }
}
