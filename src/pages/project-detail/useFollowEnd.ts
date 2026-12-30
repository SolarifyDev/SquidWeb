import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { scrollerOf } from './LogLines';

/** This close to the end counts as being there. */
const NEAR_END_PX = 32;

/** How long the last lines of a log that is over may take to be drawn. */
export const SETTLE_MS = 1000;

/**
 * Keeps the end of a growing log in sight. Scrolling up stops it, reaching the end starts it again. The log moves at once, not smoothly: with
 * new lines ten times a second a smooth scroll never arrives. When `active` ends with the log still there, its last lines are brought in sight too.
 */
export function useFollowEnd(log: RefObject<HTMLElement>, active: boolean) {
  const [following, setFollowing] = useState(true);
  const isFollowing = useRef(true);
  const wasActive = useRef(false);

  const set = useCallback((next: boolean) => {
    isFollowing.current = next;
    setFollowing(next);
  }, []);

  const toEnd = useCallback(() => {
    const scroller = scrollerOf(log.current);
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [log]);

  useEffect(() => {
    const isEnding = !active && wasActive.current;
    wasActive.current = active;

    const scroller = active || isEnding ? scrollerOf(log.current) : null;
    if (!scroller || !log.current) return;

    let top = scroller.scrollTop;
    const onScroll = () => {
      const wentUp = scroller.scrollTop < top;
      top = scroller.scrollTop;

      if (scroller.scrollHeight - top - scroller.clientHeight <= NEAR_END_PX) set(true);
      else if (wentUp) set(false);
    };
    const growth = new ResizeObserver(() => { if (isFollowing.current) toEnd(); });

    scroller.addEventListener('scroll', onScroll, { passive: true });
    growth.observe(log.current);
    const stop = () => {
      scroller.removeEventListener('scroll', onScroll);
      growth.disconnect();
    };
    if (!isEnding) return stop;

    if (isFollowing.current) toEnd();
    const settled = setTimeout(stop, SETTLE_MS);
    return () => {
      clearTimeout(settled);
      stop();
    };
  }, [log, active, set, toEnd]);

  const follow = useCallback((next: boolean) => {
    set(next);
    if (next) toEnd();
  }, [set, toEnd]);

  return { following, follow };
}
