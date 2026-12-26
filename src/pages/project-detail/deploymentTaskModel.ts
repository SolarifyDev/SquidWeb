import { deploymentStatusTone, type DeploymentStatusTone } from 'components/deployments/DeploymentStatusIcon';
import type { DeploymentActivityLogNodeStatusValue, DeploymentActivityLogNodeTypeValue, ServerTaskActivityNodeDto, ServerTaskLogCategoryValue } from 'pages/apis/serverTask';

export type TaskNodeStatus = 'Pending' | 'Running' | 'Success' | 'Failed' | 'Unknown';

const NODE_TONE: Record<TaskNodeStatus, DeploymentStatusTone> = { Pending: 'queued', Running: 'running', Success: 'success', Failed: 'failed', Unknown: 'unknown' };

export function nodeTone(status: TaskNodeStatus): DeploymentStatusTone {
  return NODE_TONE[status];
}

// Suspended is the server's word for a task held at an interruption; it reads the same as paused to a person.
export function taskTone(state: string | null | undefined, hasPendingInterruptions: boolean): DeploymentStatusTone {
  return deploymentStatusTone(state === 'Suspended' ? 'Paused' : state, { hasPendingInterruptions });
}

const TONE_HEADLINE: Record<DeploymentStatusTone, string> = {
  success: 'Succeeded',
  warning: 'Succeeded with warnings',
  failed: 'Failed',
  running: 'Running',
  paused: 'Waiting for someone to respond',
  queued: 'Queued',
  cancelled: 'Cancelled',
  unknown: 'Unknown',
};

export function taskHeadline(tone: DeploymentStatusTone, state: string | null | undefined): string {
  if (state === 'Cancelling') return 'Cancelling';
  if (state === 'TimedOut') return 'Timed out';
  return TONE_HEADLINE[tone];
}

