import type { ServerTaskActivityNodeDto, ServerTaskDetailsDto, ServerTaskLogElementDto, ServerTaskSummaryDto } from 'pages/apis/serverTask';
import { chronologicalLogs } from './deploymentTaskModel';

type LiveStep = Omit<ServerTaskActivityNodeDto, 'logElements' | 'children'>;
type LiveLine = ServerTaskLogElementDto & { activityNodeId: number | null };

/** The parts of an event of `GET /v2/tasks/{id}/events`: only what changed, each item whole. */
export interface TaskUpdate {
  resumed?: boolean;
  state?: Partial<ServerTaskSummaryDto>;
  steps?: LiveStep[];
  interruptions?: { id: number; isPending: boolean; lastModifiedDate: string }[];
  lines?: LiveLine[];
}

/** A task as the page shows it. Lines are kept in the order they are shown; a step that did not change keeps its identity, so only what changed is drawn again. */
export interface HeldTask {
  details: ServerTaskDetailsDto;
  /** Every line up to this one is held; a stream goes on after it. */
  cursor: number;
  /** Changes whenever a person is asked something, takes it on or answers. */
  interruptionsKey: string;
  /** Lines whose step has not been seen yet: its event comes next. */
  waiting: LiveLine[];
}

const isActiveState = (state: string) => ['Pending', 'Executing', 'Cancelling', 'Paused', 'Suspended'].includes(state);

/** History imported from Octopus never changes. */
export const isStillChanging = (task: ServerTaskSummaryDto) => !task.isImported && isActiveState(task.state);

/** Nothing more comes: the run writes its last line after the task's state, and ends the task's own node after that line. */
export const isOver = ({ task, activityLogs }: ServerTaskDetailsDto) => !isStillChanging(task) && (Boolean(task.isImported) || ![1, 'Running'].includes(activityLogs?.[0]?.status as number | string));

const inShownOrder = (nodes: ServerTaskActivityNodeDto[]): ServerTaskActivityNodeDto[] =>
  nodes.map((node) => ({ ...node, logElements: chronologicalLogs(node.logElements ?? []), children: inShownOrder(node.children ?? []) }));

export function hold(details: ServerTaskDetailsDto): HeldTask {
  return { details: { ...details, activityLogs: inShownOrder(details.activityLogs ?? []) }, cursor: details.lastSequenceNumber ?? 0, interruptionsKey: '', waiting: [] };
}

function interruptionsKey(held: string, changed: TaskUpdate['interruptions']): string {
  if (!changed?.length) return held;

  const items = new Map(held.split('|').filter(Boolean).map((item) => [item.split('=')[0], item]));
  for (const { id, isPending, lastModifiedDate } of changed) items.set(String(id), `${id}=${isPending}@${lastModifiedDate}`);
  return [...items.values()].join('|');
}

// Lines are held by time, so the last one need not have the highest number. A line with a number below the highest may be held already, or belong further up.
function addLines(held: ServerTaskLogElementDto[], added: ServerTaskLogElementDto[]): ServerTaskLogElementDto[] {
  const highest = held.reduce((most, line) => Math.max(most, line.sequenceNumber), 0);
  if (added.every((line) => line.sequenceNumber > highest)) return held.concat(added);

  const known = new Set(held.map((line) => line.id));
  const fresh = added.filter((line) => !known.has(line.id));
  return fresh.length ? chronologicalLogs(held.concat(fresh)) : held;
}

