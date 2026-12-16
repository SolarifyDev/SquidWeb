import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Button, Input, Modal, Spin } from 'antd'
import {
  CloseOutlined,
  DeleteOutlined,
  LoadingOutlined,
  PlusOutlined,
  SearchOutlined,
} from '@ant-design/icons'
import type { AssistantConversation, AssistantRunStatus } from 'pages/apis/assistantConversation'
import type { PlanApproval } from 'pages/apis/planApproval'
import { displayTitle } from './conversationTitle'
import { formatRelativeTime, groupConversationsByDate } from './conversationGroups'
import PendingApprovalsSection from './PendingApprovalsSection'
import type { DeleteOutcome } from './useAssistantChat'

const SEARCH_THRESHOLD = 8
const INFINITE_SCROLL_THRESHOLD_PX = 64
const FOCUSABLE_SELECTOR = 'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'

export interface ConversationSidebarProps {
  mode: 'split' | 'overlay'
  conversations: AssistantConversation[]
  totalCount: number
  selectedId: string | null
  statuses: Record<string, AssistantRunStatus>
  loading: boolean
  error: string | null
  hasMore: boolean
  externalApprovals: PlanApproval[]
  approvalsError: string | null
  onSelect: (id: string) => void
  onStartNew: () => void
  onLoadMore: () => void
  onApprovalsChanged: () => void
  onApprovalDecided?: (planId: string, action: 'approve' | 'reject') => void
  onClose: () => void
  /** Deletes a conversation for good. Without it the rows have no delete button. */
  onDelete?: (id: string) => Promise<DeleteOutcome>
}

function StatusIndicator({ status }: { status?: AssistantRunStatus }) {
  if (status === 'AwaitingApproval') {
    return (
      <span
        className="sq-asst-conv-marker"
        data-tone="waiting"
        data-testid="conv-status-awaiting"
        title="Needs approval"
      >
        <span className="sq-asst-conv-dot" aria-hidden />
        <span>Needs approval</span>
      </span>
    )
  }

  if (status === 'Running' || status === 'Queued') {
    return (
      <span
        className="sq-asst-conv-marker"
        data-tone="running"
        data-testid="conv-status-running"
        title="Running"
      >
        <LoadingOutlined spin className="text-[10px]" aria-hidden />
        <span>Running</span>
      </span>
    )
  }

  if (status === 'Cancelling') {
    return (
      <span
        className="sq-asst-conv-marker"
        data-tone="stopped"
        data-testid="conv-status-running"
        title="Stopping"
      >
        <span>Stopping</span>
      </span>
    )
  }

  return null
}

/**
 * Harness-grade collapsible conversation sidebar:
 * - Total conversation count badge in header.
 * - "New conversation" button right at the top.
 * - Compact "Waiting for you (n)" section for external (MCP / API-key) approvals.
 * - Search/filter input when more than 8 conversations exist (with clear loaded-scope notice).
 * - Date-grouped list (Today / Yesterday / Previous 7 days / Older) with relative timestamps,
 *   running/needs-approval status markers, current highlight, infinite scroll, and Load more.
 * - Focus moves in on open and traps Tab navigation while in overlay mode.
 */
