import { useCallback, useEffect, useMemo, useRef } from 'react'
import { Drawer } from 'antd'
import { useNavigate } from 'react-router-dom'
import { useSpace } from 'contexts/SpaceContext'
import type { AssistantAvailability } from 'pages/apis/assistantConversation'
import AgentIcon from './AgentIcon'
import ChatTab from './ChatTab'
import { MY_COMPUTER_PATH } from './myComputer'
import { isExternalApproval } from './PendingApprovalsSection'
import { useAssistantChat } from './useAssistantChat'
import { useDrawerWidth } from './useDrawerWidth'
import { usePendingApprovals } from './usePendingApprovals'
import './assistant.css'

export interface AssistantActivity {
  awaitingCount: number
  running: boolean
}

interface AssistantDrawerProps {
  open: boolean
  onClose: () => void
  onActivityChange?: (activity: AssistantActivity) => void
  /** What can answer on this server; left out, only the built-in assistant, as on a server from before computers could be paired. */
  availability?: AssistantAvailability
}

function hasVisibleModal(): boolean {
  const wraps = document.querySelectorAll<HTMLElement>('.ant-modal-wrap')
  for (const wrap of wraps) {
    if (wrap.style.display !== 'none') return true
  }
  return false
}

export default function AssistantDrawer({ open, onClose, onActivityChange, availability }: AssistantDrawerProps) {
  const { space } = useSpace()
  const navigate = useNavigate()
  const drawerWidth = useDrawerWidth()
  const approvals = usePendingApprovals(space.id, open)
  const chat = useAssistantChat(space.id, {
    autoReopen: open,
    pendingApprovals: approvals.items,
    pendingApprovalsSpaceId: approvals.loadedSpaceId,
  })

  const dismissPopoverRef = useRef<(() => boolean) | null>(null)
  const dismissOverlayRef = useRef<(() => boolean) | null>(null)
  const lastFocusInDrawerRef = useRef(false)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  const registerPopoverDismiss = useCallback((fn: (() => boolean) | null) => {
    dismissPopoverRef.current = fn
  }, [])

  const registerOverlayDismiss = useCallback((fn: (() => boolean) | null) => {
    dismissOverlayRef.current = fn
  }, [])

  // Deterministic layered Escape handling scoped to the drawer:
  // confirm modal -> inner popover -> overlay sidebar -> drawer.
  // Tracks whether the last `focusin` was inside the drawer so Esc still works when focus falls to `<body>`
  // (e.g. after sending disables the textarea or a clicked chip unmounts), while ignoring page controls and IME.
  useEffect(() => {
    if (!open) return

    const getDrawerRoot = () =>
      document.querySelector('.sq-asst-drawer.ant-drawer-open') ?? document.querySelector('.sq-asst-drawer')

    const initialRoot = getDrawerRoot()
    lastFocusInDrawerRef.current = Boolean(
      initialRoot
      && document.activeElement instanceof Node
      && initialRoot.contains(document.activeElement),
    )

    const onFocusIn = (event: FocusEvent) => {
      const drawerRoot = getDrawerRoot()
      const target = event.target instanceof Node ? event.target : null
      lastFocusInDrawerRef.current = Boolean(drawerRoot && target && drawerRoot.contains(target))
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return
      // Let open AntD confirm modals handle Escape on their own.
      if (hasVisibleModal()) return

      const drawerRoot = getDrawerRoot()
      if (!drawerRoot) return

      const target = event.target instanceof Node ? event.target : null
      const targetInDrawer = target != null && drawerRoot.contains(target)
      const bodyAfterDrawerFocus =
        (target === document.body || target === document.documentElement)
        && lastFocusInDrawerRef.current

      if (!targetInDrawer && !bodyAfterDrawerFocus) return

      if (dismissPopoverRef.current?.()) {
        event.preventDefault()
        event.stopPropagation()
        return
      }

      if (dismissOverlayRef.current?.()) {
        event.preventDefault()
        event.stopPropagation()
        return
      }

      event.preventDefault()
      onCloseRef.current()
    }

    document.addEventListener('focusin', onFocusIn, true)
    window.addEventListener('keydown', onKeyDown, false)
    return () => {
      document.removeEventListener('focusin', onFocusIn, true)
      window.removeEventListener('keydown', onKeyDown, false)
    }
  }, [open])

  // The computers page is a page of its own: the panel gets out of its way.
  const openMyComputer = useCallback(() => {
    navigate(MY_COMPUTER_PATH)
    onCloseRef.current()
  }, [navigate])

  const externalApprovals = useMemo(
    () => approvals.items.filter((item) => isExternalApproval(item)),
    [approvals.items],
  )

  const awaitingCount = useMemo(() => {
    const waitingConversationCount = Object.values(chat.conversationStatuses).filter((s) => s === 'AwaitingApproval').length
    return Math.max(approvals.items.length, waitingConversationCount + externalApprovals.length)
  }, [approvals.items.length, chat.conversationStatuses, externalApprovals.length])

  const anyRunning = chat.running || Object.values(chat.conversationStatuses).some((s) => s === 'Running' || s === 'Queued' || s === 'Cancelling')

  useEffect(() => {
    onActivityChange?.({ awaitingCount, running: anyRunning })
  }, [anyRunning, awaitingCount, onActivityChange])

  return (
    <Drawer
      rootClassName={`sq-asst-drawer${drawerWidth.resizing ? ' sq-asst-drawer-resizing' : ''}`}
      title={
        <div className="flex min-w-0 items-center gap-2">
          <span className="sq-asst-drawer-logo" aria-hidden>
            <AgentIcon className="h-[14px] w-[14px]" />
          </span>
          <span className="truncate text-sm font-semibold text-[var(--sq-text-primary)]">Squid Agent</span>
          <span className="flex-shrink-0 rounded-md border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-1.5 py-0.5 text-[11px] font-normal text-[var(--sq-text-tertiary)]">
            {space.name}
          </span>
        </div>
      }
      placement="right"
      width={drawerWidth.isNarrowViewport ? '100%' : drawerWidth.width}
      open={open}
      onClose={onClose}
      keyboard={false}
      mask={false}
      styles={{
        wrapper: { maxWidth: '100vw' },
        body: { padding: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' },
      }}
    >
      {drawerWidth.resizable ? (
        <div
          role="separator"
          aria-label="Resize Squid Agent panel"
          aria-orientation="vertical"
          aria-valuemin={drawerWidth.minWidth}
          aria-valuemax={drawerWidth.maxWidth}
          aria-valuenow={drawerWidth.width}
          tabIndex={0}
          title="Drag to resize · Double-click to reset"
          className="sq-asst-resize-handle"
          data-resizing={drawerWidth.resizing ? 'true' : undefined}
          data-testid="drawer-resize-handle"
          onPointerDown={drawerWidth.handlePointerDown}
          onMouseDown={drawerWidth.handleMouseDown}
          onTouchStart={drawerWidth.handleTouchStart}
          onKeyDown={drawerWidth.handleKeyDown}
          onDoubleClick={drawerWidth.resetWidth}
        >
          <span className="sq-asst-resize-grip" aria-hidden />
        </div>
      ) : null}

      <ChatTab
        chat={chat}
        open={open}
        availability={availability}
        onOpenMyComputer={openMyComputer}
        drawerWidth={drawerWidth.width}
        externalApprovals={externalApprovals}
        approvalsError={approvals.error}
        registerPopoverDismiss={registerPopoverDismiss}
        registerOverlayDismiss={registerOverlayDismiss}
        onApprovalsChanged={() => void approvals.reload()}
        onApprovalDecided={(planId, action) => chat.markDecided(planId, action === 'approve' ? 'approved' : 'rejected')}
      />
    </Drawer>
  )
}
