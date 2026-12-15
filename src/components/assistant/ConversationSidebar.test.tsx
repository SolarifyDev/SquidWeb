import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AssistantConversation } from 'pages/apis/assistantConversation'
import type { PlanApproval } from 'pages/apis/planApproval'
import ConversationSidebar from './ConversationSidebar'

vi.mock('pages/apis/planApproval', () => ({ approvePlan: vi.fn(), rejectPlan: vi.fn() }))

function makeConv(id: string, title: string, daysAgo: number): AssistantConversation {
  const date = new Date(Date.now() - daysAgo * 24 * 3600 * 1000).toISOString()
  return { id, spaceId: 1, title, createdDate: date, updatedDate: date }
}

describe('ConversationSidebar', () => {
  afterEach(() => {
    vi.resetAllMocks()
    document.body.innerHTML = ''
  })

  it('showsTotalCountDateGroupsStatusMarkersAndNewConversationAtTop', () => {
    const items = [
      makeConv('c1', 'Deploy Web Shop', 0),
      makeConv('c2', 'Inspect Staging targets', 1),
      makeConv('c3', 'Audit old release', 12),
    ]

    render(
      <ConversationSidebar
        mode="split"
        conversations={items}
        totalCount={14}
        selectedId="c1"
        statuses={{ c1: 'Running', c2: 'AwaitingApproval' }}
        loading={false}
        error={null}
        hasMore
        externalApprovals={[]}
        approvalsError={null}
        onSelect={vi.fn()}
        onStartNew={vi.fn()}
        onLoadMore={vi.fn()}
        onApprovalsChanged={vi.fn()}
        onClose={vi.fn()}
      />,
    )

    expect(screen.getByTestId('sidebar-total-count')).toHaveTextContent('14')
    expect(screen.getByRole('button', { name: /New conversation/ })).toBeInTheDocument()
    expect(screen.getByText('Today')).toBeInTheDocument()
    expect(screen.getByText('Yesterday')).toBeInTheDocument()
    expect(screen.getByText('Older')).toBeInTheDocument()
    expect(screen.getByTestId('conv-status-running')).toBeInTheDocument()
    expect(screen.getByTestId('conv-status-awaiting')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Deploy Web Shop/ })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('button', { name: 'Load more' })).toBeInTheDocument()
  })

  it('showsSearchBoxOnlyWhenMoreThan8ConversationsExistAndFiltersRows', () => {
    const many = Array.from({ length: 10 }, (_, idx) => makeConv(`c${idx}`, `Project chat ${idx}`, 0))
    const { rerender } = render(
      <ConversationSidebar
        mode="overlay"
        conversations={many.slice(0, 3)}
        totalCount={3}
        selectedId={null}
        statuses={{}}
        loading={false}
        error={null}
        hasMore={false}
        externalApprovals={[]}
        approvalsError={null}
        onSelect={vi.fn()}
        onStartNew={vi.fn()}
        onLoadMore={vi.fn()}
        onApprovalsChanged={vi.fn()}
        onClose={vi.fn()}
      />,
    )

    expect(screen.queryByPlaceholderText(/Search conversations/i)).toBeNull()

    rerender(
      <ConversationSidebar
        mode="overlay"
        conversations={many}
        totalCount={10}
        selectedId={null}
        statuses={{}}
        loading={false}
        error={null}
        hasMore={false}
        externalApprovals={[]}
        approvalsError={null}
        onSelect={vi.fn()}
        onStartNew={vi.fn()}
        onLoadMore={vi.fn()}
        onApprovalsChanged={vi.fn()}
        onClose={vi.fn()}
      />,
    )

    const search = screen.getByPlaceholderText(/Search conversations/i)
    fireEvent.change(search, { target: { value: 'chat 7' } })

    expect(screen.getByText('Project chat 7')).toBeInTheDocument()
    expect(screen.queryByText('Project chat 1')).toBeNull()
  })

  it('showsExternalApprovalsSectionAboveConversations', () => {
    const extApproval: PlanApproval = {
      planId: 'p-mcp',
      spaceId: 1,
      status: 1,
      expiresAt: new Date(Date.now() + 300000).toISOString(),
      createdDate: new Date().toISOString(),
      requester: { origin: 1, label: 'claude-code-mcp' },
      confirmation: {
        planId: 'p-mcp',
        risk: 2,
        expiresAt: new Date(Date.now() + 300000).toISOString(),
        operations: [{ ref: 'op', operationId: 'Deployment_CreateDeployment', summary: 'Deploy Web Shop 1.2 to Staging' }],
      },
    }

    render(
      <ConversationSidebar
        mode="split"
        conversations={[makeConv('c1', 'Deploy Web Shop', 0)]}
        totalCount={1}
        selectedId="c1"
        statuses={{}}
        loading={false}
        error={null}
        hasMore={false}
        externalApprovals={[extApproval]}
        approvalsError={null}
        onSelect={vi.fn()}
        onStartNew={vi.fn()}
        onLoadMore={vi.fn()}
        onApprovalsChanged={vi.fn()}
        onClose={vi.fn()}
      />,
    )

    expect(screen.getByText('Waiting for you (1)')).toBeInTheDocument()
    expect(screen.getByText(/claude-code-mcp/)).toBeInTheDocument()
  })

  it('explainsWhenSearchCoversOnlyLoadedConversations', () => {
    const loaded = Array.from({ length: 9 }, (_, idx) => makeConv(`c${idx}`, `Project chat ${idx}`, 0))

    render(
      <ConversationSidebar
        mode="split"
        conversations={loaded}
        totalCount={25}
        selectedId={null}
        statuses={{}}
        loading={false}
        error={null}
        hasMore
        externalApprovals={[]}
        approvalsError={null}
        onSelect={vi.fn()}
        onStartNew={vi.fn()}
        onLoadMore={vi.fn()}
        onApprovalsChanged={vi.fn()}
        onClose={vi.fn()}
      />,
    )

    fireEvent.change(screen.getByPlaceholderText(/Search conversations/i), { target: { value: 'chat' } })

    expect(screen.getByText(/Searching the 9 loaded of 25 conversations/i)).toBeInTheDocument()
    expect(screen.getByText(/load more to search older ones/i)).toBeInTheDocument()
  })

  it('movesFocusIntoOverlaySidebarAndTrapsTabNavigation', () => {
    render(
      <ConversationSidebar
        mode="overlay"
        conversations={[makeConv('c1', 'Deploy Web Shop', 0)]}
        totalCount={1}
        selectedId="c1"
        statuses={{}}
        loading={false}
        error={null}
        hasMore={false}
        externalApprovals={[]}
        approvalsError={null}
        onSelect={vi.fn()}
        onStartNew={vi.fn()}
        onLoadMore={vi.fn()}
        onApprovalsChanged={vi.fn()}
        onClose={vi.fn()}
      />,
    )

    const sidebar = screen.getByTestId('conversation-sidebar')
    expect(sidebar.contains(document.activeElement)).toBe(true)

    const focusables = [...sidebar.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled])')]
    const first = focusables[0]
    const last = focusables[focusables.length - 1]

    last.focus()
    fireEvent.keyDown(sidebar, { key: 'Tab' })
    expect(document.activeElement).toBe(first)

    first.focus()
    fireEvent.keyDown(sidebar, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
  })
})
