import { Button, Spin } from 'antd'
import { ClockCircleOutlined, LoadingOutlined } from '@ant-design/icons'
import type { AssistantConversation, AssistantRunStatus } from 'pages/apis/assistantConversation'

interface ConversationListProps {
  conversations: AssistantConversation[]
  selectedId: string | null
  statuses?: Record<string, AssistantRunStatus>
  loading: boolean
  error: string | null
  hasMore: boolean
  onSelect: (id: string) => void
  onLoadMore: () => void
}

function formatUpdated(iso: string): string {
  const date = new Date(iso)
  const timestamp = date.getTime()

  if (!Number.isFinite(timestamp)) return iso

  const diffSeconds = Math.floor((Date.now() - timestamp) / 1000)
  if (diffSeconds >= 0 && diffSeconds < 60) return 'Just now'
  if (diffSeconds >= 60 && diffSeconds < 3600) return `${Math.floor(diffSeconds / 60)}m ago`
  if (diffSeconds >= 3600 && diffSeconds < 86400) return `${Math.floor(diffSeconds / 3600)}h ago`

  return date.toLocaleString()
}

function ConversationStatusBadge({ status }: { status?: AssistantRunStatus }) {
  if (status === 'AwaitingApproval') {
    return (
      <span className="sq-asst-status-pill" data-tone="waiting" data-testid="conv-status-awaiting">
        <ClockCircleOutlined aria-hidden />
        <span>Needs approval</span>
      </span>
    )
  }

  if (status === 'Running' || status === 'Queued') {
    return (
      <span className="sq-asst-status-pill" data-tone="running" data-testid="conv-status-running">
        <LoadingOutlined spin aria-hidden />
        <span>Running</span>
      </span>
    )
  }

  if (status === 'Cancelling') {
    return (
      <span className="sq-asst-status-pill" data-tone="stopped" data-testid="conv-status-running">
        <span>Stopping</span>
      </span>
    )
  }

  return null
}

export default function ConversationList({ conversations, selectedId, statuses = {}, loading, error, hasMore, onSelect, onLoadMore }: ConversationListProps) {
  return (
    <div className="flex flex-col gap-2">
      {error ? <div role="alert" className="text-xs text-[var(--sq-danger)]">{error}</div> : null}
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0" aria-label="Conversations">
        {conversations.map((conversation) => {
          const status = statuses[conversation.id] ?? conversation.activeRunStatus ?? undefined

          return (
            <li key={conversation.id}>
              <button
                type="button"
                onClick={() => onSelect(conversation.id)}
                aria-current={conversation.id === selectedId ? 'true' : undefined}
                className="sq-asst-conv-btn"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 truncate text-sm font-medium text-[var(--sq-text-primary)]">
                    {conversation.title || 'Untitled conversation'}
                  </div>
                  <ConversationStatusBadge status={status} />
                </div>
                <div className="text-xs text-[var(--sq-text-tertiary)]" title={new Date(conversation.updatedDate).toLocaleString()}>
                  {formatUpdated(conversation.updatedDate)}
                </div>
              </button>
            </li>
          )
        })}
      </ul>
      {loading ? <div className="py-2 text-center"><Spin size="small" /></div> : null}
      {!loading && conversations.length === 0 && !error ? (
        <div className="rounded-xl border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] px-3.5 py-5 text-center text-sm text-[var(--sq-text-secondary)]">
          No conversations in this space yet.
        </div>
      ) : null}
      {hasMore && !loading ? <Button onClick={onLoadMore}>Load more</Button> : null}
    </div>
  )
}
