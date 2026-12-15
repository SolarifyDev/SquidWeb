import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type TouchEvent as ReactTouchEvent } from 'react'
import { getAuthUser } from 'utils/auth'

export const DEFAULT_DRAWER_WIDTH = 480
export const MIN_DRAWER_WIDTH = 380
export const MAX_DRAWER_RATIO = 0.75
export const NARROW_VIEWPORT_BREAKPOINT = 640
export const SIDEBAR_SPLIT_MIN_WIDTH = 720
const KEYBOARD_STEP = 24
const KEYBOARD_BIG_STEP = 64
const STORAGE_PREFIX = 'squid:assistant:drawerWidth:v1:'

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
  handleMouseDown: (event: ReactMouseEvent) => void
  handleTouchStart: (event: ReactTouchEvent) => void
  handleKeyDown: (event: KeyboardEvent) => void
}

/**
 * Manages the resizable assistant drawer width:
 * - Persisted in localStorage per authenticated user.
 * - Clamped between 380px and 75vw.
 * - Full-width and non-resizable on narrow viewports (< 640px).
 * - Supports mouse/touch left-edge drag and keyboard resizing.
 */
export function useDrawerWidth(): DrawerWidthControl {
  const [viewportWidth, setViewportWidth] = useState<number>(getViewportWidth)
  const [preferredWidth, setPreferredWidth] = useState<number>(() => readStoredWidth() ?? DEFAULT_DRAWER_WIDTH)
  const [resizing, setResizing] = useState(false)

  const viewportRef = useRef(viewportWidth)
  viewportRef.current = viewportWidth
  const widthRef = useRef(preferredWidth)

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

  const setWidth = useCallback((next: number) => {
    const clamped = clampWidth(next, viewportRef.current)
    setPreferredWidth(clamped)
    writeStoredWidth(clamped)
  }, [])

  const resetWidth = useCallback(() => {
    setWidth(DEFAULT_DRAWER_WIDTH)
  }, [setWidth])

  const startDrag = useCallback((startX: number) => {
    if (viewportRef.current < NARROW_VIEWPORT_BREAKPOINT) return

    const startWidth = widthRef.current
    let latestWidth = startWidth

    setResizing(true)
    const previousCursor = document.body.style.cursor
    const previousSelect = document.body.style.userSelect
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'

    const moveTo = (clientX: number) => {
      // Right-anchored drawer: dragging left (smaller clientX) widens it.
      const next = clampWidth(startWidth + (startX - clientX), viewportRef.current)
      latestWidth = next
      setPreferredWidth(next)
    }

    const onMouseMove = (event: MouseEvent) => moveTo(event.clientX)
    const onTouchMove = (event: TouchEvent) => {
      const touch = event.touches[0]
      if (touch) moveTo(touch.clientX)
    }

    const finish = () => {
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', finish)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('touchend', finish)
      window.removeEventListener('touchcancel', finish)
      document.body.style.cursor = previousCursor
      document.body.style.userSelect = previousSelect
      setResizing(false)
      writeStoredWidth(latestWidth)
    }

    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', finish)
    window.addEventListener('touchmove', onTouchMove, { passive: true })
    window.addEventListener('touchend', finish)
    window.addEventListener('touchcancel', finish)
  }, [])

  const handleMouseDown = useCallback((event: ReactMouseEvent) => {
    if (event.button !== 0) return
    event.preventDefault()
    startDrag(event.clientX)
  }, [startDrag])

  const handleTouchStart = useCallback((event: ReactTouchEvent) => {
    const touch = event.touches[0]
    if (!touch) return
    startDrag(touch.clientX)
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
    handleMouseDown,
    handleTouchStart,
    handleKeyDown,
  }
}
