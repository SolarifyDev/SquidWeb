import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Spin } from 'antd'
import { ArrowRightOutlined, MenuFoldOutlined, MenuUnfoldOutlined, PlusOutlined } from '@ant-design/icons'
import { Link } from 'react-router-dom'
import { useSpace } from 'contexts/SpaceContext'
import { usePermissions } from 'contexts/PermissionContext'
import type { PlanApproval } from 'pages/apis/planApproval'
import AgentIcon from './AgentIcon'
import type { AssistantAvailability, AssistantConversationEngine } from 'pages/apis/assistantConversation'
import type { EndNote } from './ThreadView'
import { toolState } from './myComputer'
import { conversationEngineLabel, DEFAULT_ASSISTANT_ENGINE, type AssistantEngine } from './assistantEngine'
import Composer from './Composer'
import ConversationEngine from './ConversationEngine'
import EnginePicker from './EnginePicker'
import { displayTitle } from './conversationTitle'
import ConversationSidebar from './ConversationSidebar'
import { applyContextToMessage, type PageContext } from './pageContext'
import { getFollowUpSuggestions, getStarterSuggestions, type SuggestionChip } from './suggestions'
import ThreadView from './ThreadView'
import { useApprovalDecision } from './useApprovalDecision'
import type { AssistantChat } from './useAssistantChat'
import { SIDEBAR_SPLIT_MIN_WIDTH } from './useDrawerWidth'
import { useBuiltinModelName } from './useBuiltinModelName'
import { BUILTIN_ONLY, useEngineChoice, type EngineChoice } from './useEngineChoice'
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

/** What the person is told about the engine of the open conversation or the one about to start, when it needs saying. */
function EngineNotice({ chat, choice, availability, onOpenMyComputer }: { chat: AssistantChat; choice: EngineChoice; availability: AssistantAvailability; onOpenMyComputer: () => void }) {
  const engine = chat.selectedEngine

  if (!availability.supportsLocal) return null

  const openMyComputer = <Button type="link" size="small" className="!h-auto !p-0" onClick={onOpenMyComputer}>Open My computer</Button>

  if (engine?.kind === 'local') {
    if (!availability.localEngines) {
      return <Alert type="warning" showIcon data-testid="engine-notice" message="An administrator switched off answering with your own computer, so this conversation cannot continue. Start a new one." />
    }

    const runner = choice.computers.runners.find((item) => item.id === engine.runnerId)
    const gone = choice.computers.loaded && !runner
    const offline = runner ? !runner.online : engine.online === false
    const name = runner?.name ?? engine.runnerName ?? 'Your computer'

    if (gone) return <Alert type="warning" showIcon data-testid="engine-notice" message={`${name} was removed, so it cannot answer here. Start a new conversation to use another engine.`} />
    if (offline) {
      return <Alert type="info" showIcon data-testid="engine-notice" message={<>{`${name} is offline. Turn it on and keep its window open: a message waits for it for about 2 minutes.`} {openMyComputer}</>} />
    }

    return null
  }

  if (chat.selectedId) return null
  if (choice.engine != null || choice.pending) return null
  if (!availability.localEngines || !choice.computers.loaded || choice.options.length === 0) return null

  return <Alert type="info" showIcon data-testid="engine-notice" message={<>None of your computers can answer right now. Turn one on, or sign in to its AI tool. {openMyComputer}</>} />
}

/** A failure of the person's computer says what that tool needs now, when the computer's own list says it has one thing to do. */
function withToolAction(note: EndNote | null, engine: AssistantConversationEngine | null, choice: EngineChoice): EndNote | null {
  if (!note?.actions || engine?.kind !== 'local') return note

  const harness = choice.computers.runners.find((runner) => runner.id === engine.runnerId)?.harnesses.find((tool) => tool.id === engine.harness)
  const state = harness ? toolState(harness) : null

  if (state?.kind !== 'action') return note

  return { ...note, command: state.command, commandLabel: state.intro, actions: note.actions.includes('myComputer') ? note.actions : [...note.actions, 'myComputer'] }
}

/** The computer of an open conversation is offline: by the list of computers when it has been read, else as the conversation said. */
function localOffline(runnerId: string | null | undefined, online: boolean | null | undefined, choice: EngineChoice): boolean {
  const runner = choice.computers.runners.find((item) => item.id === runnerId)

  return runner ? !runner.online : online === false
}

