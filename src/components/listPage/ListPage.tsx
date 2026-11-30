import React, { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { Dropdown, Modal } from 'antd'
import type { MenuProps } from 'antd'
import { CloseOutlined, LeftOutlined, MoreOutlined, RightOutlined, SearchOutlined } from '@ant-design/icons'
import PageContainer from 'components/PageContainer'
import { pageCount, rangeLabel } from './listModel'
import './listPage.css'

// ── Page shell ───────────────────────────────────────────────────────────────

interface ListPageProps {
  title: React.ReactNode
  description?: React.ReactNode
  actions?: React.ReactNode
  toolbar?: React.ReactNode
  footer?: React.ReactNode
  children: React.ReactNode
}

// Title + one-line purpose + primary action, then one card holding toolbar, rows and pager (Octopus list page).
export function ListPage({ title, description, actions, toolbar, footer, children }: ListPageProps) {
  return (
    <PageContainer>
      <ListHeader title={title} description={description} actions={actions} />
      <div className="sq-list-card">
        {toolbar ? <div className="sq-list-toolbar">{toolbar}</div> : null}
        {children}
        {footer}
      </div>
    </PageContainer>
  )
}

export function ListHeader({ title, description, actions }: Pick<ListPageProps, 'title' | 'description' | 'actions'>) {
  return (
    <div className="mb-5 flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="m-0 text-[22px] font-semibold tracking-[-0.02em] text-slate-900">{title}</h1>
        {description ? <p className="m-0 mt-1 max-w-[680px] text-[13.5px] leading-5 text-slate-500">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  )
}

// ── Search ───────────────────────────────────────────────────────────────────

interface ListSearchProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  label?: string
}

function isTypingTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  return Boolean(element && (element.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName)))
}

// "/" focuses the filter from anywhere on the page, like Octopus and GitHub.
function useSlashToFocus(ref: React.RefObject<HTMLInputElement>) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || isTypingTarget(event.target)) return

      event.preventDefault()
      ref.current?.focus()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [ref])
}

export function ListSearch({ value, onChange, placeholder = 'Filter by name…', label }: ListSearchProps) {
  const ref = useRef<HTMLInputElement>(null)
  useSlashToFocus(ref)

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape' && value) onChange('')
  }

  return (
    <label className="sq-search">
      <SearchOutlined className="sq-search-icon" />
      <input ref={ref} type="search" className="border-0" value={value} placeholder={placeholder} aria-label={label ?? placeholder} onChange={(event) => onChange(event.target.value)} onKeyDown={onKeyDown} />
      {value ? <SearchClear onClear={() => { onChange(''); ref.current?.focus() }} /> : <kbd className="sq-search-key">/</kbd>}
    </label>
  )
}

function SearchClear({ onClear }: { onClear: () => void }) {
  return (
    <button type="button" className="sq-search-clear" aria-label="Clear filter" onClick={onClear}>
      <CloseOutlined style={{ fontSize: 10 }} />
    </button>
  )
}

// ── Rows ─────────────────────────────────────────────────────────────────────

interface ResourceRowProps {
  to?: string
  onClick?: () => void
  icon?: React.ReactNode
  title: React.ReactNode
  badges?: React.ReactNode
  description?: React.ReactNode
  meta?: React.ReactNode
  actions?: React.ReactNode
}

// One resource per row: icon tile, name (link colour), badges, one-line summary; trailing meta + row actions.
export function ResourceRow({ to, onClick, icon, title, badges, description, meta, actions }: ResourceRowProps) {
  const body = <ResourceRowBody icon={icon} title={title} badges={badges} description={description} meta={meta} actions={actions} />

  if (to) return <Link to={to} className="sq-list-row" data-interactive="true">{body}</Link>

  if (onClick) {
    const onKeyDown = (event: React.KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onClick() }
    }

    return <div role="button" tabIndex={0} className="sq-list-row" data-interactive="true" onClick={onClick} onKeyDown={onKeyDown}>{body}</div>
  }

  return <div className="sq-list-row">{body}</div>
}

function ResourceRowBody({ icon, title, badges, description, meta, actions }: Omit<ResourceRowProps, 'to' | 'onClick'>) {
  return (
    <>
      {icon ? <span className="sq-list-row-icon">{icon}</span> : null}
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="sq-list-row-title truncate">{title}</span>
          {badges}
        </div>
        {description ? <div className="mt-0.5 truncate text-[13px] leading-5 text-slate-500">{description}</div> : null}
      </div>
      {meta ? <div className="hidden flex-shrink-0 items-center gap-3 text-[12.5px] text-slate-500 sm:flex">{meta}</div> : null}
      {actions ? <RowActions>{actions}</RowActions> : null}
    </>
  )
}