/** The task as it was just read, with the lines held before: an answer brings only the last `tail` lines of each step. */
export function applyAnswer(held: HeldTask, details: ServerTaskDetailsDto, tail?: number): HeldTask {
  const answer = hold(details);
  const before = new Map<number, ServerTaskLogElementDto[]>();
  const collect = (nodes: ServerTaskActivityNodeDto[]) => nodes.forEach((node) => { if (node.logElements.length) before.set(node.id, node.logElements); collect(node.children); });
  collect(held.details.activityLogs);

  // A step whose lines were cut off, none of them held: there may be more between. The stream still has to bring those.
  let hasGap = tail == null;
  const withHeld = (nodes: ServerTaskActivityNodeDto[]): ServerTaskActivityNodeDto[] => nodes.map((node) => {
    const own = before.get(node.id) ?? [];
    before.delete(node.id);
    const known = new Set(own.map((line) => line.id));
    if (tail != null && node.logElements.length >= tail && !node.logElements.some((line) => known.has(line.id))) hasGap = true;

    return { ...node, logElements: addLines(own, node.logElements), children: withHeld(node.children) };
  });
  const activityLogs = withHeld(answer.details.activityLogs);
  // The stream may have brought a step after this answer was written; it brings the step again, but not its lines.
  const waiting = [...held.waiting, ...[...before].flatMap(([activityNodeId, lines]) => lines.map((line) => ({ ...line, activityNodeId })))];
  const merged = { ...held, details: { ...answer.details, activityLogs }, cursor: hasGap ? held.cursor : Math.max(held.cursor, answer.cursor), waiting };

  return waiting.length ? applyUpdate(merged, {}) : merged;
}

/** With no more than the last `count` lines of each step, for a page that shows no more. */
export function lastLines(held: HeldTask, count: number): HeldTask {
  const cut = (nodes: ServerTaskActivityNodeDto[]): ServerTaskActivityNodeDto[] => {
    const next = nodes.map((node) => {
      const children = cut(node.children);
      const isLong = node.logElements.length > count;
      return !isLong && children === node.children ? node : { ...node, children, logElements: isLong ? node.logElements.slice(-count) : node.logElements };
    });
    return next.every((node, i) => node === nodes[i]) ? nodes : next;
  };

  return { ...held, details: { ...held.details, activityLogs: cut(held.details.activityLogs) } };
}

export function applyUpdate(held: HeldTask, update: TaskUpdate): HeldTask {
  const roots = held.details.activityLogs;
  const steps = new Map(update.steps?.map((step) => [step.id, step]));

  const known = new Set<number>();
  const collect = (nodes: ServerTaskActivityNodeDto[]) => nodes.forEach((node) => { known.add(node.id); collect(node.children); });
  collect(roots);
  const added = [...steps.values()].filter((step) => !known.has(step.id));

  // What belongs to no step is the task's own: it is shown at the top.
  const top = roots[0]?.id ?? added.find((step) => step.parentId == null)?.id;
  const lines = new Map<number, LiveLine[]>();
  const waiting: LiveLine[] = [];

  for (const line of [...held.waiting, ...(update.lines ?? [])]) {
    const home = line.activityNodeId ?? top;
    if (home == null || (!known.has(home) && !steps.has(home))) waiting.push(line);
    else if (lines.has(home)) lines.get(home)!.push(line);
    else lines.set(home, [line]);
  }

  const grow = (nodes: ServerTaskActivityNodeDto[], parentId: number | null): ServerTaskActivityNodeDto[] => {
    const next = nodes.map((node) => {
      const step = steps.get(node.id);
      const more = lines.get(node.id);
      const children = grow(node.children, node.id);

      return !step && !more && children === node.children ? node : { ...node, ...step, children, logElements: more ? addLines(node.logElements, more) : node.logElements };
    });

    for (const step of added) if ((step.parentId ?? null) === parentId) next.push({ ...step, logElements: lines.get(step.id) ?? [], children: grow([], step.id) });

    return next.length === nodes.length && next.every((node, i) => node === nodes[i]) ? nodes : next;
  };

  return {
    details: { ...held.details, task: { ...held.details.task, ...update.state }, activityLogs: grow(roots, null) },
    cursor: Math.max(held.cursor, update.lines?.at(-1)?.sequenceNumber ?? 0),
    interruptionsKey: interruptionsKey(held.interruptionsKey, update.interruptions),
    waiting,
  };
}
