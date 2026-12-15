import { useState } from 'react'
import { Badge, Drawer, Tabs } from 'antd'
import { RobotOutlined } from '@ant-design/icons'
import { useSpace } from 'contexts/SpaceContext'
import ApprovalsTab from './ApprovalsTab'
import ChatTab from './ChatTab'
import { useAssistantChat } from './useAssistantChat'
import { usePendingApprovals } from './usePendingApprovals'
import './assistant.css'

export default function AssistantDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { space } = useSpace()
  const approvals = usePendingApprovals(space.id, open)
  const chat = useAssistantChat(space.id, {
    autoReopen: open,
    pendingApprovals: approvals.items,
    pendingApprovalsSpaceId: approvals.loadedSpaceId,
  })
  const [tab, setTab] = useState('chat')

  const openConversation = (id: string) => {
    chat.select(id)
    setTab('chat')
  }

  return (
    <Drawer
      rootClassName="sq-asst-drawer"
      title={
        <div className="flex items-center gap-2">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--sq-accent-soft)] text-[var(--sq-accent-text)]">
            <RobotOutlined className="text-xs" aria-hidden />
          </span>
          <span className="text-sm font-semibold text-[var(--sq-text-primary)]">Assistant</span>
          <span className="rounded-md border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-1.5 py-0.5 text-[11px] font-normal text-[var(--sq-text-tertiary)]">
            {space.name}
          </span>
        </div>
      }
      placement="right"
      width={460}
      open={open}
      onClose={onClose}
      mask={false}
      styles={{
        wrapper: { maxWidth: '100vw' },
        body: { padding: '8px 14px 12px', display: 'flex', flexDirection: 'column' },
      }}
    >
      <Tabs
        activeKey={tab}
        onChange={setTab}
        className="sq-asst-tabs flex min-h-0 flex-1 flex-col [&_.ant-tabs-content-holder]:min-h-0 [&_.ant-tabs-content-holder]:flex-1 [&_.ant-tabs-content]:h-full [&_.ant-tabs-tabpane]:h-full"
        items={[
          {
            key: 'chat',
            label: 'Chat',
            children: <ChatTab chat={chat} open={open} onApprovalsChanged={() => void approvals.reload()} />,
          },
          {
            key: 'approvals',
            label: (
              <span>
                Approvals <Badge count={approvals.items.length} size="small" showZero={false} />
              </span>
            ),
            children: (
              <ApprovalsTab
                items={approvals.items}
                error={approvals.error}
                onChanged={() => void approvals.reload()}
                onDecided={(planId, action) => chat.markDecided(planId, action === 'approve' ? 'approved' : 'rejected')}
                onOpenConversation={openConversation}
                conversationOfRun={chat.conversationOfRun}
              />
            ),
          },
        ]}
      />
    </Drawer>
  )
}