// Clicks inside row actions must not open the row.
function RowActions({ children }: { children: React.ReactNode }) {
  const stop = (event: React.SyntheticEvent) => { event.stopPropagation(); event.preventDefault() }
  return <div className="flex flex-shrink-0 items-center gap-1" onClick={stop} onKeyDown={(event) => event.stopPropagation()}>{children}</div>
}

export function RowMenu({ items, label = 'More actions' }: { items: MenuProps['items']; label?: string }) {
  return (
    <Dropdown menu={{ items }} trigger={['click']} placement="bottomRight">
      <button type="button" className="sq-btn sq-btn-icon" aria-label={label}>
        <MoreOutlined />
      </button>
    </Dropdown>
  )
}

export function ListRows({ children }: { children: React.ReactNode }) {
  return <div className="sq-list-rows">{children}</div>
}

// A titled band inside the list card, for lists Octopus groups by kind (accounts by type, targets by environment).
export function ListGroup({ title, count, children }: { title: React.ReactNode; count?: number; children: React.ReactNode }) {
  return (
    <section className="sq-list-group">
      <header className="sq-list-group-head">
        <span>{title}</span>
        {count != null ? <span className="tabular-nums text-slate-400">{count}</span> : null}
      </header>
      <ListRows>{children}</ListRows>
    </section>
  )
}

// ── Status ───────────────────────────────────────────────────────────────────

export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral'

const TONE_STYLE: Record<StatusTone, { dot: string; chip: string; text: string }> = {
  success: { dot: '#00874d', chip: 'rgba(0, 135, 77, 0.09)', text: '#006b3d' },
  warning: { dot: '#d97706', chip: 'rgba(217, 119, 6, 0.1)', text: '#92400e' },
  danger: { dot: '#d63d3d', chip: 'rgba(214, 61, 61, 0.09)', text: '#9f1d1d' },
  info: { dot: '#0d80d8', chip: 'rgba(13, 128, 216, 0.09)', text: '#0a5c9c' },
  neutral: { dot: '#94a3b8', chip: '#f1f5f9', text: '#475569' },
}

export function StatusDot({ tone, label }: { tone: StatusTone; label?: string }) {
  return <span className="sq-dot" style={{ background: TONE_STYLE[tone].dot }} title={label} aria-label={label} />
}

export function StatusChip({ tone, children, dot = true }: { tone: StatusTone; children: React.ReactNode; dot?: boolean }) {
  const style = TONE_STYLE[tone]
  return (
    <span className="sq-chip" style={{ background: style.chip, color: style.text }}>
      {dot ? <span className="sq-dot" style={{ width: 6, height: 6, background: style.dot }} /> : null}
      {children}
    </span>
  )
}

// ── Empty / loading ──────────────────────────────────────────────────────────

interface EmptyStateProps {
  icon?: React.ReactNode
  title: React.ReactNode
  description?: React.ReactNode
  action?: React.ReactNode
}

// Never just "No items found": say what this list is for and offer the next step.
export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      {icon ? <span className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-[22px] text-slate-500">{icon}</span> : null}
      <div className="text-[15px] font-semibold text-slate-800">{title}</div>
      {description ? <p className="m-0 mt-1 max-w-[420px] text-[13px] leading-5 text-slate-500">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  )
}

export function NoMatches({ query, onClear }: { query: string; onClear: () => void }) {
  return (
    <EmptyState
      icon={<SearchOutlined />}
      title={`Nothing matches “${query.trim()}”`}
      description="Check the spelling or try a shorter filter."
      action={<button type="button" className="sq-btn sq-btn-secondary" onClick={onClear}>Clear filter</button>}
    />
  )
}

export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="sq-list-row">
          <span className="sq-skeleton h-9 w-9 flex-shrink-0 rounded-[9px]" />
          <div className="flex-1 space-y-2">
            <div className="sq-skeleton h-3" style={{ width: `${32 + ((index * 17) % 30)}%` }} />
            <div className="sq-skeleton h-2.5" style={{ width: `${48 + ((index * 11) % 30)}%` }} />
          </div>
        </div>
      ))}
    </div>
  )
}

