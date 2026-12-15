import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Badge, Button, Spin } from 'antd'
import { ArrowRightOutlined, PlusOutlined, RobotOutlined, UnorderedListOutlined } from '@ant-design/icons'
import { Link } from 'react-router-dom'
import { useSpace } from 'contexts/SpaceContext'
import { usePermissions } from 'contexts/PermissionContext'
import ConversationList from './ConversationList'
import Composer from './Composer'
import { applyContextToMessage, type PageContext } from './pageContext'
import { getFollowUpSuggestions, getStarterSuggestions, type SuggestionChip } from './suggestions'
import ThreadView from './ThreadView'
import { useApprovalDecision } from './useApprovalDecision'
import type { AssistantChat } from './useAssistantChat'
import { usePageContext } from './usePageContext'
import './assistant.css'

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

function emptyHeading(context: PageContext): string {
  if (context.kind === 'deployment' && context.projectName && context.deploymentId) return `${context.projectName} · Deployment #${context.deploymentId}`
  if (context.kind === 'release' && context.projectName && context.releaseVersion) return `${context.projectName} ${context.releaseVersion}`
  if (context.projectName) return `Ask about ${context.projectName}`
  if (context.kind === 'environments') return 'Environments'
  if (context.kind === 'targets' || context.kind === 'target') return 'Deployment targets'
  if (context.kind === 'tasks') return 'Tasks'

  return `Squid Assistant`
}

function EmptyThread({ context, disabled, onPick }: { context: PageContext; disabled: boolean; onPick: (chip: SuggestionChip) => void }) {
  const starters = useMemo(() => getStarterSuggestions(context), [context])

  return (
    <div className="sq-asst-empty" data-testid="assistant-empty-state">
      <div className="flex items-start gap-3">
        <span className="sq-asst-empty-badge flex-shrink-0" aria-hidden>
          <RobotOutlined className="text-base" />
        </span>
        <div className="min-w-0">
          <div className="text-sm font-semibold text-[var(--sq-text-primary)]">{emptyHeading(context)}</div>
          <p className="m-0 mt-1 text-xs leading-relaxed text-[var(--sq-text-secondary)]">
            Reads run automatically across {context.spaceName}. Deployments preview first and wait for your approval right in this thread.
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-1.5" role="group" aria-label="Starter prompts" data-testid="starter-prompts">
        {starters.map((chip) => (
          <button
            key={chip.id}
            type="button"
            className="sq-asst-starter-btn"
            disabled={disabled}
            title={chip.prompt}
            onClick={() => onPick(chip)}
          >
            <span className="min-w-0 flex-1">{chip.label}</span>
            <ArrowRightOutlined className="flex-shrink-0 text-[11px] text-[var(--sq-text-tertiary)]" aria-hidden />
          </button>
        ))}
      </div>
    </div>
  )
}

