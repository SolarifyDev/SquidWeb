import React, { useEffect, useState } from 'react';
import { Input, Tooltip } from 'antd';
import { DownOutlined } from '@ant-design/icons';
import { DeploymentStatusIcon, deploymentStatusColor, type DeploymentStatusTone } from 'components/deployments/DeploymentStatusIcon';
import type { ServerTaskActivityNodeDto } from 'pages/apis/serverTask';
import { elapsedSeconds, formatElapsed, interruptionButtonStyle, nodeTone, stepProgress, taskHeadline, type TaskNodeStatus } from './deploymentTaskModel';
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

export function TaskActivityBar({ tone, active }: { tone: DeploymentStatusTone; active: boolean }) {
  if (!active) return null;

  if (tone === 'paused') return <div className="h-0.5 bg-amber-400" aria-hidden />;

  return (
    <div className="relative h-0.5 overflow-hidden bg-[#0d80d8]/15" aria-hidden>
      <div className="absolute inset-y-0 w-[45%] animate-indeterminate bg-[#0d80d8]" />
    </div>
  );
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
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-slate-500">
      <span className="sq-task-chip" style={{ color: deploymentStatusColor(tone), backgroundColor: `${deploymentStatusColor(tone)}14` }}>{taskHeadline(tone, state)}</span>
      {startedAt && <span>Started {formatAgo(startedAt, now)}</span>}
      {elapsed != null && <span aria-live={active ? 'off' : undefined}>· {active ? 'running for' : 'took'} <span className="font-medium tabular-nums text-slate-700">{formatElapsed(elapsed)}</span></span>}
      {!active && completedAt && <span>· finished {formatClock(completedAt)}</span>}
      {isImported && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">Imported from Octopus (read-only)</span>}
    </div>
  );
}

export function TaskStatusTile({ tone, celebrate }: { tone: DeploymentStatusTone; celebrate: boolean }) {
  return (
    <span key={`${tone}-${celebrate}`} className={celebrate ? 'animate-pop' : undefined}>
      <DeploymentStatusIcon tone={tone} size={30} />
    </span>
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
      <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-400">{label}</div>
      <div className="mt-1 truncate text-[13px] font-medium tabular-nums text-slate-800">{children}</div>
    </div>
  );
}

export function TaskFacts({ environmentName, releaseVersion, versionLabel = 'Release', startedAt, completedAt, active, now }: TaskFactsProps) {
  const elapsed = elapsedSeconds(startedAt, active ? null : completedAt, now);

  return (
    <div className="grid grid-cols-2 gap-4 rounded-xl border border-slate-200/70 bg-[#fbfaf8] px-5 py-4 md:grid-cols-5">
      <Fact label="Environment">{environmentName}</Fact>
      <Fact label={versionLabel}>{releaseVersion}</Fact>
      <Fact label="Start">{formatClock(startedAt)}</Fact>
      <Fact label="End">{active ? <span className="text-slate-400">In progress</span> : formatClock(completedAt)}</Fact>
      <Fact label="Duration">{elapsed == null ? '—' : formatElapsed(elapsed)}</Fact>
    </div>
  );
}

interface StepItem {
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

export function StepList({ steps, active, paused, now, onJump }: { steps: StepItem[]; active: boolean; paused: boolean; now: number; onJump: (nodeId: number) => void }) {
  const progress = stepProgress(steps.map((step) => step.status));

  if (steps.length === 0) return <div className="px-1 py-6 text-[13px] text-slate-400">Steps appear here as soon as the deployment starts.</div>;

  return (
    <section>
      <div className="mb-2 flex items-center gap-3">
        <span className="text-[13px] font-semibold text-slate-800">Steps</span>
        <span className="text-xs tabular-nums text-slate-400">{progress.done} of {progress.total} complete</span>
        {active && <span className="h-1 w-28 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-[#0d80d8] transition-[width] duration-500" style={{ width: `${progress.percent}%` }} /></span>}
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200/70">
        {steps.map(({ node, status, name }, index) => (
          <button key={node.id} type="button" onClick={() => onJump(node.id)} className="sq-task-step animate-step-enter" style={{ animationDelay: `${index * 30}ms` }} data-status={status}>
            <DeploymentStatusIcon tone={displayTone(status, paused)} size={18} shape="dot" />
            <span className="min-w-0 flex-1 truncate text-left text-[13px] text-slate-800">{name}</span>
            <span className="text-xs tabular-nums text-slate-400">{nodeElapsed(node, status, now)}</span>
            <span className="text-xs text-slate-300" aria-hidden>›</span>
          </button>
        ))}
      </div>
    </section>
  );
}

// ── Log tree ──────────────────────────────────────────────────────────────────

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
    <div id={`task-log-node-${node.id}`} className="sq-task-node" data-depth={depth}>
      <button type="button" aria-expanded={expandable ? expanded : undefined} className="sq-task-node-head" style={{ paddingLeft: depth * 18 + 8 }} onClick={() => ctx.toggle(node.id, expandable)}>
        <DownOutlined className={`sq-task-chevron ${expandable ? '' : 'invisible'} ${expanded ? '' : '-rotate-90'}`} />
        <DeploymentStatusIcon tone={tone} size={16} shape="dot" />
        <span className={`min-w-0 flex-1 truncate text-left ${depth === 0 ? 'font-semibold text-slate-900' : 'text-slate-800'}`}>{ctx.nameOf(node)}</span>
        {ctx.verbose && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">{ctx.typeOf(node)}</span>}
        <span className="sq-task-bar"><span style={{ width: `${durationBarPercent(seconds, parentSeconds)}%`, backgroundColor: status === 'Running' ? deploymentStatusColor(tone) : undefined }} /></span>
        <span className="w-14 text-right text-xs tabular-nums text-slate-500">{seconds == null ? '' : formatElapsed(seconds)}</span>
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
    <section className="animate-step-enter overflow-hidden rounded-xl border border-amber-200 bg-amber-50/70" aria-live="polite">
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
        <div className="mx-5 mb-3 whitespace-pre-wrap rounded-lg border border-amber-200/70 bg-white px-4 py-3 text-[13.5px] leading-relaxed text-slate-800">{instructions.join('\n\n')}</div>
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
                <span className="mb-1 block text-xs font-medium text-slate-500">{field.label}</span>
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
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200/70 bg-white shadow-card">
      <div className="space-y-3 border-b border-slate-200 px-6 py-5">
        <div className="sq-task-skeleton w-32" />
        <div className="flex items-center gap-3"><div className="sq-task-skeleton h-8 w-8 rounded-lg" /><div className="sq-task-skeleton h-5 w-96" /></div>
        <div className="sq-task-skeleton w-64" />
      </div>
      <div className="space-y-2 px-6 py-6">{[70, 55, 62].map((width) => <div key={width} className="sq-task-skeleton" style={{ width: `${width}%` }} />)}</div>
    </div>
  );
}