// ── Pagination ───────────────────────────────────────────────────────────────

interface ListPaginationProps {
  page: number
  pageSize: number
  total: number
  onChange: (page: number) => void
}

// "1–30 of 45  ‹ ›" — hidden while everything fits on one page.
export function ListPagination({ page, pageSize, total, onChange }: ListPaginationProps) {
  if (total <= pageSize) return null

  const last = pageCount(total, pageSize)

  return (
    <nav className="sq-pager" aria-label="Pagination">
      <span className="tabular-nums">{rangeLabel(page, pageSize, total)}</span>
      <button type="button" className="sq-btn sq-btn-square" aria-label="Previous page" disabled={page <= 1} onClick={() => onChange(page - 1)}><LeftOutlined style={{ fontSize: 11 }} /></button>
      <button type="button" className="sq-btn sq-btn-square" aria-label="Next page" disabled={page >= last} onClick={() => onChange(page + 1)}><RightOutlined style={{ fontSize: 11 }} /></button>
    </nav>
  )
}

// ── Detail header + save ─────────────────────────────────────────────────────

interface DetailHeaderProps {
  backTo: string
  backLabel: string
  title: React.ReactNode
  icon?: React.ReactNode
  badges?: React.ReactNode
  dirty?: boolean
  saving?: boolean
  onSave?: () => void
  saveLabel?: string
  menu?: MenuProps['items']
  extra?: React.ReactNode
}

// Sticky detail header: back link, name, unsaved marker and one Save button (greyed until there is something to save, ⌘/Ctrl+S).
export function DetailHeader({ backTo, backLabel, title, icon, badges, dirty = false, saving = false, onSave, saveLabel = 'Save', menu, extra }: DetailHeaderProps) {
  useSaveShortcut(onSave && dirty && !saving ? onSave : undefined)
  useLeaveWarning(dirty)

  return (
    <div className="sq-detail-header">
      <Link to={backTo} className="inline-flex items-center gap-1 text-[12.5px] text-slate-500 hover:text-slate-800"><LeftOutlined style={{ fontSize: 10 }} />{backLabel}</Link>
      <div className="mt-1.5 flex flex-wrap items-center gap-3">
        {icon ? <span className="sq-list-row-icon">{icon}</span> : null}
        <h1 className="m-0 min-w-0 truncate text-[22px] font-semibold tracking-[-0.02em] text-slate-900">{title}</h1>
        {badges}
        <div className="ml-auto flex items-center gap-2">
          {dirty ? <span className="sq-unsaved"><span className="sq-dot" style={{ background: '#d97706' }} />Unsaved changes</span> : null}
          {extra}
          {onSave ? <SaveButton dirty={dirty} saving={saving} onSave={onSave} label={saveLabel} /> : null}
          {menu && menu.length > 0 ? <RowMenu items={menu} /> : null}
        </div>
      </div>
    </div>
  )
}

export function SaveButton({ dirty, saving, onSave, label = 'Save' }: { dirty: boolean; saving: boolean; onSave: () => void; label?: string }) {
  return (
    <button type="button" className={`sq-btn sq-btn-primary ${saving ? 'is-loading' : ''}`} aria-busy={saving} disabled={!dirty || saving} onClick={onSave} title={dirty ? 'Save (⌘S)' : 'No changes to save'}>
      {saving ? <span className="sq-btn-spinner" aria-hidden /> : null}
      {saving ? 'Saving…' : label}
    </button>
  )
}

function useSaveShortcut(onSave: (() => void) | undefined) {
  const latest = useRef(onSave)
  latest.current = onSave

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') return

      event.preventDefault()
      latest.current?.()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}

function useLeaveWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return

    const onBeforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])
}

// ── Delete ───────────────────────────────────────────────────────────────────

interface ConfirmDeleteOptions {
  kind: string
  name: string
  consequence?: React.ReactNode
  onConfirm: () => Promise<unknown>
}

// One delete dialog everywhere: names the thing, says what happens, red Delete that waits for the server.
export function confirmDelete({ kind, name, consequence, onConfirm }: ConfirmDeleteOptions) {
  Modal.confirm({
    title: `Delete ${kind} “${name}”?`,
    content: consequence ?? 'This cannot be undone.',
    okText: 'Delete',
    okButtonProps: { danger: true },
    cancelText: 'Cancel',
    centered: true,
    autoFocusButton: 'cancel',
    onOk: onConfirm,
  })
}
