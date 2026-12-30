import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { subscribeInFlight } from 'utils/request';
import {
  initialLoadingState,
  reduceLoading,
  type LoadingState,
} from 'utils/loadingProgress';
import './topProgressBar.css';

const FADE_OUT_MS = 360;

// The browser glides between ticks by itself. A tick per frame would take time from the very page that is loading.
const TICK_MS = 100;

// Thin adapter over the pure state machine in utils/loadingProgress: it owns no logic beyond
// feeding the reducer three event sources — navigation, request telemetry, and a clock —
// and rendering a refined, non-retracting optical progress filament.
const TopProgressBar: React.FC = () => {
  const location = useLocation();
  const stateRef = useRef<LoadingState>(initialLoadingState);
  const [view, setView] = useState({ width: 0, visible: false, shimmer: false });
  const [displayWidth, setDisplayWidth] = useState(0);
  const [animateWidth, setAnimateWidth] = useState(true);
  const tickTimerRef = useRef<number>();
  const resetTimerRef = useRef<number>();

  // One ref-held dispatch so the effects below never need to re-subscribe when state changes.
  const dispatchRef = useRef<(event: Parameters<typeof reduceLoading>[1]) => void>();

  if (!dispatchRef.current) {
    const pump = () => {
      dispatchRef.current?.({ type: 'tick', at: performance.now() });

      // Stop scheduling once the machine is back at rest; the next navigation or request
      // restarts the loop. An idle app therefore costs nothing.
      if (stateRef.current.phase === 'idle') {
        tickTimerRef.current = undefined;
        return;
      }

      tickTimerRef.current = window.setTimeout(pump, TICK_MS);
    };

    dispatchRef.current = (event) => {
      const next = reduceLoading(stateRef.current, event);

      if (next !== stateRef.current) {
        stateRef.current = next;
        setView((prev) =>
          prev.width === next.width && prev.visible === next.visible && prev.shimmer === next.shimmer
            ? prev
            : { width: next.width, visible: next.visible, shimmer: next.shimmer },
        );
      }

      if (stateRef.current.phase !== 'idle' && tickTimerRef.current == null) {
        tickTimerRef.current = window.setTimeout(pump, TICK_MS);
      }
    };
  }

  // Keep width parked at its final value during opacity fade-out (never rubber-bands backward to 0%).
  useEffect(() => {
    if (resetTimerRef.current != null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = undefined;
    }

    if (view.visible) {
      setAnimateWidth(true);
      setDisplayWidth(Math.max(view.width, 6));
      return;
    }

    resetTimerRef.current = window.setTimeout(() => {
      setAnimateWidth(false);
      setDisplayWidth(0);
    }, FADE_OUT_MS);
  }, [view.visible, view.width]);

  useEffect(() => {
    return subscribeInFlight((stats) => {
      dispatchRef.current?.({ type: 'stats', at: performance.now(), stats });
    });
  }, []);

  useEffect(() => {
    dispatchRef.current?.({ type: 'navigate', at: performance.now() });
  }, [location.key]);

  useEffect(() => {
    return () => {
      if (tickTimerRef.current != null) window.clearTimeout(tickTimerRef.current);
      if (resetTimerRef.current != null) window.clearTimeout(resetTimerRef.current);
    };
  }, []);

  const nearComplete = displayWidth >= 99.5;
  const transition = animateWidth ? 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none';

  return (
    <div
      className="sq-progress-track"
      style={{ opacity: view.visible ? 1 : 0 }}
      aria-hidden="true"
    >
      <div className="sq-progress-rail" />
      <div className="sq-progress-beam" style={{ transform: `scaleX(${displayWidth / 100})`, transition }}>
        {view.visible && (
          <div className="sq-progress-sheen" data-slow={view.shimmer ? 'true' : 'false'} />
        )}
      </div>
      <div className="sq-progress-tip" style={{ transform: `translateX(${displayWidth}%)`, transition }}>
        <div
          className="sq-progress-bloom"
          style={{ opacity: view.visible && !nearComplete ? 1 : 0 }}
        />
        <div
          className="sq-progress-head"
          style={{ opacity: view.visible && !nearComplete ? 1 : 0 }}
        />
      </div>
    </div>
  );
};

export default TopProgressBar;
