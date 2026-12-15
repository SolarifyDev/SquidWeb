import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as auth from 'utils/auth'
import {
  DEFAULT_DRAWER_WIDTH,
  MIN_DRAWER_WIDTH,
  NARROW_VIEWPORT_BREAKPOINT,
  useDrawerWidth,
} from './useDrawerWidth'

vi.mock('utils/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('utils/auth')>()
  return { ...actual, getAuthUser: vi.fn() }
})

function createMemoryStorage(): Storage {
  const store = new Map<string, string>()
  return {
    get length() { return store.size },
    clear() { store.clear() },
    getItem(key: string) { return store.has(key) ? store.get(key)! : null },
    key(index: number) { return [...store.keys()][index] ?? null },
    removeItem(key: string) { store.delete(key) },
    setItem(key: string, value: string) { store.set(key, String(value)) },
  }
}

describe('useDrawerWidth', () => {
  let origLocal: PropertyDescriptor | undefined
  let origInnerWidth: number

  beforeEach(() => {
    origLocal = Object.getOwnPropertyDescriptor(window, 'localStorage')
    origInnerWidth = window.innerWidth
    Object.defineProperty(window, 'localStorage', { value: createMemoryStorage(), configurable: true, writable: true })
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true, writable: true })
    vi.mocked(auth.getAuthUser).mockReturnValue({ id: 7, userName: 'admin', displayName: 'Admin' })
  })

  afterEach(() => {
    if (origLocal) Object.defineProperty(window, 'localStorage', origLocal)
    Object.defineProperty(window, 'innerWidth', { value: origInnerWidth, configurable: true, writable: true })
    vi.resetAllMocks()
  })

  it('startsAtDefaultWidthAndClampsBetweenMinAnd75vw', () => {
    const { result } = renderHook(() => useDrawerWidth())

    expect(result.current.width).toBe(DEFAULT_DRAWER_WIDTH)
    expect(result.current.minWidth).toBe(MIN_DRAWER_WIDTH)
    expect(result.current.maxWidth).toBe(Math.floor(1440 * 0.75))
    expect(result.current.resizable).toBe(true)

    act(() => result.current.setWidth(200))
    expect(result.current.width).toBe(MIN_DRAWER_WIDTH)

    act(() => result.current.setWidth(2000))
    expect(result.current.width).toBe(Math.floor(1440 * 0.75))
  })

  it('persistsWidthPerUserInLocalStorage', () => {
    const { result, unmount } = renderHook(() => useDrawerWidth())

    act(() => result.current.setWidth(620))
    expect(window.localStorage.getItem('squid:assistant:drawerWidth:v1:7')).toBe('620')
    unmount()

    const { result: reloaded } = renderHook(() => useDrawerWidth())
    expect(reloaded.current.width).toBe(620)

    vi.mocked(auth.getAuthUser).mockReturnValue({ id: 99, userName: 'other', displayName: 'Other' })
    const { result: otherUser } = renderHook(() => useDrawerWidth())
    expect(otherUser.current.width).toBe(DEFAULT_DRAWER_WIDTH)
  })

  it('usesFullWidthAndDisablesResizingOnNarrowViewports', () => {
    Object.defineProperty(window, 'innerWidth', { value: NARROW_VIEWPORT_BREAKPOINT - 40, configurable: true, writable: true })

    const { result } = renderHook(() => useDrawerWidth())

    expect(result.current.isNarrowViewport).toBe(true)
    expect(result.current.resizable).toBe(false)
    expect(result.current.width).toBe(NARROW_VIEWPORT_BREAKPOINT - 40)
  })

  it('supportsKeyboardResizingWithArrowHomeAndEndKeys', () => {
    const { result } = renderHook(() => useDrawerWidth())
    const start = result.current.width

    act(() => {
      result.current.handleKeyDown({ key: 'ArrowLeft', shiftKey: false, preventDefault: vi.fn() } as unknown as React.KeyboardEvent)
    })
    expect(result.current.width).toBeGreaterThan(start)

    act(() => {
      result.current.handleKeyDown({ key: 'Home', shiftKey: false, preventDefault: vi.fn() } as unknown as React.KeyboardEvent)
    })
    expect(result.current.width).toBe(MIN_DRAWER_WIDTH)

    act(() => {
      result.current.handleKeyDown({ key: 'End', shiftKey: false, preventDefault: vi.fn() } as unknown as React.KeyboardEvent)
    })
    expect(result.current.width).toBe(result.current.maxWidth)
  })

  it('updatesLiveCssVariableDuringDragAndCommitsWidthOnRelease', () => {
    const { result } = renderHook(() => useDrawerWidth())
    const start = result.current.width

    act(() => {
      result.current.handleMouseDown({ clientX: 900, button: 0, preventDefault: vi.fn() } as unknown as React.MouseEvent)
    })
    expect(result.current.resizing).toBe(true)

    act(() => {
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 780 }))
    })
    // Live width is applied via CSS variable during drag without committing state on every pixel.
    expect(document.documentElement.style.getPropertyValue('--sq-asst-drag-width')).toBe(`${start + 120}px`)
    expect(result.current.width).toBe(start)

    act(() => {
      window.dispatchEvent(new MouseEvent('mouseup'))
    })
    expect(result.current.resizing).toBe(false)
    expect(result.current.width).toBe(start + 120)
    expect(document.documentElement.style.getPropertyValue('--sq-asst-drag-width')).toBe('')
    expect(window.localStorage.getItem('squid:assistant:drawerWidth:v1:7')).toBe(String(start + 120))
  })

  it('cleansUpListenersAndBodyStylesWhenInterruptedByBlurOrUnmount', () => {
    const { result, unmount } = renderHook(() => useDrawerWidth())

    act(() => {
      result.current.handleMouseDown({ clientX: 900, button: 0, preventDefault: vi.fn() } as unknown as React.MouseEvent)
    })
    expect(document.body.style.userSelect).toBe('none')

    act(() => {
      window.dispatchEvent(new Event('blur'))
    })
    expect(result.current.resizing).toBe(false)
    expect(document.body.style.userSelect).toBe('')
    expect(document.body.style.cursor).toBe('')

    act(() => {
      result.current.handleMouseDown({ clientX: 900, button: 0, preventDefault: vi.fn() } as unknown as React.MouseEvent)
    })
    expect(document.body.style.userSelect).toBe('none')

    unmount()
    expect(document.body.style.userSelect).toBe('')
    expect(document.body.style.cursor).toBe('')
  })

  it('capturesAndReleasesPointerDuringPointerDragAndOnBlur', () => {
    const { result } = renderHook(() => useDrawerWidth())
    const start = result.current.width
    const target = {
      setPointerCapture: vi.fn(),
      hasPointerCapture: vi.fn(() => true),
      releasePointerCapture: vi.fn(),
      setAttribute: vi.fn(),
    }

    act(() => {
      result.current.handlePointerDown({
        clientX: 900,
        button: 0,
        pointerId: 42,
        preventDefault: vi.fn(),
        currentTarget: target,
      } as unknown as React.PointerEvent)
    })
    expect(target.setPointerCapture).toHaveBeenCalledWith(42)

    act(() => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 800 }))
    })
    expect(document.documentElement.style.getPropertyValue('--sq-asst-drag-width')).toBe(`${start + 100}px`)
    expect(target.setAttribute).toHaveBeenCalledWith('aria-valuenow', String(start + 100))

    act(() => {
      window.dispatchEvent(new Event('pointerup'))
    })
    expect(target.hasPointerCapture).toHaveBeenCalledWith(42)
    expect(target.releasePointerCapture).toHaveBeenCalledWith(42)
    expect(result.current.width).toBe(start + 100)

    // Blur also releases active pointer capture.
    act(() => {
      result.current.handlePointerDown({
        clientX: 900,
        button: 0,
        pointerId: 43,
        preventDefault: vi.fn(),
        currentTarget: target,
      } as unknown as React.PointerEvent)
    })
    expect(target.setPointerCapture).toHaveBeenCalledWith(43)

    act(() => {
      window.dispatchEvent(new Event('blur'))
    })
    expect(target.releasePointerCapture).toHaveBeenCalledWith(43)
  })
})
