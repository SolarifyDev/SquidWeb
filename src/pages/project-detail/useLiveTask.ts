import { useCallback, useEffect, useRef, useState } from 'react';
import { getServerTaskDetails, serverTaskEventsPath, type GetServerTaskDetailsParams, type ServerTaskDetailsDto } from 'pages/apis/serverTask';
import { followLive, pause } from 'utils/followLive';
import { applyUpdate, hold, isStillChanging, type HeldTask, type TaskUpdate } from './liveTask';

export const POLL_INTERVAL_MS = 3000;
/** How long a page that has to ask waits before it tries the stream again. */
export const RETRY_STREAM_MS = 60_000;
/** A page out of sight gives its connection back after this long: without HTTP/2 a browser has only six for one server. */
export const HIDDEN_MS = 10_000;

/** `asking`: there is no stream, so the page reads the task every few seconds. */
export type LiveConnection = 'live' | 'reconnecting' | 'asking';

export interface FollowTask {
  taskId: number;
  params: GetServerTaskDetailsParams;
  /** What the page holds already and goes on from; read first without it. */
  held: HeldTask | null;
  signal: AbortSignal;
  onHeld: (held: HeldTask) => void;
  onConnection: (connection: LiveConnection) => void;
}

/** Follows a task's stream until it is finished. Until the stream brings its first event, and whenever there is none, the task is read every few seconds instead. */
export async function followTask({ taskId, params, held, signal, onHeld, onConnection }: FollowTask): Promise<void> {
  const keep = (next: HeldTask) => {
    held = next;
    if (!signal.aborted) onHeld(next);
  };

  while (!signal.aborted) {
    if (!held) keep(hold(await getServerTaskDetails(taskId, params)));
    if (!held || !isStillChanging(held.details.task)) return;

    const round = new AbortController();
    const endRound = () => round.abort();
    signal.addEventListener('abort', endRound);

    const ask = () => {
      const asking = new AbortController();
      const timer = window.setInterval(() => {
        getServerTaskDetails(taskId, params, { silentLoading: true })
          .then((details) => {
            // An answer that was on its way when the stream took over is older than what the stream brought.
            if (asking.signal.aborted || round.signal.aborted) return;
            keep(hold(details));
            if (!isStillChanging(details.task)) endRound();
          })
          .catch(() => { /* the next one may do better */ });
      }, POLL_INTERVAL_MS);
      asking.signal.addEventListener('abort', () => window.clearInterval(timer));
      round.signal.addEventListener('abort', () => window.clearInterval(timer));
      return asking;
    };

    const asking = ask();
    const outcome = await followLive({
      path: serverTaskEventsPath(taskId),
      after: held.cursor,
      signal: round.signal,
      onLost: () => { if (asking.signal.aborted) onConnection('reconnecting'); },
      onEvent: (name, data) => {
        asking.abort();
        onConnection('live');

        // The server cannot go on from what is held (its database went back, say): start over.
        if (name === 'snapshot' && !(data as TaskUpdate).resumed) {
          held = null;
          endRound();
        } else if (held) {
          keep(applyUpdate(held, data as TaskUpdate));
        }
      },
    });

    if (outcome === 'unavailable') {
      onConnection('asking');
      if (asking.signal.aborted) ask();
      await pause(RETRY_STREAM_MS * (0.75 + Math.random() / 2), round.signal);
    }

    endRound();
    signal.removeEventListener('abort', endRound);
    if (outcome === 'finished') return;
  }
}

/** False once the page has been out of sight for a while; true again at once. */
function useInSight(): boolean {
  const [inSight, setInSight] = useState(true);

  useEffect(() => {
    let timer: number | undefined;
    const look = () => {
      window.clearTimeout(timer);
      if (document.hidden) timer = window.setTimeout(() => setInSight(false), HIDDEN_MS);
      else setInSight(true);
    };

    look();
    document.addEventListener('visibilitychange', look);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, []);

  return inSight;
}

/** A task that came with something else the page read, and what was asked for: it need not be read again. */
export interface FirstRead {
  params: GetServerTaskDetailsParams;
  held: HeldTask;
}

const questionOf = (taskId: number, { verbose, tail }: GetServerTaskDetailsParams) => `${taskId}|${verbose}|${tail}`;

interface LiveTask {
  held: HeldTask | null;
  connection: LiveConnection;
  /** Reads the task now, for a change this person made: without a stream it would show only at the next read. */
  refresh: () => Promise<ServerTaskDetailsDto | null>;
}

export function useLiveTask(taskId: number | null, { verbose, tail }: GetServerTaskDetailsParams, first: FirstRead | null, onLoadFailed: () => void): LiveTask {
  const [held, setHeld] = useState<HeldTask | null>(null);
  const [connection, setConnection] = useState<LiveConnection>('live');
  const [start, setStart] = useState(0);
  const inSight = useInSight();
  // What is held, and for which question; another question starts from nothing.
  const base = useRef<{ question: string; held: HeldTask | null }>({ question: '', held: null });
  const failed = useRef(onLoadFailed);
  failed.current = onLoadFailed;
  const firstRead = useRef(first);
  firstRead.current = first;

  useEffect(() => {
    if (taskId == null || !inSight) return;

    const leaving = new AbortController();
    const question = questionOf(taskId, { verbose, tail });
    if (base.current.question !== question) {
      const { params, held: known } = firstRead.current ?? {};
      base.current = { question, held: params && known && questionOf(known.details.task.id, params) === question ? known : null };
    }

    followTask({
      taskId,
      params: { verbose, tail },
      held: base.current.held,
      signal: leaving.signal,
      onHeld: (next) => {
        base.current.held = next;
        setHeld(next);
      },
      onConnection: (next) => { if (!leaving.signal.aborted) setConnection(next); },
    }).catch(() => { if (!leaving.signal.aborted) failed.current(); });

    return () => leaving.abort();
  }, [taskId, verbose, tail, start, inSight]);

  const refresh = useCallback(async () => {
    if (taskId == null) return null;

    const question = questionOf(taskId, { verbose, tail });
    const details = await getServerTaskDetails(taskId, { verbose, tail });
    if (base.current.question !== question) return details;

    // The stream goes on from this answer: it brings whatever happened since.
    base.current.held = hold(details);
    setHeld(base.current.held);
    setStart((n) => n + 1);
    return details;
  }, [taskId, verbose, tail]);

  return { held: held?.details.task.id === taskId ? held : null, connection, refresh };
}
