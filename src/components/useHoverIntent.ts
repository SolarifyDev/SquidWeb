import { useCallback, useEffect, useRef, useState } from 'react';

export const HOVER_OPEN_DELAY_MS = 120;
export const HOVER_CLOSE_DELAY_MS = 200;

export interface HoverIntentHandlers {
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onFocus: () => void;
  onBlur: () => void;
}

// Opens only when the pointer rests (not when it passes through on the way elsewhere) and closes with a short grace period,
// so moving from the trigger into the flyout never drops it. Spread the same handlers on the trigger and the flyout.
export function useHoverIntent(openDelay = HOVER_OPEN_DELAY_MS, closeDelay = HOVER_CLOSE_DELAY_MS): { open: boolean; close: () => void; handlers: HoverIntentHandlers } {
  const [open, setOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  const schedule = useCallback((next: boolean, delay: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(next), delay);
  }, []);

  const close = useCallback(() => {
    window.clearTimeout(timer.current);
    setOpen(false);
  }, []);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const handlers: HoverIntentHandlers = {
    onMouseEnter: () => schedule(true, open ? 0 : openDelay),
    onMouseLeave: () => schedule(false, closeDelay),
    onFocus: () => schedule(true, 0),
    onBlur: () => schedule(false, closeDelay),
  };

  return { open, close, handlers };
}
