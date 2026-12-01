import { useEffect } from 'react';

const WATCH_MS = 600;

interface Focusable {
  focus: () => void;
  input?: HTMLInputElement | null;
}

function elementOf(target: Focusable | HTMLElement | null): HTMLElement | null {
  if (!target) return null;
  if (target instanceof HTMLElement) return target;
  return target.input ?? null;
}

// Focus a dialog's first field as soon as it exists, and win it back if the dialog's own focus handling takes it during
// the open animation — but never steal it from another field the person already moved to.
export function useFocusWhenOpen(ref: { current: Focusable | HTMLElement | null }, open: boolean) {
  useEffect(() => {
    if (!open) return;

    const started = performance.now();
    let frame = 0;

    const tick = () => {
      const element = elementOf(ref.current);
      const active = document.activeElement as HTMLElement | null;
      const focusIsElsewhereInAField = active && active !== element && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA');

      if (element && active !== element && !focusIsElsewhereInAField) ref.current?.focus();
      if (performance.now() - started < WATCH_MS) frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [open, ref]);
}
