import React, { useEffect, useRef, useState } from 'react'
import { useDelayedLoading } from 'components/ui/SmoothLoading'
import { Link } from 'react-router-dom'
import { CheckOutlined, DownOutlined, SearchOutlined } from '@ant-design/icons'
import type { ExternalFeedPackageNotesItem } from 'pages/apis/externalFeed'
import { deploymentDisplayDate } from 'pages/apis/projectProgression'
import { DeploymentStatusIcon, deploymentStatusTone } from 'components/deployments/DeploymentStatusIcon'
import { deployAllLabel, formatDuration, formatShortDateTime, formatTaskSummaryDate, formatWhen, type PhaseDeployment, type PhaseRow, type PhaseStatus, type ReleasePackageRow, type SnapshotRow } from './releaseDetailModel'

// ── Layout ───────────────────────────────────────────────────────────────────

const BAND = 'bg-[#fbfaf8] shadow-[inset_0_-1px_0_rgba(15,23,42,0.07)]'
const ROW_RULE = 'border-t border-slate-900/[0.06]'

export function ReleaseSection({ title, delayMs, children }: { title: string; delayMs: number; children: React.ReactNode }) {
  const headingId = `release-section-${title.toLowerCase().replace(/\s+/g, '-')}`

  return (
    <section aria-labelledby={headingId} className="animate-step-enter border-t border-slate-200/70" style={{ animationDelay: `${delayMs}ms` }}>
      <h2 id={headingId} className={`m-0 px-6 py-2.5 text-[13px] font-semibold text-slate-800 ${BAND}`}>{title}</h2>
      {children}
    </section>
  )
}

export function EmptyNote({ children }: { children: React.ReactNode }) {
  return <p className="m-0 px-6 py-5 text-sm text-slate-500">{children}</p>
}

export function ChannelChip({ name }: { name: string }) {
  return <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">{name}</span>
}

// ── Skeleton ─────────────────────────────────────────────────────────────────

function SkeletonBar({ className }: { className: string }) {
  return <div className={`rounded bg-slate-100 animate-pulse ${className}`} />
}

function SkeletonSection({ lines }: { lines: string[] }) {
  return (
    <div className="border-t border-slate-200/70">
      <div className={`px-6 py-3 ${BAND}`}><SkeletonBar className="h-3 w-28" /></div>
      <div className="space-y-3 px-6 py-5">
        {lines.map((width, index) => <SkeletonBar key={index} className={`h-4 ${width}`} />)}
      </div>
    </div>
  )
}

export function ReleaseDetailSkeleton() {
  const revealed = useDelayedLoading(true, 150)

  return (
    <div
      aria-busy="true"
      aria-label="Loading release"
      className="relative mx-auto w-full max-w-[1280px] min-h-[320px] overflow-hidden rounded-[14px] transition-opacity duration-300 ease-out"
      style={{
        opacity: revealed ? 1 : 0,
        background: revealed ? 'var(--sq-bg-surface)' : 'transparent',
        border: revealed ? '1px solid var(--sq-border-hairline)' : '1px solid transparent',
        boxShadow: revealed ? 'var(--sq-shadow-card)' : 'none',
      }}
    >
      <div className="sq-loading-sheen" style={{ opacity: revealed ? 1 : 0 }} aria-hidden="true" />
      <div className="space-y-3 px-6 pb-5 pt-5">
        <SkeletonBar className="h-3 w-24" />
        <SkeletonBar className="h-7 w-56" />
        <SkeletonBar className="h-3 w-40" />
      </div>
      <SkeletonSection lines={['w-64', 'w-full', 'w-3/4']} />
      <SkeletonSection lines={['w-2/3', 'w-1/2']} />
    </div>
  )
}

export function SnapshotSkeletonRows() {
  return (
    <div aria-busy="true" aria-label="Loading variable snapshot" className="space-y-3 px-3 py-4">
      {['w-full', 'w-11/12', 'w-4/5'].map((width) => <SkeletonBar key={width} className={`h-4 ${width}`} />)}
    </div>
  )
}

// ── Header deploy menu ───────────────────────────────────────────────────────

interface DeployMenuProps {
  environmentIds: number[]
  environmentName: (environmentId: number) => string | undefined
  disabledReason: string | undefined
  onDeploy: (environmentIds: number[]) => void
}

function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return

    const onMouseDown = (event: MouseEvent) => { if (ref.current && !ref.current.contains(event.target as Node)) close() }
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') close() }

    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('keydown', onKeyDown)

    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, close])

  return ref
}

const MENU_ITEM = 'block w-full px-3 py-1.5 text-left text-sm text-slate-700 transition-colors hover:bg-[#fbfaf8]'