export default function ConversationSidebar({
  mode,
  conversations,
  totalCount,
  selectedId,
  statuses,
  loading,
  error,
  hasMore,
  externalApprovals,
  approvalsError,
  onSelect,
  onStartNew,
  onLoadMore,
  onApprovalsChanged,
  onApprovalDecided,
  onClose,
  onDelete,
}: ConversationSidebarProps) {
  const [query, setQuery] = useState('')
  // The conversation a refused delete was for, so the message can go when that run ends or the person moves on.
  const [deleteError, setDeleteError] = useState<{ id: string; text: string } | null>(null)
  const wasActive = useRef(false)
  // The hook form keeps the app's theme (the static Modal.confirm cannot read it).
  const [modal, modalHolder] = Modal.useModal()
  const newButtonRef = useRef<HTMLButtonElement>(null)
  const asideRef = useRef<HTMLElement>(null)
  const listScrollRef = useRef<HTMLDivElement>(null)

  const displayTotal = Math.max(totalCount, conversations.length)
  const showSearch = displayTotal > SEARCH_THRESHOLD
  const normalizedQuery = query.trim().toLowerCase()

  const filtered = useMemo(() => {
    if (!normalizedQuery) return conversations
    return conversations.filter((item) => (item.title?.trim() || 'Untitled conversation').toLowerCase().includes(normalizedQuery))
  }, [conversations, normalizedQuery])

  const groups = useMemo(() => groupConversationsByDate(filtered), [filtered])

  // Move focus into the overlay sidebar on open so keyboard users land right inside it.
  useEffect(() => {
    if (mode !== 'overlay') return
    const container = asideRef.current
    if (!container) return
    if (!container.contains(document.activeElement)) {
      const first = container.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)
      ;(first ?? container).focus()
    }
  }, [mode])

  // A refused delete said a run is active: once that run is over, or the person opens another conversation, the message is stale.
  const refusedActive = deleteError ? statuses[deleteError.id] != null : false

  useEffect(() => {
    if (wasActive.current && !refusedActive) setDeleteError(null)
    wasActive.current = refusedActive
  }, [refusedActive])

  useEffect(() => { setDeleteError(null) }, [selectedId])

  const confirmDelete = (conversation: AssistantConversation, title: string) => {
    if (!onDelete) return
    let deleted = false

    modal.confirm({
      title: 'Delete this conversation?',
      content: `“${title}” and all of its messages will be deleted for good. This cannot be undone.`,
      okText: 'Delete',
      okButtonProps: { danger: true },
      onOk: async () => {
        setDeleteError(null)

        const outcome = await onDelete(conversation.id)

        if (outcome.ok) deleted = true
        else setDeleteError({ id: conversation.id, text: outcome.text })
      },
      // The row that had the focus is gone: keep the keyboard inside the sidebar.
      afterClose: () => { if (deleted) newButtonRef.current?.focus() },
    })
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (mode !== 'overlay' || event.key !== 'Tab') return
    const container = asideRef.current
    // The confirmation is rendered by this component but lives outside the sidebar: its Tab key is its own.
    if (!container || !container.contains(event.target as Node)) return

    const focusables = [...container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)]
    if (focusables.length === 0) return

    const first = focusables[0]
    const last = focusables[focusables.length - 1]
    const current = document.activeElement as HTMLElement | null

    if (event.shiftKey) {
      if (!current || current === first || !container.contains(current)) {
        event.preventDefault()
        last.focus()
      }
    } else if (!current || current === last || !container.contains(current)) {
      event.preventDefault()
      first.focus()
    }
  }

  const handleScroll = () => {
    if (!hasMore || loading) return
    const el = listScrollRef.current
    if (!el) return
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight
    if (distance <= INFINITE_SCROLL_THRESHOLD_PX) onLoadMore()
  }

  return (
    <aside
      ref={asideRef}
      tabIndex={mode === 'overlay' ? -1 : undefined}
      role={mode === 'overlay' ? 'dialog' : undefined}
      aria-modal={mode === 'overlay' ? true : undefined}
      className="sq-asst-sidebar"
      data-mode={mode}
      aria-label="Conversations sidebar"
      data-testid="conversation-sidebar"
      onKeyDown={handleKeyDown}
    >
      <div className="sq-asst-sidebar-top">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold text-[var(--sq-text-primary)]">Conversations</span>
            <span className="sq-asst-count-pill" data-testid="sidebar-total-count">
              {displayTotal}
            </span>
          </div>
          {mode === 'overlay' ? (
            <button
              type="button"
              className="sq-asst-icon-btn"
              aria-label="Close conversations"
              onClick={onClose}
            >
              <CloseOutlined className="text-[11px]" aria-hidden />
            </button>
          ) : null}
        </div>

        <button
          type="button"
          ref={newButtonRef}
          className="sq-asst-new-conv-btn"
          onClick={onStartNew}
        >
          <PlusOutlined className="text-xs" aria-hidden />
          <span>New conversation</span>
        </button>

        {showSearch ? (
          <>
            <Input
              size="small"
              allowClear
              prefix={<SearchOutlined className="text-[var(--sq-text-tertiary)]" />}
              placeholder="Search conversations…"
              aria-label="Search conversations"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="sq-asst-sidebar-search"
            />
            {normalizedQuery && hasMore ? (
              <div className="px-0.5 text-[11px] leading-snug text-[var(--sq-text-tertiary)]" role="status">
                Searching the {conversations.length} loaded of {displayTotal} conversations — load more to search older ones.
              </div>
            ) : null}
          </>
        ) : null}
      </div>

      <div
        ref={listScrollRef}
        className="sq-asst-sidebar-scroll"
        onScroll={handleScroll}
      >
        <PendingApprovalsSection
          items={externalApprovals}
          error={approvalsError}
          onChanged={onApprovalsChanged}
          onDecided={onApprovalDecided}
        />

        {error ? <div role="alert" className="px-2 py-1 text-xs text-[var(--sq-danger)]">{error}</div> : null}
        {deleteError ? <div role="alert" className="px-2 py-1 text-xs text-[var(--sq-danger)]">{deleteError.text}</div> : null}

        {groups.map((group) => (
          <div key={group.id} className="sq-asst-conv-group">
            <div className="sq-asst-conv-group-label">{group.label}</div>
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0" aria-label={group.label}>
              {group.items.map((conversation) => {
                const status = statuses[conversation.id] ?? conversation.activeRunStatus ?? undefined
                const active = conversation.id === selectedId
                const title = displayTitle(conversation.title) || 'Untitled conversation'

                return (
                  <li key={conversation.id} className="sq-asst-conv-row" data-deletable={onDelete ? 'true' : undefined}>
                    <button
                      type="button"
                      onClick={() => onSelect(conversation.id)}
                      aria-current={active ? 'true' : undefined}
                      className="sq-asst-sidebar-row"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--sq-text-primary)]">
                          {title}
                        </span>
                        <span
                          className="flex-shrink-0 text-[11px] tabular-nums text-[var(--sq-text-tertiary)]"
                          title={new Date(conversation.updatedDate).toLocaleString()}
                        >
                          {formatRelativeTime(conversation.updatedDate)}
                        </span>
                      </div>
                      {status ? (
                        <div className="mt-1 flex items-center">
                          <StatusIndicator status={status} />
                        </div>
                      ) : null}
                    </button>
                    {onDelete ? (
                      <button
                        type="button"
                        className="sq-asst-conv-delete"
                        aria-label={`Delete conversation ${title}`}
                        onClick={() => confirmDelete(conversation, title)}
                      >
                        <DeleteOutlined className="text-[12px]" aria-hidden />
                      </button>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          </div>
        ))}

        {loading ? (
          <div className="py-3 text-center">
            <Spin size="small" />
          </div>
        ) : null}

        {!loading && filtered.length === 0 && !error ? (
          <div className="px-2.5 py-5 text-center text-xs text-[var(--sq-text-tertiary)]">
            {normalizedQuery ? 'No matching conversations.' : 'No conversations in this space yet.'}
          </div>
        ) : null}

        {hasMore && !loading ? (
          <div className="px-1 pt-2">
            <Button size="small" block onClick={onLoadMore}>
              Load more
            </Button>
          </div>
        ) : null}
      </div>
      {modalHolder}
    </aside>
  )
}
