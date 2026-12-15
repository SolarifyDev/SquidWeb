import { useState } from 'react'
import { Badge, Drawer, Tabs } from 'antd'
import { useSpace } from 'contexts/SpaceContext'
import ApprovalsTab from './ApprovalsTab'
import ChatTab from './ChatTab'
import { useAssistantChat } from './useAssistantChat'
import { usePendingApprovals } from './usePendingApprovals'

export default function AssistantDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { space } = useSpace()
  const chat = useAssistantChat(space.id)
  const approvals = usePendingApprovals(space.id, open)
  const [tab, setTab] = useState('chat')

  const openConversation = (id: string) => {
    chat.select(id)
    setTab('chat')
  }

  return (
    <Drawer title="Assistant" placement="right" width={440} open={open} onClose={onClose} mask={false} styles={{ body: { padding: 12, display: 'flex', flexDirection: 'column' } }}>
      <Tabs
        activeKey={tab}
        onChange={setTab}
        className="flex min-h-0 flex-1 flex-col [&_.ant-tabs-content-holder]:min-h-0 [&_.ant-tabs-content-holder]:flex-1 [&_.ant-tabs-content]:h-full [&_.ant-tabs-tabpane]:h-full"
        items={[
          { key: 'chat', label: 'Chat', children: <ChatTab chat={chat} onApprovalsChanged={() => void approvals.reload()} /> },
          { key: 'approvals', label: <span>Approvals <Badge count={approvals.items.length} size="small" showZero={false} /></span>, children: <ApprovalsTab items={approvals.items} error={approvals.error} onChanged={() => void approvals.reload()} onDecided={(planId, action) => chat.markDecided(planId, action === 'approve' ? 'approved' : 'rejected')} onOpenConversation={openConversation} conversationOfRun={chat.conversationOfRun} /> },
        ]}
      />
    </Drawer>
  )
}