// Live clock: 0:07, 1:05, 1:02:03 — fixed-width friendly while it ticks.
export function formatElapsed(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = String(seconds % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export function elapsedSeconds(startedAt: string | null | undefined, endedAt: string | null | undefined, now: number): number | null {
  const start = startedAt ? Date.parse(startedAt) : NaN;
  if (!Number.isFinite(start)) return null;

  const end = endedAt ? Date.parse(endedAt) : now;
  return Number.isFinite(end) && end >= start ? (end - start) / 1000 : null;
}

// A step cut off by a cancel or a server restart never gets its own end, so once the task is over its time runs to the task's end, not on and on.
export function stepClock(active: boolean, completedAt: string | null | undefined, now: number): number {
  return active || !completedAt ? now : Date.parse(completedAt);
}

export interface StepProgress {
  done: number;
  total: number;
  percent: number;
}

export function stepProgress(statuses: TaskNodeStatus[]): StepProgress {
  const done = statuses.filter((status) => status === 'Success' || status === 'Failed').length;
  const total = statuses.length;
  return { done, total, percent: total === 0 ? 0 : Math.round((done / total) * 100) };
}

export interface InterruptionButtonStyle {
  className: string;
  tooltip?: string;
}

const BUTTON_STYLE: Record<string, InterruptionButtonStyle> = {
  proceed: { className: 'sq-btn sq-btn-primary' },
  abort: { className: 'sq-btn sq-btn-destructive' },
  retry: { className: 'sq-btn sq-btn-secondary' },
  ignore: { className: 'sq-btn sq-btn-neutral' },
  'exclude machine': { className: 'sq-btn sq-btn-secondary', tooltip: 'Skip this machine for the remaining steps of this deployment' },
};

export function interruptionButtonStyle(label: string): InterruptionButtonStyle {
  return BUTTON_STYLE[label.trim().toLowerCase()] ?? { className: 'sq-btn sq-btn-secondary' };
}

// A task resumed after an interruption gets a fresh startTime from the server; the root activity keeps the real start.
export function earliestStart(...candidates: Array<string | null | undefined>): string | null {
  const valid = candidates.filter((value): value is string => Boolean(value) && Number.isFinite(Date.parse(value as string)) && Date.parse(value as string) > 0);
  return valid.length === 0 ? null : valid.reduce((earliest, value) => (Date.parse(value) < Date.parse(earliest) ? value : earliest));
}

interface OrderedLog {
  id: number;
  sequenceNumber: number;
  occurredAt: string;
}

export type TaskLogCategory = 'Info' | 'Warning' | 'Error' | 'Unknown';

export function normalizeLogCategory(value: ServerTaskLogCategoryValue): TaskLogCategory {
  if (typeof value === 'number') {
    if (value === 0) return 'Info';
    if (value === 1) return 'Warning';
    if (value === 2) return 'Error';
  } else if (typeof value === 'string') {
    const category = value.toLowerCase();
    if (category === 'info') return 'Info';
    if (category === 'warning') return 'Warning';
    if (category === 'error') return 'Error';
  }
  return 'Unknown';
}

export function isLogIssue(category: TaskLogCategory): boolean {
  return category === 'Warning' || category === 'Error';
}

// Sequence numbers restart when a task resumes after an interruption, so time is the reliable order.
export function chronologicalLogs<T extends OrderedLog>(logs: T[]): T[] {
  return [...logs].sort((a, b) => (Date.parse(a.occurredAt) - Date.parse(b.occurredAt)) || a.id - b.id || a.sequenceNumber - b.sequenceNumber);
}

// ── What the server sends of a task's steps ─────────────────────────────────

export function isTaskActive(state: string | null | undefined): boolean {
  return state === 'Pending'
    || state === 'Executing'
    || state === 'Cancelling'
    || state === 'Paused'
    || state === 'Suspended';
}

export function normalizeNodeStatus(value: DeploymentActivityLogNodeStatusValue): TaskNodeStatus {
  if (value == null) return 'Unknown';

  if (typeof value === 'number') {
    if (value === 0) return 'Pending';
    if (value === 1) return 'Running';
    if (value === 2) return 'Success';
    if (value === 3) return 'Failed';
    return 'Unknown';
  }

  if (value === 'Pending' || value === 'Running' || value === 'Success' || value === 'Failed') return value;
  return 'Unknown';
}

export function finalizeNodeStatusForCompletedTask(
  nodeStatus: TaskNodeStatus,
  taskState: string | null | undefined,
): TaskNodeStatus {
  if (isTaskActive(taskState)) return nodeStatus;
  if (nodeStatus !== 'Running' && nodeStatus !== 'Pending') return nodeStatus;

  if (taskState === 'Success') return 'Success';
  if (taskState === 'Failed' || taskState === 'TimedOut' || taskState === 'Cancelled' || taskState === 'Cancelling') {
    return 'Failed';
  }

  return nodeStatus;
}

export function normalizeNodeType(value: DeploymentActivityLogNodeTypeValue): 'Task' | 'Step' | 'Action' | 'LogEntry' | 'Unknown' {
  if (typeof value === 'number') {
    if (value === 0) return 'Task';
    if (value === 1) return 'Step';
    if (value === 2) return 'Action';
    if (value === 3) return 'LogEntry';
    return 'Unknown';
  }

  if (value === 'Task' || value === 'Step' || value === 'Action' || value === 'LogEntry') return value;
  return 'Unknown';
}

export function sortActivityNodes(nodes: ServerTaskActivityNodeDto[]): ServerTaskActivityNodeDto[] {
  return [...nodes].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.id - b.id;
  });
}

export function formatStepDisplayName(name: string, sortOrder: number): string {
  if (!name) return `Step ${sortOrder}`;
  if (/^Step\s+\d+\s*:/i.test(name.trim())) return name;
  return `Step ${sortOrder}: ${name}`;
}

/** The steps of a task: what is under its one root, or the roots of a task without one. */
export function summaryNodesOf(rootNodes: ServerTaskActivityNodeDto[]): ServerTaskActivityNodeDto[] {
  if (rootNodes.length === 1 && rootNodes[0].children.length > 0) return sortActivityNodes(rootNodes[0].children);
  return rootNodes;
}
