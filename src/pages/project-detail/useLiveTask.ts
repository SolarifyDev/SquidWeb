import { useCallback, useEffect, useRef, useState } from 'react';
import { getServerTaskDetails, serverTaskEventsPath, type GetServerTaskDetailsParams, type ServerTaskDetailsDto } from 'pages/apis/serverTask';
import { pause } from 'utils/followLive';
import { ASK_MS, followWork, isRefusal, whileInSight, type LiveConnection } from 'utils/followWork';
import { applyAnswer, applyUpdate, hold, isOver, isStillChanging, lastLines, type HeldTask, type TaskUpdate } from './liveTask';

/** How a task is followed. A page that is about the task leaves this out. */
export interface FollowManner {
  /** Holds no more than the last `tail` lines of each step: this page shows no more. */
  keepsOnlyTail?: boolean;
}

export interface FollowTask {
  taskId: number;
  params: GetServerTaskDetailsParams;
  /** What the page holds already and goes on from; read first without it. */
  held: HeldTask | null;
  signal: AbortSignal;
  onHeld: (held: HeldTask) => void;
  onConnection: (connection: LiveConnection) => void;
  /** The first read did not work. It is tried again unless it was refused. */
  onLoadFailed: () => void;
  manner: FollowManner;
}

/** Follows a task until nothing more comes from it. */
export async function followTask({ taskId, params, held, signal, onHeld, onConnection, onLoadFailed, manner }: FollowTask): Promise<void> {
  const keep = (next: HeldTask) => {
    held = manner.keepsOnlyTail && params.tail ? lastLines(next, params.tail) : next;
    if (!signal.aborted) onHeld(held);
  };

  let isShown = held != null;
  let hasFailed = false;
  let isDone = false;

  const refuse = () => {
    isDone = true;
    if (isShown) onConnection('refused');
  };

  const read = async () => {
    try {
      keep(hold(await (hasFailed ? getServerTaskDetails(taskId, params, { silentLoading: true }) : getServerTaskDetails(taskId, params))));
      isShown = true;
    } catch (error) {
      if (signal.aborted) return;
      if (!isShown && !hasFailed) onLoadFailed();
      hasFailed = true;
      if (isRefusal(error)) return refuse();
      if (isShown) onConnection('reconnecting');
      await pause(ASK_MS, signal);
    }
  };

  while (!signal.aborted && !isDone) {
    if (!held) {
      await read();
      if (!held) continue;
    }
    if (isOver(held.details)) return;

    const round = new AbortController();
    const endRound = () => round.abort();
    signal.addEventListener('abort', endRound);

    try {
      const outcome = await followWork({
        path: serverTaskEventsPath(taskId),
        after: () => held?.cursor ?? 0,
        signal: round.signal,
        onConnection,
        ask: () => getServerTaskDetails(taskId, params, { silentLoading: true }),
        onAnswer: (details) => {
          // The last line is written after the final state: a task that had ended before this answer is complete now.
          const hadEnded = held != null && !isStillChanging(held.details.task);
          keep(held ? applyAnswer(held, details, params.tail) : hold(details));
          if (!hadEnded && !isOver(details)) return;
          isDone = true;
          endRound();
        },
        onEvent: (name, data) => {
          // The server cannot go on from what is held (its database went back, say): start over.
          if (name === 'snapshot' && !(data as TaskUpdate).resumed) {
            held = null;
            endRound();
          } else if (held) {
            keep(applyUpdate(held, data as TaskUpdate));
          }
        },
      });

      if (outcome === 'finished') return;
    } catch (error) {
      if (!isRefusal(error)) throw error;
      refuse();
    } finally {
      signal.removeEventListener('abort', endRound);
    }
  }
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

export function useLiveTask(taskId: number | null, { verbose, tail }: GetServerTaskDetailsParams, first: FirstRead | null, onLoadFailed: () => void, { keepsOnlyTail = false }: FollowManner = {}): LiveTask {
  const [held, setHeld] = useState<HeldTask | null>(null);
  const [connection, setConnection] = useState<LiveConnection>('live');
  const [start, setStart] = useState(0);
  // What is held, and for which question; another question starts from nothing.
  const base = useRef<{ question: string; held: HeldTask | null }>({ question: '', held: null });
  const failed = useRef(onLoadFailed);
  failed.current = onLoadFailed;
  const firstRead = useRef(first);
  firstRead.current = first;

  useEffect(() => {
    if (taskId == null) return;

    const leaving = new AbortController();
    const question = questionOf(taskId, { verbose, tail });
    if (base.current.question !== question) {
      const { params, held: known } = firstRead.current ?? {};
      base.current = { question, held: params && known && questionOf(known.details.task.id, params) === question ? known : null };
    }

    void whileInSight(leaving.signal, (signal) => followTask({
      taskId,
      params: { verbose, tail },
      held: base.current.held,
      signal,
      onHeld: (next) => {
        base.current.held = next;
        setHeld(next);
      },
      onConnection: (next) => { if (!leaving.signal.aborted) setConnection(next); },
      onLoadFailed: () => failed.current(),
      manner: { keepsOnlyTail },
    }));

    return () => leaving.abort();
  }, [taskId, verbose, tail, start, keepsOnlyTail]);

  const refresh = useCallback(async () => {
    if (taskId == null) return null;

    const question = questionOf(taskId, { verbose, tail });
    const details = await getServerTaskDetails(taskId, { verbose, tail });
    if (base.current.question !== question) return details;

    // The stream goes on from this answer: it brings whatever happened since.
    base.current.held = base.current.held ? applyAnswer(base.current.held, details, tail) : hold(details);
    setHeld(base.current.held);
    setStart((n) => n + 1);
    return details;
  }, [taskId, verbose, tail]);

  return { held: held?.details.task.id === taskId ? held : null, connection, refresh };
}