function emptyHeading(context: PageContext): string {
  if (context.kind === 'deployment' && context.projectName && context.deploymentId) return `${context.projectName} · Deployment #${context.deploymentId}`
  if (context.kind === 'release' && context.projectName && context.releaseVersion) return `${context.projectName} ${context.releaseVersion}`
  if (context.projectName) return `Ask about ${context.projectName}`
  if (context.kind === 'environments') return 'Environments'
  if (context.kind === 'targets' || context.kind === 'target') return 'Deployment targets'
  if (context.kind === 'tasks') return 'Tasks'

  return 'Squid Agent'
}

interface NoEngineState {
  /** The computers are still being read. */
  loading: boolean
  /** The person has computers, but none can answer now. */
  hasComputers: boolean
  onOpenMyComputer: () => void
}

/** Nothing can answer a new conversation yet (the built-in assistant is not set up): both ways to get one going. */
function NoEngineThread({ state }: { state: NoEngineState }) {
  const { space } = useSpace()
  const { hasPermission } = usePermissions()

  return (
    <div className="sq-asst-empty" data-testid="assistant-no-engine">
      <div className="flex items-start gap-3">
        <span className="sq-asst-empty-badge flex-shrink-0" aria-hidden>
          <AgentIcon className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0">
          <div className="text-sm font-semibold text-[var(--sq-text-primary)]">Choose how the assistant answers</div>
          <p className="m-0 mt-1 text-xs leading-relaxed text-[var(--sq-text-secondary)]">The built-in assistant is not set up on this Squid yet.</p>
        </div>
      </div>

      {state.loading ? (
        <p className="m-0 text-xs text-[var(--sq-text-secondary)]">Looking for your computers…</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0 text-xs leading-relaxed text-[var(--sq-text-secondary)]">
          <li className="flex flex-col items-start gap-1.5">
            <span>
              {state.hasComputers
                ? 'None of your computers can answer right now. Turn one on, or sign in to its AI tool.'
                : 'Use your own computer: the AI tool you already use there answers, with your own subscription.'}
            </span>
            <Button size="small" type="primary" onClick={state.onOpenMyComputer}>{state.hasComputers ? 'Open My computer' : 'Connect your computer'}</Button>
          </li>
          <li className="flex flex-col items-start gap-1.5">
            <span>Or ask an administrator to set up the built-in assistant.</span>
            {hasPermission('AdministerSystem') ? <Link to={`/${space.slug}/settings/${SETTINGS_SECTION}`}>Open AI Agent settings</Link> : null}
          </li>
        </ul>
      )}
    </div>
  )
}

