import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOVER_CLOSE_DELAY_MS, HOVER_OPEN_DELAY_MS, useHoverIntent } from './useHoverIntent';

describe('useHoverIntent', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

  it('opens only after the pointer rests on the trigger', () => {
    const { result } = renderHook(() => useHoverIntent());

    act(() => result.current.handlers.onMouseEnter());
    advance(HOVER_OPEN_DELAY_MS - 1);
    expect(result.current.open).toBe(false);

    advance(1);
    expect(result.current.open).toBe(true);
  });

  it('never opens when the pointer only passes through', () => {
    const { result } = renderHook(() => useHoverIntent());

    act(() => result.current.handlers.onMouseEnter());
    advance(50);
    act(() => result.current.handlers.onMouseLeave());
    advance(1000);

    expect(result.current.open).toBe(false);
  });

  it('stays open while moving from the trigger into the flyout', () => {
    const { result } = renderHook(() => useHoverIntent());

    act(() => result.current.handlers.onMouseEnter());
    advance(HOVER_OPEN_DELAY_MS);
    act(() => result.current.handlers.onMouseLeave());
    advance(HOVER_CLOSE_DELAY_MS - 50);
    act(() => result.current.handlers.onMouseEnter());
    advance(1000);

    expect(result.current.open).toBe(true);
  });

  it('opens at once on keyboard focus and closes immediately on demand', () => {
    const { result } = renderHook(() => useHoverIntent());

    act(() => result.current.handlers.onFocus());
    advance(0);
    expect(result.current.open).toBe(true);

    act(() => result.current.close());
    expect(result.current.open).toBe(false);
  });
});