export function DeployMenu({ environmentIds, environmentName, disabledReason, onDeploy }: DeployMenuProps) {
  const [open, setOpen] = useState(false)
  const [filterText, setFilterText] = useState('')
  const close = React.useCallback(() => { setOpen(false); setFilterText('') }, [])
  const ref = useDismiss(open, close)
  const keyword = filterText.trim().toLowerCase()
  const visibleIds = environmentIds.filter((id) => (environmentName(id) ?? '').toLowerCase().includes(keyword))

  function choose(ids: number[]) {
    close()
    onDeploy(ids)
  }

  return (
    <div ref={ref} className="relative">
      <button type="button" className="sq-btn sq-btn-secondary" aria-haspopup="menu" aria-expanded={open} disabled={environmentIds.length === 0 || disabledReason != null} title={disabledReason} onClick={() => (open ? close() : setOpen(true))}>
        Deploy to…
        <DownOutlined className={`text-[10px] transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && environmentIds.length > 0 && (
        <div role="menu" className="animate-step-enter absolute right-0 top-full z-50 mt-2 w-[280px] max-w-[calc(100vw-3rem)] rounded-lg border border-slate-200/70 bg-white py-1 shadow-card">
          {environmentIds.length > 1 && (
            <>
              <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => choose(environmentIds)}>{deployAllLabel(environmentIds.length)}</button>
              <hr className="my-1 border-slate-900/[0.06]" />
            </>
          )}

          <label className="mx-3 mb-1 mt-1 flex items-center gap-1.5 border-b border-slate-300 pb-1">
            <SearchOutlined className="text-xs text-slate-400" />
            <input type="search" autoFocus value={filterText} onChange={(event) => setFilterText(event.target.value)} placeholder="Filter…" aria-label="Filter environments" className="w-full border-0 bg-transparent text-xs text-slate-700 outline-none placeholder:text-slate-400" />
          </label>

          {visibleIds.map((id) => <button key={id} type="button" role="menuitem" className={MENU_ITEM} onClick={() => choose([id])}>{environmentName(id)}</button>)}

          {visibleIds.length === 0 && <p className="m-0 px-3 py-1.5 text-xs text-slate-400">No environment matches “{filterText.trim()}”.</p>}
        </div>
      )}
    </div>
  )
}

// ── Progression ──────────────────────────────────────────────────────────────

const PHASE_LABEL: Record<PhaseStatus, string> = { done: 'Phase complete', current: 'Phase in progress', pending: 'Phase not reached yet' }

function PhaseIcon({ status, isOptional }: { status: PhaseStatus; isOptional: boolean }) {
  const outline = isOptional ? 'border-dashed' : ''

  if (status === 'done') return <span role="img" aria-label={PHASE_LABEL.done} title={PHASE_LABEL.done} className="inline-flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-[4px] bg-[#00874d] text-white"><CheckOutlined className="text-[9px]" /></span>

  if (status === 'current') return <span role="img" aria-label={PHASE_LABEL.current} title={PHASE_LABEL.current} className={`inline-flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full border-2 border-[#0d80d8] ${outline}`}><span className="h-1.5 w-1.5 rounded-full bg-[#0d80d8]" /></span>

  return <span role="img" aria-label={PHASE_LABEL.pending} title={PHASE_LABEL.pending} className={`inline-block h-4 w-4 flex-shrink-0 rounded-full border-2 border-slate-300 ${outline}`} />
}

function PhaseCell({ row }: { row: PhaseRow }) {
  return (
    <div className="flex items-center gap-2.5">
      <PhaseIcon status={row.status} isOptional={row.isOptional} />
      <span className="text-sm font-medium text-slate-800">
        {row.name}
        {row.isOptional && <span className="ml-1 text-xs font-normal text-slate-400">(optional)</span>}
      </span>
    </div>
  )
}

function TaskCell({ deployment, fallbackName, href }: { deployment: PhaseDeployment; fallbackName: string; href: string }) {
  return (
    <Link to={href} className="group inline-flex min-w-0 items-center gap-2.5 text-inherit no-underline">
      <DeploymentStatusIcon tone={deploymentStatusTone(deployment.state)} size={28} />
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-sm leading-5 text-slate-800 group-hover:text-squid-blue group-hover:underline">Deploy to {deployment.environmentName || fallbackName}</span>
        <span className="text-xs leading-4 text-slate-500">{formatTaskSummaryDate(deploymentDisplayDate(deployment))}</span>
      </span>
    </Link>
  )
}

function WhenCell({ deployment }: { deployment: PhaseDeployment }) {
  const duration = formatDuration(deployment.createdDate, deployment.completedTime)

  return (
    <div className="tabular-nums">
      <div className="text-sm text-slate-700">{formatWhen(deploymentDisplayDate(deployment))}</div>
      {duration && <div className="text-xs text-slate-400">Duration: {duration}</div>}
    </div>
  )
}

interface ProgressionTableProps {
  rows: PhaseRow[]
  deploymentHref: (deploymentId: number) => string
  disabledReason: string | undefined
  onDeploy: (environmentIds: number[]) => void
}

function ProgressionRow({ row, deploymentHref, disabledReason, onDeploy }: Omit<ProgressionTableProps, 'rows'> & { row: PhaseRow }) {
  const deployment = row.latestDeployment

  return (
    <tr className={`${ROW_RULE} transition-colors hover:bg-[#fbfaf8]`}>
      <td className="px-6 py-3 align-middle"><PhaseCell row={row} /></td>
      <td className="px-6 py-3 align-middle">{deployment && <TaskCell deployment={deployment} fallbackName={row.name} href={deploymentHref(deployment.deploymentId)} />}</td>
      <td className="px-6 py-3 align-middle">{deployment && <WhenCell deployment={deployment} />}</td>
      <td className="px-6 py-3 text-right align-middle">
        {row.action && <button type="button" className="sq-btn sq-btn-secondary sq-btn-sm" disabled={disabledReason != null} title={disabledReason} onClick={() => onDeploy(row.deployableEnvIds)}>{row.action === 'redeploy' ? 'Redeploy…' : 'Deploy…'}</button>}
      </td>
    </tr>
  )
}

const HEAD_CELL = 'px-6 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400'

export function ProgressionTable({ rows, ...rowProps }: ProgressionTableProps) {
  if (rows.length === 0) return <EmptyNote>This release&apos;s lifecycle has no phases to show yet.</EmptyNote>

  return (
    <div className="overflow-x-auto">
      <table className="min-w-full border-collapse">
        <thead>
          <tr>
            <th scope="col" className={HEAD_CELL}>Lifecycle</th>
            <th scope="col" className={HEAD_CELL}>Task</th>
            <th scope="col" className={HEAD_CELL}>When</th>
            <th scope="col" className={HEAD_CELL}><span className="sr-only">Action</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => <ProgressionRow key={row.id} row={row} {...rowProps} />)}
        </tbody>
      </table>
    </div>
  )
}

// ── Packages ─────────────────────────────────────────────────────────────────

function PackageIcon() {
  return (
    <svg viewBox="0 0 178 148" aria-hidden="true" className="h-auto w-7 flex-shrink-0">
      <g transform="translate(1 1)">
        <g transform="translate(95 80.333)">
          <path d="M59.158 47.515c5.763-9.884 5.763-22.131.015-31.99A29.743 29.743 0 0 0 48.01 4.35 31.141 31.141 0 0 0 32.02.012h-.052a31.519 31.519 0 0 0-15.909 4.314C1.07 13.096-3.988 32.426 4.784 47.415a30.356 30.356 0 0 0 11.185 11.27c9.867 5.752 22.114 5.753 31.973.006a29.725 29.725 0 0 0 11.216-11.176" fill="#00874d" />
        </g>
        <polygon points="146.128 92.031 120.031 118.207 107.812 105.909 101.883 111.838 120.027 130.165 152.042 98.138" fill="#FFFFFF" />
        <path d="M36 0a26.51 26.51 0 0 0-9.75 2.25L2.47 13.83a.21.21 0 0 0 .09.41h56.98L72.516 0H36zm116.9 13.79L129.23 2.25A26.51 26.51 0 0 0 119.48 0H82.924L96.04 14.24h56.75a.239.239 0 0 0 .234-.246.242.242 0 0 0-.124-.204M97 21.11v38.11H58.24V21.11H0v112.94a3.44 3.44 0 0 0 3.44 3.44h96.519a36.022 36.022 0 0 1-5.12-6.886c-5.002-8.548-6.381-18.566-3.866-28.18 2.515-9.615 8.625-17.673 17.201-22.693a37.24 37.24 0 0 1 18.793-5.096c.082-.002.165 0 .248 0a36.638 36.638 0 0 1 18.659 5.109 35.289 35.289 0 0 1 9.316 7.693V21.11H97z" fill="#2E3748" />
      </g>
    </svg>
  )
}

function PackageNotes({ note, loading }: { note: ExternalFeedPackageNotesItem | undefined; loading: boolean }) {
  if (loading) return <div aria-label="Loading package notes" className="mt-1.5 h-3.5 w-48 rounded bg-slate-100 animate-pulse" />
  if (note?.succeeded && note.notes) return <p className="m-0 mt-1 whitespace-pre-wrap break-words text-sm text-slate-600">{note.notes}</p>
  if (note && !note.succeeded && note.failureReason) return <p className="m-0 mt-1 text-sm text-amber-600">{note.failureReason}</p>
  return null
}

function PackageItem({ pkg, note, notesLoading }: { pkg: ReleasePackageRow; note: ExternalFeedPackageNotesItem | undefined; notesLoading: boolean }) {
  const published = note?.succeeded ? note.published : pkg.published

  return (
    <li className={`px-6 py-4 first:border-t-0 ${ROW_RULE}`}>
      <div className="flex items-center gap-3">
        <PackageIcon />
        <dfn title={pkg.title} className="min-w-0 break-words text-sm font-semibold not-italic leading-6 text-slate-800">
          {pkg.displayName} version <span className="font-mono">{pkg.version || '-'}</span>
        </dfn>
      </div>
      <div className="ml-10">
        <p className="m-0 mt-1 text-xs text-emerald-600">Package reference resolved</p>
        <PackageNotes note={note} loading={notesLoading && Boolean(pkg.noteLookupKey) && !note} />
        <p className="m-0 mt-1 text-xs tabular-nums text-slate-500">Published {formatShortDateTime(published) || 'date unknown'}</p>
      </div>
    </li>
  )
}

interface PackageListProps {
  packages: ReleasePackageRow[]
  notesByKey: Map<string, ExternalFeedPackageNotesItem>
  notesLoading: boolean
  releaseNote: string | undefined
}

function ReleaseNote({ text }: { text: string }) {
  return (
    <div className={`px-6 py-4 ${ROW_RULE}`}>
      <div className="mb-1 text-sm font-medium text-slate-700">Release notes</div>
      <p className="m-0 whitespace-pre-wrap text-sm text-slate-600">{text}</p>
    </div>
  )
}

export function PackageList({ packages, notesByKey, notesLoading, releaseNote }: PackageListProps) {
  return (
    <>
      {packages.length === 0 && <EmptyNote>This release doesn&apos;t include any packages.</EmptyNote>}
      {packages.length > 0 && (
        <ul className="m-0 list-none p-0">
          {packages.map((pkg) => <PackageItem key={pkg.key} pkg={pkg} note={pkg.noteLookupKey ? notesByKey.get(pkg.noteLookupKey) : undefined} notesLoading={notesLoading} />)}
        </ul>
      )}
      {releaseNote && <ReleaseNote text={releaseNote} />}
    </>
  )
}

// ── Variable snapshot table ──────────────────────────────────────────────────

const SNAPSHOT_GRID = 'grid grid-cols-[24%_38%_23%_15%]'

function ScopeChips({ rowKey, scopes }: { rowKey: string; scopes: string[] }) {
  if (scopes.length === 0) return <span className="text-slate-400">Unscoped</span>

  return (
    <div className="flex flex-wrap gap-1">
      {scopes.map((scope, index) => <span key={`${rowKey}-scope-${index}`} className="inline-flex max-w-full items-center break-all rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">{scope}</span>)}
    </div>
  )
}

function SnapshotSourceCell({ row }: { row: SnapshotRow }) {
  if (!row.source.href) return <>{row.source.label}</>

  return <Link to={row.source.href} className="text-squid-blue hover:underline">{row.source.label}</Link>
}

function SnapshotTableRow({ row, showName }: { row: SnapshotRow; showName: boolean }) {
  return (
    <div className={`${SNAPSHOT_GRID} ${showName ? ROW_RULE : ''} min-h-[44px] text-sm transition-colors hover:bg-[#fbfaf8]`}>
      <div className="break-all px-3 py-2 font-mono text-slate-800">{showName ? row.name : null}</div>
      <div className="break-all px-3 py-2 font-mono text-slate-700">{row.isSensitive ? <span className="text-slate-400">••••••••</span> : (row.value || <span className="text-slate-400">empty</span>)}</div>
      <div className="px-3 py-2"><ScopeChips rowKey={row.key} scopes={row.scopes} /></div>
      <div className="break-words px-3 py-2 text-slate-500"><SnapshotSourceCell row={row} /></div>
    </div>
  )
}

export function SnapshotTable({ rows, loading, filterText }: { rows: SnapshotRow[]; loading: boolean; filterText: string }) {
  return (
    <div className="max-h-[460px] overflow-auto rounded-lg border border-slate-200/70 bg-white">
      <div className={`${SNAPSHOT_GRID} sticky top-0 z-10 text-[11px] font-semibold uppercase tracking-wider text-slate-400 ${BAND}`}>
        {['Name', 'Value', 'Scope', 'Source'].map((label) => <div key={label} className="px-3 py-2">{label}</div>)}
      </div>
      {loading && <SnapshotSkeletonRows />}
      {!loading && rows.length === 0 && <p className="m-0 px-3 py-6 text-center text-sm text-slate-500">{filterText.trim() ? `No variables match “${filterText.trim()}”.` : 'This snapshot has no variables.'}</p>}
      {!loading && rows.map((row, index) => <SnapshotTableRow key={row.key} row={row} showName={index === 0 || rows[index - 1].name !== row.name} />)}
    </div>
  )
}
