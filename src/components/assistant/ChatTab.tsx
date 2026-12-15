import { useEffect, useState } from 'react'
import { Alert, Button, Spin } from 'antd'
import { PlusOutlined, UnorderedListOutlined } from '@ant-design/icons'
import { Link } from 'react-router-dom'
import { useSpace } from 'contexts/SpaceContext'
import { usePermissions } from 'contexts/PermissionContext'
import ConversationList from './ConversationList'
import Composer from './Composer'
import ThreadView from './ThreadView'
import type { AssistantChat } from './useAssistantChat'
import { useApprovalDecision } from './useApprovalDecision'

export const SETTINGS_SECTION = 'ai-agent'

function Notice({ chat }: { chat: AssistantChat }) {
  const { space } = useSpace()
  const { hasPermission } = usePermissions()
  const { notice } = chat

  if (!notice) return null

  const offerSettings = notice.problem === 'disabled' && hasPermission('AdministerSystem')

  return (
    <Alert
      type="warning"
      showIcon
      message={notice.text}
      action={offerSettings ? <Link to={`/${space.slug}/settings/${SETTINGS_SECTION}`}>Open AI Agent settings</Link> : undefined}
    />
  )
}

function Thread({ chat, onApprovalsChanged }: { chat: AssistantChat; onApprovalsChanged: () => void }) {
  const decision = useApprovalDecision({ onSettled: onApprovalsChanged, onDecided: (planId, action) => chat.markDecided(planId, action === 'approve' ? 'approved' : 'rejected') })
  const empty = chat.thread.length === 0 && !chat.running

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="min-h-0 flex-1 overflow-y-auto">
        {chat.loadingThread ? <Spin /> : null}
        {empty && !chat.loadingThread ? <div className="text-sm text-slate-500">Ask about your projects, deployments or targets. The assistant can read, and a change that needs approval waits for you under Approvals.</div> : null}
        <ThreadView entries={chat.thread} working={chat.running && !chat.awaitingApproval} endNote={chat.endNote} approvalActions={{ busyId: decision.busyId, onApprove: decision.approve, onReject: decision.reject }} />
        {decision.holder}
        {decision.notice?.type === 'error' ? <Alert className="mt-2" type="error" showIcon closable message={decision.notice.text} onClose={decision.clearNotice} /> : null}
        {chat.streamLost ? <Alert className="mt-2" type="warning" showIcon message="The connection to the assistant was lost." action={<Button size="small" onClick={chat.reconnect}>Reconnect</Button>} /> : null}
      </div>
      <Notice chat={chat} />
      <Composer disabled={chat.running || chat.sending || chat.loadingThread} running={chat.running} awaiting={chat.awaitingApproval} stopping={chat.stopping} onSend={chat.send} onStop={chat.stop} />
    </div>
  )
}

export default function ChatTab({ chat, onApprovalsChanged = () => {} }: { chat: AssistantChat; onApprovalsChanged?: () => void }) {
  const [view, setView] = useState<'thread' | 'list'>('thread')

  // Whoever opens a conversation (the list, or the Approvals tab) wants to see its thread.
  useEffect(() => setView('thread'), [chat.selectedId])

  const choose = (id: string) => {
    chat.select(id)
    setView('thread')
  }

  const startNew = () => {
    chat.startNew()
    setView('thread')
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex items-center justify-between">
        <Button size="small" type={view === 'list' ? 'default' : 'text'} icon={<UnorderedListOutlined />} aria-label="Conversations" aria-pressed={view === 'list'} title="Conversations" onClick={() => setView(view === 'list' ? 'thread' : 'list')} />
        <Button size="small" icon={<PlusOutlined />} onClick={startNew}>New conversation</Button>
      </div>
      {view === 'list' ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <ConversationList
            conversations={chat.conversations}
            selectedId={chat.selectedId}
            loading={chat.loadingList}
            error={chat.listError}
            hasMore={chat.hasMoreConversations}
            onSelect={choose}
            onLoadMore={chat.loadMoreConversations}
          />
        </div>
      ) : <Thread chat={chat} onApprovalsChanged={onApprovalsChanged} />}
    </div>
  )
}
