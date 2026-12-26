import React, { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { Dropdown, Modal } from 'antd'
import type { MenuProps } from 'antd'
import { CloseOutlined, LeftOutlined, MoreOutlined, RightOutlined, SearchOutlined } from '@ant-design/icons'
import { useSaveShortcut, useUnsavedLeaveWarning } from 'components/ui/useSaveShortcut'
import { CalmLoadingPlaceholder } from 'components/ui/SmoothLoading'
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
    <div className="mb-6 flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="m-0 text-[24px] font-semibold tracking-[-0.025em] text-slate-900 leading-tight">{title}</h1>
        {description ? <p className="m-0 mt-1.5 max-w-[680px] text-[13.5px] leading-5 text-slate-500">{description}</p> : null}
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
  const body = <ResourceRowBody icon={icon} title={title} badges={badges} description={description} meta={meta} actions={actions} navigable={Boolean(to)} />

  if (to) return <Link to={to} className="sq-list-row" data-interactive="true">{body}</Link>

  if (onClick) {
    const onKeyDown = (event: React.KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onClick() }
    }

    return <div role="button" tabIndex={0} className="sq-list-row" data-interactive="true" onClick={onClick} onKeyDown={onKeyDown}>{body}</div>
  }

  return <div className="sq-list-row">{body}</div>
}

function ResourceRowBody({ icon, title, badges, description, meta, actions, navigable }: Omit<ResourceRowProps, 'to' | 'onClick'> & { navigable?: boolean }) {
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
      {navigable && !actions ? <RightOutlined className="sq-list-row-chevron flex-shrink-0 text-[10px]" aria-hidden="true" /> : null}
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
  success: { dot: '#059669', chip: 'rgba(5, 150, 105, 0.09)', text: '#047857' },
  warning: { dot: '#d97706', chip: 'rgba(217, 119, 6, 0.1)', text: '#92400e' },
  danger: { dot: '#dc2626', chip: 'rgba(220, 38, 38, 0.09)', text: '#b91c1c' },
  info: { dot: '#0071e3', chip: 'rgba(0, 113, 227, 0.09)', text: '#005bb5' },
  neutral: { dot: '#94a3b8', chip: '#f3f4f6', text: '#4b5563' },
}

export function StatusDot({ tone, label }: { tone: StatusTone; label?: string }) {
  return <span className="sq-dot" style={{ background: TONE_STYLE[tone].dot }} title={label} aria-label={label} />
}

export function StatusChip({ tone, children, dot = true }: { tone: StatusTone; children: React.ReactNode; dot?: boolean }) {
  const style = TONE_STYLE[tone]
  return (
    <span className="sq-chip" data-tone={tone} style={{ background: style.chip, color: style.text }}>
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
    <div className="sq-data-enter flex flex-col items-center px-6 py-12 text-center">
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
      action={<button type="button" className="sq-btn sq-btn-neutral" onClick={onClear}>Clear filter</button>}
    />
  )
}

export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <CalmLoadingPlaceholder
      rows={rows}
      minHeight={Math.max(150, Math.min(rows, 5) * 58)}
      label="Loading"
      variant="list"
    />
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
  useUnsavedLeaveWarning(dirty)

  return (
    <div className="sq-detail-header">
      <Link to={backTo} className="inline-flex items-center gap-1 text-[12.5px] text-slate-500 hover:text-slate-800"><LeftOutlined style={{ fontSize: 10 }} />{backLabel}</Link>
      <div className="mt-1.5 flex flex-wrap items-center gap-3">
        {icon ? <span className="sq-list-row-icon">{icon}</span> : null}
        <h1 className="m-0 min-w-0 truncate text-[22px] font-semibold tracking-[-0.02em] text-slate-900">{title}</h1>
        {badges}
        <div className="ml-auto flex items-center gap-2">
          {dirty ? <span className="sq-unsaved"><span className="sq-dot" style={{ background: 'var(--sq-warning)' }} />Unsaved changes</span> : null}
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

export interface DetailTabItem<T extends string = string> {
  key: T
  label: React.ReactNode
  extra?: React.ReactNode
}

/** Single unified Apple/Linear hairline tab bar shared across Targets, Accounts, Machine Policies & detail pages. */
export function DetailTabs<T extends string>({
  tabs,
  active,
  onChange,
  label = 'Section tabs',
}: {
  tabs: Array<DetailTabItem<T>>
  active: T
  onChange: (key: T) => void
  label?: string
}) {
  return (
    <nav className="mb-5 flex items-center gap-1 border-b border-[var(--sq-border-hairline)]" role="tablist" aria-label={label}>
      {tabs.map((tab) => {
        const selected = active === tab.key
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(tab.key)}
            className={[
              'relative -mb-px inline-flex items-center gap-1.5 border-0 bg-transparent px-3.5 py-2.5 text-[13.5px] transition-colors cursor-pointer select-none',
              selected
                ? 'font-semibold text-[#18181b]'
                : 'font-medium text-[#71717a] hover:text-[#18181b]',
            ].join(' ')}
          >
            {tab.label}
            {tab.extra}
            {selected ? (
              <span className="absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-squid-blue" aria-hidden="true" />
            ) : null}
          </button>
        )
      })}
    </nav>
  )
}

/** Segmented Expand all / Collapse all toolbar pill shared across detail settings & step editors. */
export function SectionExpandBar({
  onExpandAll,
  onCollapseAll,
  hint,
}: {
  onExpandAll: () => void
  onCollapseAll: () => void
  hint?: React.ReactNode
}) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <div className="text-[12px] text-[#71717a]">{hint ?? null}</div>
      <div className="inline-flex items-center rounded-lg border border-black/[0.08] bg-white p-0.5 shadow-[0_1px_2px_rgba(24,24,27,0.03)]">
        <button
          type="button"
          className="rounded-[6px] border-0 bg-transparent px-2.5 py-1 text-[11.5px] font-medium text-[#52525b] transition-colors hover:bg-black/[0.04] hover:text-[#18181b] cursor-pointer"
          onClick={onExpandAll}
        >
          Expand all
        </button>
        <span className="h-3 w-px bg-black/[0.08]" aria-hidden />
        <button
          type="button"
          className="rounded-[6px] border-0 bg-transparent px-2.5 py-1 text-[11.5px] font-medium text-[#52525b] transition-colors hover:bg-black/[0.04] hover:text-[#18181b] cursor-pointer"
          onClick={onCollapseAll}
        >
          Collapse all
        </button>
      </div>
    </div>
  )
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
