import React, { useEffect, useRef, useState } from 'react';
import { Input, Tooltip } from 'antd';
import { DownOutlined } from '@ant-design/icons';
import { DeploymentStatusIcon, deploymentStatusColor, type DeploymentStatusTone } from 'components/deployments/DeploymentStatusIcon';
import { useDelayedLoading } from 'components/ui/SmoothLoading';
import type { ServerTaskActivityNodeDto } from 'pages/apis/serverTask';
import { elapsedSeconds, formatElapsed, interruptionButtonStyle, nodeTone, stepProgress, taskHeadline, type TaskNodeStatus } from './deploymentTaskModel';
import type { LiveConnection } from 'utils/followWork';
import './deploymentTask.css';

// ── Live clock ────────────────────────────────────────────────────────────────

// Ticks once a second while something is live, so durations count up without refetching.
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!active) return;

    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active]);

  return now;
}

function formatClock(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' });
}

function formatAgo(iso: string | null | undefined, now: number): string {
  const seconds = elapsedSeconds(iso, null, now);
  if (seconds == null) return 'just now';
  if (seconds < 45) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

// ── Header ────────────────────────────────────────────────────────────────────

export function TaskActivityBar({ tone, active, celebrate }: { tone: DeploymentStatusTone; active: boolean; celebrate?: boolean }) {
  if (active) {
    if (tone === 'paused') return <div className="h-[3px] bg-amber-400" aria-hidden />;
    return (
      <div className="sq-task-beam-track" aria-hidden>
        <div className="sq-task-beam-bar" />
      </div>
    );
  }

  if (celebrate && tone === 'success') {
    return <div className="h-[3px] bg-emerald-500 transition-opacity duration-500" aria-hidden />;
  }

  if (tone === 'failed') {
    return <div className="h-[3px] bg-rose-500/80" aria-hidden />;
  }

  return null;
}

interface TaskHeaderMetaProps {
  tone: DeploymentStatusTone;
  state: string | null | undefined;
  startedAt: string | null | undefined;
  completedAt: string | null | undefined;
  active: boolean;
  isImported: boolean;
  now: number;
}

export function TaskHeaderMeta({ tone, state, startedAt, completedAt, active, isImported, now }: TaskHeaderMetaProps) {
  const elapsed = elapsedSeconds(startedAt, active ? null : completedAt, now);

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-[#71717a]">
      <span className="sq-task-chip sq-tone" style={{ '--sq-tone': deploymentStatusColor(tone), backgroundColor: `${deploymentStatusColor(tone)}14` } as React.CSSProperties}>
        {active && tone !== 'paused' ? <span className="sq-live-dot" aria-hidden /> : null}
        {taskHeadline(tone, state)}
      </span>
      {startedAt && <span>Started {formatAgo(startedAt, now)}</span>}
      {elapsed != null && <span aria-live={active ? 'off' : undefined}>· {active ? 'elapsed' : 'took'} <span className="font-medium tabular-nums text-[#18181b]">{formatElapsed(elapsed)}</span></span>}
      {!active && completedAt && <span>· finished {formatClock(completedAt)}</span>}
      {isImported && <span className="rounded-full bg-[#f4f4f5] px-2 py-0.5 text-xs text-[#71717a]">Imported from Octopus (read-only)</span>}
    </div>
  );
}

export function TaskStatusTile({ tone, celebrate }: { tone: DeploymentStatusTone; celebrate: boolean }) {
  return (
    <span key={`${tone}-${celebrate}`} className={`mt-0.5 flex-shrink-0 ${celebrate ? 'animate-pop' : ''}`}>
      <DeploymentStatusIcon tone={tone} size={32} />
    </span>
  );
}

// ── Live connection ───────────────────────────────────────────────────────────

const CONNECTION_NOTES = { reconnecting: 'Reconnecting…', asking: 'Updates every few seconds', refused: 'Updates stopped: you can no longer view this task' };

/** Says quietly that the page is behind; a stream that works needs no words. */
export function ConnectionNote({ connection }: { connection: LiveConnection }) {
  if (connection === 'live') return null;

  return <span className="ml-auto animate-step-enter pr-2 text-xs text-[#71717a]">{CONNECTION_NOTES[connection]}</span>;
}

/** Reads the state and the running step to a screen reader; the log itself would never stop talking. */
export function TaskAnnouncer({ tone, state, steps }: { tone: DeploymentStatusTone; state: string | null | undefined; steps: StepItem[] }) {
  const running = steps.find((step) => step.status === 'Running');

  return <p className="sr-only" role="status">{taskHeadline(tone, state)}{running ? `, ${running.name}` : ''}</p>;
}

// ── Live Pipeline Progress Strip ──────────────────────────────────────────────

export interface StepItem {
  node: ServerTaskActivityNodeDto;
  status: TaskNodeStatus;
  name: string;
}

function displayTone(status: TaskNodeStatus, paused: boolean): DeploymentStatusTone {
  return paused && status === 'Running' ? 'paused' : nodeTone(status);
}

function nodeElapsed(node: ServerTaskActivityNodeDto, status: TaskNodeStatus, now: number): string {
  const seconds = elapsedSeconds(node.startedAt, status === 'Running' ? null : node.endedAt, now);
  return seconds == null ? '' : formatElapsed(seconds);
}

export function LiveStepRail({
  steps,
  active,
  paused,
  tone,
  now,
  onJump,
}: {
  steps: StepItem[];
  active: boolean;
  paused: boolean;
  tone: DeploymentStatusTone;
  now: number;
  onJump: (nodeId: number) => void;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const runningStep = steps.find((s) => s.status === 'Running');
  const runningId = runningStep?.node.id;

  // More steps than fit: the strip moves (sideways only, never the page) to the one that just started.
  useEffect(() => {
    const pill = strip.current?.querySelector('[data-status="Running"]');
    if (runningId == null || !strip.current || !pill) return;

    const shown = strip.current.getBoundingClientRect();
    const { left, right } = pill.getBoundingClientRect();
    if (left < shown.left || right > shown.right) strip.current.scrollLeft += left - shown.left - (shown.width - (right - left)) / 2;
  }, [runningId]);

  if (steps.length === 0) {
    if (!active) return null;
    return (
      <div className="border-b border-black/[0.06] bg-[#fafaf9] px-6 py-3">
        <div className="flex items-center gap-2.5 text-[12.5px] text-[#52525b]">
          <span className="sq-live-dot" aria-hidden />
          <span>Preparing deployment plan and acquiring step workers…</span>
        </div>
      </div>
    );
  }

  const progress = stepProgress(steps.map((step) => step.status));
  const barColor =
    tone === 'failed'
      ? 'bg-rose-500'
      : tone === 'paused'
        ? 'bg-amber-400'
        : tone === 'success'
          ? 'bg-emerald-500'
          : 'bg-squid-blue';

  return (
    <div className="border-b border-black/[0.06] bg-[#fafaf9] px-6 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2 text-[12.5px]">
          <span className="flex-shrink-0 font-semibold text-[#18181b] tabular-nums">
            {progress.done}/{progress.total} {progress.total === 1 ? 'step' : 'steps'}
          </span>
          {runningStep ? (
            <span className="text-[#52525b] truncate max-w-[420px]">
              · Running <strong className="font-medium text-[#18181b]">{runningStep.name}</strong>
            </span>
          ) : !active && tone === 'success' ? (
            <span className="text-emerald-700 font-medium">· All steps completed</span>
          ) : null}
        </div>
        <div className="flex items-center gap-2.5">
          <div className="h-1.5 w-32 overflow-hidden rounded-full bg-black/[0.07]">
            <div
              className={`h-full rounded-full transition-[width] duration-500 ease-out ${barColor}`}
              style={{ width: `${active ? Math.max(progress.percent, 8) : progress.percent}%` }}
            />
          </div>
          <span className="text-[11.5px] font-medium tabular-nums text-[#71717a]">{progress.percent}%</span>
        </div>
      </div>

      <div ref={strip} className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {steps.map(({ node, status, name }, idx) => {
          const duration = nodeElapsed(node, status, now);
          return (
            <React.Fragment key={node.id}>
              {idx > 0 ? <span className="text-[11px] text-[#d4d4d8] select-none flex-shrink-0" aria-hidden>→</span> : null}
              <button
                type="button"
                data-status={status}
                onClick={() => onJump(node.id)}
                className="sq-step-pill flex-shrink-0"
                title={`Jump to ${name}`}
              >
                <DeploymentStatusIcon tone={displayTone(status, paused)} size={15} shape="dot" />
                <span className="truncate">{name}</span>
                {duration ? <span className="text-[11px] tabular-nums text-[#a1a1aa]">{duration}</span> : null}
              </button>
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
}

// ── Summary ───────────────────────────────────────────────────────────────────

interface TaskFactsProps {
  environmentName: string;
  releaseVersion: string;
  versionLabel?: string;
  startedAt: string | null | undefined;
  completedAt: string | null | undefined;
  active: boolean;
  now: number;
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#a1a1aa]">{label}</div>
      <div className="mt-1 truncate text-[13px] font-medium tabular-nums text-[#18181b]">{children}</div>
    </div>
  );
}

export function TaskFacts({ environmentName, releaseVersion, versionLabel = 'Release', startedAt, completedAt, active, now }: TaskFactsProps) {
  const elapsed = elapsedSeconds(startedAt, active ? null : completedAt, now);

  return (
    <div className="grid grid-cols-2 gap-4 rounded-[12px] border border-black/[0.07] bg-[#fafaf9] px-5 py-4 md:grid-cols-5">
      <Fact label="Environment">{environmentName}</Fact>
      <Fact label={versionLabel}>{releaseVersion}</Fact>
      <Fact label="Start">{formatClock(startedAt)}</Fact>
      <Fact label="End">{active ? <span className="text-squid-blue">In progress</span> : formatClock(completedAt)}</Fact>
      <Fact label="Duration">{elapsed == null ? '—' : formatElapsed(elapsed)}</Fact>
    </div>
  );
}

export function StepList({ steps, active, paused, now, onJump }: { steps: StepItem[]; active: boolean; paused: boolean; now: number; onJump: (nodeId: number) => void }) {
  const progress = stepProgress(steps.map((step) => step.status));

  if (steps.length === 0) return <div className="px-1 py-6 text-[13px] text-[#a1a1aa]">Steps appear here as soon as the deployment starts.</div>;

  return (
    <section>
      <div className="mb-2.5 flex items-center gap-3">
        <span className="text-[13px] font-semibold text-[#18181b]">Steps</span>
        <span className="text-xs tabular-nums text-[#71717a]">{progress.done} of {progress.total} complete</span>
        {active && <span className="h-1 w-28 overflow-hidden rounded-full bg-black/[0.07]"><span className="block h-full rounded-full bg-squid-blue transition-[width] duration-500" style={{ width: `${progress.percent}%` }} /></span>}
      </div>

      <div className="overflow-hidden rounded-[12px] border border-black/[0.08]">
        {steps.map(({ node, status, name }, index) => (
          <button key={node.id} type="button" onClick={() => onJump(node.id)} className="sq-task-step animate-step-enter" style={{ animationDelay: `${index * 30}ms` }} data-status={status}>
            <DeploymentStatusIcon tone={displayTone(status, paused)} size={18} shape="dot" />
            <span className="min-w-0 flex-1 truncate text-left text-[13.5px] font-medium text-[#18181b]">{name}</span>
            <span className="text-xs tabular-nums text-[#71717a]">{nodeElapsed(node, status, now)}</span>
            <span className="text-xs text-[#d4d4d8]" aria-hidden>›</span>
          </button>
        ))}
      </div>
    </section>
  );
}

// ── Log tree ──────────────────────────────────────────────────────────────────

export type TaskDetailTab = 'taskLog' | 'taskSummary';

export function TaskDetailTabs({ selected, onSelect, active, needsAttention, connection }: {
  selected: TaskDetailTab;
  onSelect: (tab: TaskDetailTab) => void;
  active: boolean;
  needsAttention?: boolean;
  connection?: LiveConnection;
}) {
  return (
    <div className="flex items-center border-b border-[var(--sq-border-hairline)] px-4" role="tablist">
      <button type="button" role="tab" aria-selected={selected === 'taskLog'} className="sq-task-tab" onClick={() => onSelect('taskLog')}>
        Live Output
        {active ? <span className="h-1.5 w-1.5 rounded-full bg-squid-blue" aria-hidden /> : null}
      </button>
      <button type="button" role="tab" aria-selected={selected === 'taskSummary'} className="sq-task-tab" onClick={() => onSelect('taskSummary')}>
        Task Summary
        {needsAttention && <span className="h-2 w-2 rounded-full bg-amber-500" aria-label="Needs your attention" />}
      </button>
      {active && connection ? <ConnectionNote connection={connection} /> : null}
    </div>
  );
}

export interface LogTreeContext {
  expanded: Set<number>;
  now: number;
  paused: boolean;
  verbose: boolean;
  toggle: (nodeId: number, expandable: boolean) => void;
  statusOf: (node: ServerTaskActivityNodeDto) => TaskNodeStatus;
  nameOf: (node: ServerTaskActivityNodeDto) => string;
  typeOf: (node: ServerTaskActivityNodeDto) => string;
  renderLogLines: (node: ServerTaskActivityNodeDto, depth: number) => React.ReactNode;
  sortChildren: (nodes: ServerTaskActivityNodeDto[]) => ServerTaskActivityNodeDto[];
}

function durationBarPercent(own: number | null, parent: number | null): number {
  if (!own) return 0;
  if (!parent) return 3;
  return Math.max(2, Math.min(100, Math.round((own * 100) / parent)));
}

export function LogNode({ ctx, node, depth, parentSeconds }: { ctx: LogTreeContext; node: ServerTaskActivityNodeDto; depth: number; parentSeconds: number | null }) {
  const children = ctx.sortChildren(node.children ?? []);
  const expandable = children.length > 0 || (node.logElements ?? []).length > 0;
  const expanded = ctx.expanded.has(node.id);
  const status = ctx.statusOf(node);
  const seconds = elapsedSeconds(node.startedAt, status === 'Running' ? null : node.endedAt, ctx.now);
  const tone = displayTone(status, ctx.paused);

  return (
    <div id={`task-log-node-${node.id}`} className="sq-task-node" data-depth={depth} data-running={status === 'Running' ? 'true' : undefined}>
      <button type="button" aria-expanded={expandable ? expanded : undefined} className="sq-task-node-head" style={{ paddingLeft: depth * 18 + 10 }} onClick={() => ctx.toggle(node.id, expandable)}>
        <DownOutlined className={`sq-task-chevron ${expandable ? '' : 'invisible'} ${expanded ? '' : '-rotate-90'}`} />
        <DeploymentStatusIcon tone={tone} size={16} shape="dot" />
        <span className={`min-w-0 flex-1 truncate text-left ${depth === 0 ? 'font-semibold text-[#18181b]' : 'font-medium text-[#27272a]'}`}>{ctx.nameOf(node)}</span>
        {ctx.verbose && <span className="rounded bg-black/[0.05] px-1.5 py-0.5 text-[10px] text-[#71717a]">{ctx.typeOf(node)}</span>}
        <span className="sq-task-bar"><span style={{ width: `${durationBarPercent(seconds, parentSeconds)}%`, backgroundColor: status === 'Running' ? deploymentStatusColor(tone) : undefined }} /></span>
        <span className="w-14 text-right text-xs tabular-nums text-[#71717a]">{seconds == null ? '' : formatElapsed(seconds)}</span>
      </button>

      {expanded && (
        <div className="sq-task-node-body">
          {ctx.renderLogLines(node, depth)}
          {children.map((child) => <LogNode key={child.id} ctx={ctx} node={child} depth={depth + 1} parentSeconds={seconds} />)}
        </div>
      )}
    </div>
  );
}

// ── Interruption ──────────────────────────────────────────────────────────────

export interface InterruptionField {
  name: string;
  label: string;
  value: string;
}

interface InterruptionCardProps {
  title: string;
  typeLabel: string;
  instructions: string[];
  fields: InterruptionField[];
  buttons: string[];
  assignee: string | null;
  teamNames: string[];
  claimedByMe: boolean;
  blockedReason: string | null;
  claimDisabledReason: string | null;
  claiming: boolean;
  submitting: boolean;
  loading: boolean;
  error: string | null;
  onClaim: () => void;
  onFieldChange: (name: string, value: string) => void;
  onSubmit: (button: string) => void;
  onRetry: () => void;
  onViewLog: () => void;
}

function PauseGlyph() {
  return <DeploymentStatusIcon tone="paused" size={28} />;
}

function AssignmentLine({ assignee, teamNames }: { assignee: string | null; teamNames: string[] }) {
  return (
    <div className="text-[13px] text-amber-900/80">
      Assigned to <strong className="font-semibold text-amber-950">{assignee ?? 'no one yet'}</strong>
      {teamNames.length > 0 && <> · responsible: <strong className="font-semibold text-amber-950">{teamNames.join(', ')}</strong></>}
    </div>
  );
}

function SubmitButtons({ buttons, submitting, onSubmit }: { buttons: string[]; submitting: boolean; onSubmit: (button: string) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {buttons.map((label) => {
        const style = interruptionButtonStyle(label);
        const button = <button key={label} type="button" className={style.className} disabled={submitting} aria-busy={submitting} onClick={() => onSubmit(label)}>{label}</button>;
        return style.tooltip ? <Tooltip key={label} title={style.tooltip}>{button}</Tooltip> : button;
      })}
    </div>
  );
}

function ClaimAction({ claimDisabledReason, claiming, onClaim }: { claimDisabledReason: string | null; claiming: boolean; onClaim: () => void }) {
  const button = (
    <button type="button" className="sq-btn sq-btn-primary" disabled={Boolean(claimDisabledReason) || claiming} aria-busy={claiming} onClick={onClaim}>
      {claiming ? <><span className="sq-btn-spinner" aria-hidden />Assigning…</> : 'Assign to me'}
    </button>
  );

  return claimDisabledReason ? <Tooltip title={claimDisabledReason}>{button}</Tooltip> : button;
}

export function InterruptionCard(props: InterruptionCardProps) {
  const { title, typeLabel, instructions, fields, buttons, assignee, teamNames, claimedByMe, blockedReason, claimDisabledReason, claiming, submitting, loading, error, onClaim, onFieldChange, onSubmit, onRetry, onViewLog } = props;

  return (
    <section className="animate-step-enter overflow-hidden rounded-[14px] border border-amber-200 bg-amber-50/70" aria-live="polite">
      <div className="flex items-start gap-3 px-5 pb-3 pt-4">
        <PauseGlyph />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="m-0 text-[15px] font-semibold text-amber-950">{title}</h2>
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-800">{typeLabel}</span>
          </div>
          <p className="mb-0 mt-1 text-[13px] text-amber-900/80">The deployment is paused until someone responds here.</p>
        </div>
        <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={onViewLog}>View log</button>
      </div>

      {instructions.length > 0 && (
        <div className="mx-5 mb-3 whitespace-pre-wrap rounded-[10px] border border-amber-200/70 bg-white px-4 py-3 text-[13.5px] leading-relaxed text-[#18181b]">{instructions.join('\n\n')}</div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-amber-200/70 bg-white/60 px-5 py-3">
        {loading && <span className="flex items-center gap-2 text-[13px] text-amber-900/80"><span className="sq-btn-spinner text-amber-600" aria-hidden />Loading the request…</span>}

        {!loading && error && (
          <span className="flex items-center gap-3 text-[13px] text-rose-700">{error}<button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={onRetry}>Retry</button></span>
        )}

        {!loading && !error && !claimedByMe && (
          <>
            <AssignmentLine assignee={assignee} teamNames={teamNames} />
            {blockedReason ? <span className="text-[13px] text-amber-900/80">{blockedReason}</span> : <ClaimAction claimDisabledReason={claimDisabledReason} claiming={claiming} onClaim={onClaim} />}
          </>
        )}

        {!loading && !error && claimedByMe && (
          <div className="w-full space-y-3">
            {fields.map((field) => (
              <label key={field.name} className="block">
                <span className="mb-1 block text-xs font-medium text-[#71717a]">{field.label}</span>
                <Input.TextArea autoSize={{ minRows: 2, maxRows: 6 }} value={field.value} placeholder="Optional note for the deployment history" onChange={(event) => onFieldChange(field.name, event.target.value)} />
              </label>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-[13px] text-amber-900/80">Assigned to <strong className="font-semibold text-amber-950">you</strong></span>
              <SubmitButtons buttons={buttons} submitting={submitting} onSubmit={onSubmit} />
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

// ── Skeleton ──────────────────────────────────────────────────────────────────

export function TaskSkeleton() {
  const revealed = useDelayedLoading(true, 150);

  return (
    <div
      className="relative min-h-[240px] overflow-hidden rounded-[14px] transition-opacity duration-300 ease-out"
      style={{
        opacity: revealed ? 1 : 0,
        background: revealed ? 'var(--sq-bg-surface)' : 'transparent',
        border: revealed ? '1px solid var(--sq-border-hairline)' : '1px solid transparent',
        boxShadow: revealed ? 'var(--sq-shadow-card)' : 'none',
      }}
      aria-busy="true"
      aria-label="Loading deployment"
    >
      <div className="sq-loading-sheen" style={{ opacity: revealed ? 1 : 0 }} aria-hidden="true" />
      <div className="space-y-3 border-b border-black/[0.06] px-6 py-5">
        <div className="sq-skeleton h-3 w-32" />
        <div className="flex items-center gap-3"><div className="sq-skeleton h-8 w-8 rounded-lg" /><div className="sq-skeleton h-5 w-80 max-w-full" /></div>
        <div className="sq-skeleton h-3 w-64" />
      </div>
      <div className="space-y-2.5 px-6 py-6">{[70, 55, 62].map((width) => <div key={width} className="sq-skeleton h-3" style={{ width: `${width}%` }} />)}</div>
    </div>
  );
}
