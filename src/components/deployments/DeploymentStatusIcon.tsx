import React from 'react';

// One status vocabulary for deployments and tasks across the dashboard, release, create-deployment and task pages.
export type DeploymentStatusTone = 'success' | 'warning' | 'failed' | 'running' | 'paused' | 'queued' | 'cancelled' | 'unknown';

const TONE_COLOR: Record<DeploymentStatusTone, string> = {
  success: '#00874d',
  warning: '#d97706',
  failed: '#d63d3d',
  running: '#0d80d8',
  paused: '#d97706',
  queued: '#94a3b8',
  cancelled: '#64748b',
  unknown: '#94a3b8',
};

const TONE_LABEL: Record<DeploymentStatusTone, string> = {
  success: 'Success',
  warning: 'Success with warnings',
  failed: 'Failed',
  running: 'Running',
  paused: 'Waiting for intervention',
  queued: 'Queued',
  cancelled: 'Cancelled',
  unknown: 'Unknown',
};

export function deploymentStatusTone(state: string | null | undefined, options: { hasWarnings?: boolean; hasPendingInterruptions?: boolean } = {}): DeploymentStatusTone {
  const normalized = (state ?? '').toLowerCase();

  if (options.hasPendingInterruptions && ['executing', 'paused', 'running'].includes(normalized)) return 'paused';
  if (normalized === 'success') return options.hasWarnings ? 'warning' : 'success';
  if (['failed', 'timedout', 'timed out'].includes(normalized)) return 'failed';
  if (['executing', 'running', 'cancelling', 'inprogress', 'in progress'].includes(normalized)) return 'running';
  if (normalized === 'paused') return 'paused';
  if (['pending', 'queued', 'waiting'].includes(normalized)) return 'queued';
  if (['cancelled', 'canceled', 'skipped'].includes(normalized)) return 'cancelled';
  return 'unknown';
}

export function deploymentStatusLabel(tone: DeploymentStatusTone): string {
  return TONE_LABEL[tone];
}

export function deploymentStatusColor(tone: DeploymentStatusTone): string {
  return TONE_COLOR[tone];
}

function Glyph({ tone }: { tone: DeploymentStatusTone }) {
  switch (tone) {
    case 'success':
      return <path d="M6.5 11.5L2.5 7.5l1-1 3 3 6-6 1 1z" />;
    case 'warning':
      return <path d="M7.25 3.5h1.5v6h-1.5zM7.25 11h1.5v1.5h-1.5z" />;
    case 'failed':
      return <path d="M12 4.7L11.3 4 8 7.3 4.7 4 4 4.7 7.3 8 4 11.3l.7.7L8 8.7l3.3 3.3.7-.7L8.7 8z" />;
    case 'running':
      return <path d="M8 2a6 6 0 016 6h-1.6A4.4 4.4 0 008 3.6z" />;
    case 'paused':
      return <path d="M5 4h2v8H5zM9 4h2v8H9z" />;
    case 'queued':
      return <path d="M8 2.5a5.5 5.5 0 100 11 5.5 5.5 0 000-11zm.6 5.25l2.1 2.1-.85.85-2.45-2.45V4.5h1.2z" />;
    case 'cancelled':
      return <path d="M4 7.25h8v1.5H4z" />;
    default:
      return <circle cx="8" cy="8" r="2" />;
  }
}

interface DeploymentStatusIconProps {
  tone: DeploymentStatusTone;
  size?: number;
  shape?: 'tile' | 'dot';
  title?: string;
}

// tile: a filled rounded square (Octopus style) for rows and headers; dot: a small round marker for log trees and step lists.
export function DeploymentStatusIcon({ tone, size = 24, shape = 'tile', title }: DeploymentStatusIconProps) {
  const radius = shape === 'dot' ? '999px' : `${Math.max(4, Math.round(size / 5))}px`;
  const glyph = Math.round(size * 0.55);

  return (
    <span role="img" aria-label={title ?? TONE_LABEL[tone]} title={title ?? TONE_LABEL[tone]} className="inline-flex flex-shrink-0 items-center justify-center" style={{ width: size, height: size, borderRadius: radius, backgroundColor: TONE_COLOR[tone] }}>
      <svg viewBox="0 0 16 16" width={glyph} height={glyph} fill="#fff" className={tone === 'running' ? 'animate-spin' : undefined} aria-hidden>
        <Glyph tone={tone} />
      </svg>
    </span>
  );
}
