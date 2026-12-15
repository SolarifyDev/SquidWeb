import { Button, Spin } from 'antd'
import type { AssistantConversation } from 'pages/apis/assistantConversation'

interface ConversationListProps {
  conversations: AssistantConversation[]
  selectedId: string | null
  loading: boolean
  error: string | null
  hasMore: boolean
  onSelect: (id: string) => void
  onNew: () => void
  onLoadMore: () => void
}

export default function ConversationList({ conversations, selectedId, loading, error, hasMore, onSelect, onNew, onLoadMore }: ConversationListProps) {
  return (
    <div className="flex flex-col gap-2">
      <Button type="primary" onClick={onNew}>New conversation</Button>
      {error ? <div role="alert" className="text-xs text-red-600">{error}</div> : null}
      <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-label="Conversations">
        {conversations.map((conversation) => (
          <li key={conversation.id}>
            <button
              type="button"
              onClick={() => onSelect(conversation.id)}
              aria-current={conversation.id === selectedId ? 'true' : undefined}
              className={`w-full cursor-pointer rounded-md border px-3 py-2 text-left text-sm ${conversation.id === selectedId ? 'border-sky-400 bg-sky-50' : 'border-slate-200 bg-white hover:bg-slate-50'}`}
            >
              <div className="truncate font-medium text-slate-900">{conversation.title || 'Untitled conversation'}</div>
              <div className="text-xs text-slate-500">{new Date(conversation.updatedDate).toLocaleString()}</div>
            </button>
          </li>
        ))}
      </ul>
      {loading ? <Spin size="small" /> : null}
      {!loading && conversations.length === 0 && !error ? <div className="text-sm text-slate-500">No conversations in this space yet.</div> : null}
      {hasMore && !loading ? <Button onClick={onLoadMore}>Load more</Button> : null}
    </div>
  )
}