function Thread({ chat, open, onApprovalsChanged }: { chat: AssistantChat; open: boolean; onApprovalsChanged: () => void }) {
  const { space } = useSpace()
  const pageContext = usePageContext(open)
  const [dismissedContextKey, setDismissedContextKey] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const decision = useApprovalDecision({
    onSettled: onApprovalsChanged,
    onDecided: (planId, action) => chat.markDecided(planId, action === 'approve' ? 'approved' : 'rejected'),
  })

  const contextAttached = Boolean(pageContext.chipLabel) && dismissedContextKey !== pageContext.key
  const empty = chat.thread.length === 0 && !chat.running
  const composerDisabled = chat.running || chat.sending || chat.loadingThread

  const sendWithContext = (rawText: string) => {
    const outgoing = contextAttached ? applyContextToMessage(rawText, pageContext) : rawText
    return chat.send(outgoing)
  }

  const sendChip = (chip: SuggestionChip) => {
    if (composerDisabled) return
    void sendWithContext(chip.prompt)
  }

  const lastUserMessage = useMemo(() => {
    for (let i = chat.thread.length - 1; i >= 0; i -= 1) {
      const entry = chat.thread[i]
      if (entry.kind === 'user' && entry.text.trim()) return entry.text
    }
    return null
  }, [chat.thread])

  const followUps = useMemo(
    () => getFollowUpSuggestions({
      entries: chat.thread,
      pageContext,
      running: chat.running,
      awaitingApproval: chat.awaitingApproval,
      endNote: chat.endNote,
    }),
    [chat.awaitingApproval, chat.endNote, chat.running, chat.thread, pageContext],
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto pr-0.5">
        {chat.loadingThread ? (
          <div className="flex items-center justify-center py-8"><Spin /></div>
        ) : null}
        {empty && !chat.loadingThread ? (
          <EmptyThread context={pageContext} disabled={composerDisabled} onPick={sendChip} />
        ) : null}
        <ThreadView
          entries={chat.thread}
          working={chat.running && !chat.awaitingApproval}
          runStartedAt={chat.runStartedAt}
          spaceId={space.id}
          endNote={chat.endNote}
          approvalActions={{ busyId: decision.busyId, onApprove: decision.approve, onReject: decision.reject }}
          suggestions={empty ? [] : followUps}
          onSelectSuggestion={sendChip}
          onRetry={lastUserMessage && !composerDisabled ? () => { void chat.send(lastUserMessage) } : undefined}
          scrollRef={scrollRef}
        />
        {decision.holder}
        {decision.notice?.type === 'error' ? <Alert className="mt-2" type="error" showIcon closable message={decision.notice.text} onClose={decision.clearNotice} /> : null}
        {chat.streamLost ? (
          <Alert
            className="mt-2"
            type="warning"
            showIcon
            message="The connection to the assistant was lost."
            action={<Button size="small" onClick={chat.reconnect}>Reconnect</Button>}
          />
        ) : null}
      </div>
      <Notice chat={chat} />
      <Composer
        disabled={composerDisabled}
        running={chat.running}
        awaiting={chat.awaitingApproval}
        stopping={chat.stopping}
        pageContext={pageContext}
        contextAttached={contextAttached}
        onToggleContext={(attached) => setDismissedContextKey(attached ? null : pageContext.key)}
        onSend={sendWithContext}
        onStop={chat.stop}
      />
    </div>
  )
}

export default function ChatTab({ chat, open = true, onApprovalsChanged = () => {} }: { chat: AssistantChat; open?: boolean; onApprovalsChanged?: () => void }) {
  const [view, setView] = useState<'thread' | 'list'>('thread')

  // Whoever explicitly opens a conversation (the list, or the Approvals tab) wants to see its thread;
  // background auto-reopen must not yank the user out of the list if they already clicked Conversations.
  useEffect(() => {
    if (chat.manualSelectSeq > 0) setView('thread')
  }, [chat.manualSelectSeq])

  const toggleList = () => {
    const next = view === 'list' ? 'thread' : 'list'
    if (next === 'list') chat.refreshConversationStatuses()
    setView(next)
  }

  const choose = (id: string) => {
    chat.select(id)
    setView('thread')
  }

  const startNew = () => {
    chat.startNew()
    setView('thread')
  }

  const otherAwaitingCount = Object.entries(chat.conversationStatuses)
    .filter(([id, status]) => id !== chat.selectedId && status === 'AwaitingApproval')
    .length

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="sq-asst-toolbar">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Badge dot={otherAwaitingCount > 0} offset={[-2, 4]} color="var(--sq-warning)">
            <Button
              size="small"
              type={view === 'list' ? 'default' : 'text'}
              icon={<UnorderedListOutlined />}
              aria-label="Conversations"
              aria-pressed={view === 'list'}
              title="Conversations"
              onClick={toggleList}
            />
          </Badge>
          <span className="sq-asst-title">
            {view === 'list' ? 'Conversations' : (chat.selectedTitle || '')}
          </span>
        </div>
        <Button size="small" icon={<PlusOutlined />} onClick={startNew}>New conversation</Button>
      </div>
      {view === 'list' ? (
        <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
          <ConversationList
            conversations={chat.conversations}
            selectedId={chat.selectedId}
            statuses={chat.conversationStatuses}
            loading={chat.loadingList}
            error={chat.listError}
            hasMore={chat.hasMoreConversations}
            onSelect={choose}
            onLoadMore={chat.loadMoreConversations}
          />
        </div>
      ) : <Thread chat={chat} open={open} onApprovalsChanged={onApprovalsChanged} />}
    </div>
  )
}
