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
  /** The last line held; a stream goes on after it. */
  cursor: number;
  /** Changes whenever a person is asked something, takes it on or answers. */
  interruptionsKey: string;
  /** Lines whose step has not been seen yet: its event comes next. */
  waiting: LiveLine[];
}

const isActiveState = (state: string) => ['Pending', 'Executing', 'Cancelling', 'Paused', 'Suspended'].includes(state);

/** History imported from Octopus never changes. */
export const isStillChanging = (task: ServerTaskSummaryDto) => !task.isImported && isActiveState(task.state);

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

// A line stored late has a number below the last one; only then is it worth looking for it among those held.
function appendLines(held: ServerTaskLogElementDto[], added: LiveLine[]): ServerTaskLogElementDto[] {
  const last = held.at(-1)?.sequenceNumber ?? 0;
  const known = added.some((line) => line.sequenceNumber <= last) ? new Set(held.map((line) => line.id)) : null;

  return held.concat(known ? added.filter((line) => !known.has(line.id)) : added);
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

      return !step && !more && children === node.children ? node : { ...node, ...step, children, logElements: more ? appendLines(node.logElements, more) : node.logElements };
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