function EmptyThread({ context, disabled, onPick }: { context: PageContext; disabled: boolean; onPick: (chip: SuggestionChip) => void }) {
  const starters = useMemo(() => getStarterSuggestions(context), [context])

  return (
    <div className="sq-asst-empty" data-testid="assistant-empty-state">
      <div className="flex items-start gap-3">
        <span className="sq-asst-empty-badge flex-shrink-0" aria-hidden>
          <AgentIcon className="h-[18px] w-[18px]" />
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

interface ThreadProps {
  chat: AssistantChat
  open: boolean
  availability: AssistantAvailability
  choice: EngineChoice
  focusComposerSeq: number
  draft: { seq: number; text: string } | null
  pickerOpenRequested: boolean
  onPickerOpenHandled: () => void
  onChangeEngine: () => void
  onContinueWithBuiltin: (question: string) => void
  onOpenMyComputer: () => void
  registerPopoverDismiss?: (dismiss: (() => boolean) | null) => void
  onApprovalsChanged: () => void
}

function Thread({
  chat,
  open,
  availability,
  choice,
  focusComposerSeq,
  draft,
  pickerOpenRequested,
  onPickerOpenHandled,
  onChangeEngine,
  onContinueWithBuiltin,
  onOpenMyComputer,
  registerPopoverDismiss,
  onApprovalsChanged,
}: ThreadProps) {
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
  // A new conversation needs an engine that can answer; an open one has its own.
  const noEngine = chat.selectedId == null && choice.engine == null
  const waitingForChoice = chat.selectedId == null && choice.pending
  const composerDisabled = chat.running || chat.sending || chat.loadingThread || noEngine || waitingForChoice
  const modelName = useBuiltinModelName(open)

  const sendWithContext = useCallback((rawText: string) => {
    const outgoing = contextAttached ? applyContextToMessage(rawText, pageContext) : rawText
    return chat.send(outgoing, choice.engine)
  }, [chat, choice.engine, contextAttached, pageContext])

  const sendChip = useCallback((chip: SuggestionChip) => {
    if (composerDisabled) return
    void sendWithContext(chip.prompt)
  }, [composerDisabled, sendWithContext])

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

  const approvalActions = useMemo(
    () => ({ busyId: decision.busyId, onApprove: decision.approve, onReject: decision.reject }),
    [decision.approve, decision.busyId, decision.reject],
  )

  const shownEndNote = useMemo(() => withToolAction(chat.endNote, chat.selectedEngine, choice), [chat.endNote, chat.selectedEngine, choice])

  const onRetry = useMemo(
    () => (lastUserMessage && !composerDisabled ? () => { void chat.send(lastUserMessage) } : undefined),
    [chat, composerDisabled, lastUserMessage],
  )
  const continueWithBuiltin = useMemo(
    () => (lastUserMessage && availability.builtin ? () => onContinueWithBuiltin(lastUserMessage) : undefined),
    [availability.builtin, lastUserMessage, onContinueWithBuiltin],
  )

  const engineSlot = !availability.supportsLocal ? undefined : chat.selectedId != null ? (
    chat.selectedEngine ? (
      <ConversationEngine
        label={conversationEngineLabel(chat.selectedEngine, modelName)}
        local={chat.selectedEngine.kind === 'local'}
        offline={chat.selectedEngine.kind === 'local' && localOffline(chat.selectedEngine.runnerId, chat.selectedEngine.online, choice)}
        onChange={onChangeEngine}
      />
    ) : null
  ) : (
    <EnginePicker
      value={choice.engine}
      onChange={choice.choose}
      active={open}
      registerDismiss={registerPopoverDismiss}
      openRequested={pickerOpenRequested}
      onOpenHandled={onPickerOpenHandled}
      computers={{
        availability,
        options: choice.options,
        loaded: choice.computers.loaded,
        onOpen: () => { if (availability.localEngines) void choice.computers.reload() },
        onOpenMyComputer,
      }}
    />
  )

  return (
    <div className="sq-asst-thread-pane">
      <div ref={scrollRef} className="sq-asst-thread-scroll">
        {chat.loadingThread ? (
          <div className="flex items-center justify-center py-8"><Spin /></div>
        ) : null}
        {empty && !chat.loadingThread && noEngine ? (
          <NoEngineThread state={{ loading: !choice.computers.loaded && availability.localEngines, hasComputers: choice.options.length > 0, onOpenMyComputer }} />
        ) : null}
        {empty && !chat.loadingThread && !noEngine ? (
          <EmptyThread context={pageContext} disabled={composerDisabled} onPick={sendChip} />
        ) : null}
        <ThreadView
          entries={chat.thread}
          working={chat.running && !chat.awaitingApproval}
          runStartedAt={chat.runStartedAt}
          // While the connection is lost nothing can arrive, so it is the connection and not the model that is quiet.
          lastActivityAt={chat.streamLost ? null : chat.lastActivityAt}
          modelRetry={chat.modelRetry}
          spaceId={space.id}
          endNote={shownEndNote}
          approvalActions={approvalActions}
          suggestions={empty ? [] : followUps}
          onSelectSuggestion={sendChip}
          onRetry={onRetry}
          scrollRef={scrollRef}
          waitingForComputer={chat.waitingForComputer}
          onOpenMyComputer={availability.supportsLocal ? onOpenMyComputer : undefined}
          onContinueWithBuiltin={continueWithBuiltin}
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

      <div className="sq-asst-composer-dock">
        <Notice chat={chat} />
        <EngineNotice chat={chat} choice={choice} availability={availability} onOpenMyComputer={onOpenMyComputer} />
        <Composer
          disabled={composerDisabled}
          running={chat.running}
          awaiting={chat.awaitingApproval}
          stopping={chat.stopping}
          sending={chat.sending}
          loading={chat.loadingThread}
          active={open}
          focusSeq={focusComposerSeq}
          pageContext={pageContext}
          contextAttached={contextAttached}
          onToggleContext={(attached) => setDismissedContextKey(attached ? null : pageContext.key)}
          engine={choice.engine ?? DEFAULT_ASSISTANT_ENGINE}
          onEngineChange={choice.choose}
          engineSlot={engineSlot}
          draft={draft}
          unavailableText={noEngine ? 'Connect your computer to start' : waitingForChoice ? 'Looking for your computers…' : undefined}
          registerPopoverDismiss={registerPopoverDismiss}
          onSend={sendWithContext}
          onStop={chat.stop}
        />
      </div>
    </div>
  )
}

interface ChatTabProps {
  chat: AssistantChat
  open?: boolean
  drawerWidth?: number
  externalApprovals?: PlanApproval[]
  approvalsError?: string | null
  registerPopoverDismiss?: (dismiss: (() => boolean) | null) => void
  registerOverlayDismiss?: (dismiss: (() => boolean) | null) => void
  onApprovalsChanged?: () => void
  onApprovalDecided?: (planId: string, action: 'approve' | 'reject') => void
  /** What can answer on this server. Left out, only the built-in assistant, as on a server from before computers could be paired. */
  availability?: AssistantAvailability
  /** Opens the person's own computers page. */
  onOpenMyComputer?: () => void
}

export default function ChatTab({
  chat,
  open = true,
  drawerWidth = 480,
  externalApprovals = [],
  approvalsError = null,
  registerPopoverDismiss,
  registerOverlayDismiss,
  onApprovalsChanged = () => {},
  onApprovalDecided,
  availability = BUILTIN_ONLY,
  onOpenMyComputer = () => {},
}: ChatTabProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [focusComposerSeq, setFocusComposerSeq] = useState(0)
  const choice = useEngineChoice(availability, open)
  const [draft, setDraft] = useState<{ seq: number; text: string } | null>(null)
  const [pickerOpenRequested, setPickerOpenRequested] = useState(false)
  const sidebarMode: 'split' | 'overlay' = drawerWidth >= SIDEBAR_SPLIT_MIN_WIDTH ? 'split' : 'overlay'
  const prevSidebarMode = useRef(sidebarMode)
  const toggleBtnRef = useRef<HTMLButtonElement>(null)
  const sidebarStateRef = useRef({ open: sidebarOpen, mode: sidebarMode })
  sidebarStateRef.current = { open: sidebarOpen, mode: sidebarMode }

  const closeOverlayReturningFocus = useCallback(() => {
    setSidebarOpen(false)
    toggleBtnRef.current?.focus()
  }, [])

  // Register overlay sidebar dismissal for layered Escape handling (inner popover -> overlay sidebar -> drawer).
  useEffect(() => {
    if (!registerOverlayDismiss) return
    registerOverlayDismiss(() => {
      if (!sidebarStateRef.current.open || sidebarStateRef.current.mode !== 'overlay') return false
      closeOverlayReturningFocus()
      return true
    })

    return () => registerOverlayDismiss(null)
  }, [closeOverlayReturningFocus, registerOverlayDismiss])

  // If the user narrows a wide split drawer below the threshold, collapse the sidebar rather than covering the thread.
  useEffect(() => {
    if (prevSidebarMode.current === 'split' && sidebarMode === 'overlay') {
      setSidebarOpen(false)
    }
    prevSidebarMode.current = sidebarMode
  }, [sidebarMode])

  // Close overlay sidebar if drawer itself closes so reopening doesn't surprise the user with a stale overlay.
  useEffect(() => {
    if (!open && sidebarMode === 'overlay') {
      setSidebarOpen(false)
    }
  }, [open, sidebarMode])

  const toggleSidebar = () => {
    const next = !sidebarOpen
    if (next) chat.refreshConversationStatuses()
    setSidebarOpen(next)
  }

  const selectConversation = (id: string) => {
    choice.forgetOnce()
    chat.select(id)
    if (sidebarMode === 'overlay') setSidebarOpen(false)
    setFocusComposerSeq((seq) => seq + 1)
  }

  // The server removes the approvals a conversation's runs left, so what the panel shows of them is read again.
  const deleteConversation = async (id: string) => {
    const outcome = await chat.deleteConversation(id)

    if (outcome.ok) onApprovalsChanged()
    if (outcome.ok && id === chat.selectedId && sidebarMode === 'overlay') {
      setSidebarOpen(false)
      setFocusComposerSeq((seq) => seq + 1)
    }

    return outcome
  }

  const startNewConversation = () => {
    choice.forgetOnce()
    chat.startNew()
    if (sidebarMode === 'overlay') setSidebarOpen(false)
    setFocusComposerSeq((seq) => seq + 1)
  }

  // An engine never changes after a conversation starts: another one is a new conversation, with the choice open.
  const changeEngine = () => {
    startNewConversation()
    setPickerOpenRequested(true)
  }

  // The same question, asked of the built-in assistant in a new conversation. It is put in the box, not sent.
  const continueWithBuiltin = (question: string) => {
    startNewConversation()
    choice.useOnce(DEFAULT_ASSISTANT_ENGINE)
    setDraft((current) => ({ seq: (current?.seq ?? 0) + 1, text: question }))
  }

  const otherAwaitingCount = Object.entries(chat.conversationStatuses)
    .filter(([id, status]) => id !== chat.selectedId && status === 'AwaitingApproval')
    .length
  const attentionCount = otherAwaitingCount + externalApprovals.length
  const totalCount = chat.totalConversations

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="sq-asst-toolbar">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            ref={toggleBtnRef}
            type="button"
            className="sq-asst-sidebar-toggle"
            aria-label="Conversations"
            aria-expanded={sidebarOpen}
            aria-pressed={sidebarOpen}
            onClick={toggleSidebar}
          >
            {sidebarOpen ? (
              <MenuFoldOutlined className="text-[13px]" aria-hidden />
            ) : (
              <MenuUnfoldOutlined className="text-[13px]" aria-hidden />
            )}
            <span className="sq-asst-count-pill" data-testid="conversations-count">{totalCount}</span>
            {attentionCount > 0 ? (
              <span className="sq-asst-attention-dot" data-testid="sidebar-attention-dot" aria-hidden />
            ) : null}
          </button>
          <span className="sq-asst-title">{displayTitle(chat.selectedTitle) || 'New conversation'}</span>
        </div>

        <button
          type="button"
          className="sq-asst-toolbar-new"
          aria-label="New conversation"
          onClick={startNewConversation}
        >
          <PlusOutlined className="text-[11px]" aria-hidden />
          <span>New</span>
        </button>
      </div>

      <div className="sq-asst-workspace" data-sidebar-mode={sidebarOpen ? sidebarMode : 'closed'}>
        {sidebarOpen && sidebarMode === 'overlay' ? (
          <div
            className="sq-asst-sidebar-scrim"
            aria-hidden
            onClick={closeOverlayReturningFocus}
          />
        ) : null}

        {sidebarOpen ? (
          <ConversationSidebar
            mode={sidebarMode}
            conversations={chat.conversations}
            totalCount={totalCount}
            selectedId={chat.selectedId}
            statuses={chat.conversationStatuses}
            loading={chat.loadingList}
            error={chat.listError}
            hasMore={chat.hasMoreConversations}
            externalApprovals={externalApprovals}
            approvalsError={approvalsError}
            onSelect={selectConversation}
            onStartNew={startNewConversation}
            onLoadMore={chat.loadMoreConversations}
            onApprovalsChanged={onApprovalsChanged}
            onApprovalDecided={onApprovalDecided}
            onClose={closeOverlayReturningFocus}
            onDelete={deleteConversation}
          />
        ) : null}

        <Thread
          chat={chat}
          open={open}
          availability={availability}
          choice={choice}
          focusComposerSeq={focusComposerSeq}
          draft={draft}
          pickerOpenRequested={pickerOpenRequested}
          onPickerOpenHandled={() => setPickerOpenRequested(false)}
          onChangeEngine={changeEngine}
          onContinueWithBuiltin={continueWithBuiltin}
          onOpenMyComputer={onOpenMyComputer}
          registerPopoverDismiss={registerPopoverDismiss}
          onApprovalsChanged={onApprovalsChanged}
        />
      </div>
    </div>
  )
}
