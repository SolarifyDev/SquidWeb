import { readFileSync } from 'node:fs'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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

  describe('deleting a conversation', () => {
    const items = [makeConv('c1', 'Deploy Web Shop', 0), makeConv('c2', 'Inspect Staging targets', 1)]

    function renderSidebar(onDelete: (id: string) => Promise<{ ok: true } | { ok: false; text: string }>, mode: 'split' | 'overlay' = 'split') {
      render(
        <ConversationSidebar
          mode={mode}
          conversations={items}
          totalCount={2}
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
          onDelete={onDelete}
        />,
      )
    }

    const deleteButton = (title: string) => screen.getByRole('button', { name: `Delete conversation ${title}` })
    // A closed confirmation can linger while it animates out, so the newest one is the one that is asked.
    const confirmDialog = async () => (await screen.findAllByRole('dialog', { name: /Delete this conversation/ })).slice(-1)[0]

    it('givesEveryRowItsOwnRealButton_ReachableByKeyboardAndNotInsideTheRowButton', () => {
      renderSidebar(vi.fn())

      const row = screen.getByRole('button', { name: /^Deploy Web Shop/ })
      const remove = deleteButton('Deploy Web Shop')

      expect(row.contains(remove)).toBe(false)
      expect(remove.tagName).toBe('BUTTON')
      expect(remove).not.toHaveAttribute('tabindex', '-1')
      expect(deleteButton('Inspect Staging targets')).toBeInTheDocument()
    })

    it('hasNoHoverTooltip', () => {
      renderSidebar(vi.fn())

      expect(deleteButton('Deploy Web Shop')).not.toHaveAttribute('title')
    })

    it('showsNoDeleteButtonsWhenTheHostDoesNotSupportDeleting', () => {
      render(<ConversationSidebar mode="split" conversations={items} totalCount={2} selectedId={null} statuses={{}} loading={false} error={null} hasMore={false} externalApprovals={[]} approvalsError={null} onSelect={vi.fn()} onStartNew={vi.fn()} onLoadMore={vi.fn()} onApprovalsChanged={vi.fn()} onClose={vi.fn()} />)

      expect(screen.queryByRole('button', { name: /Delete conversation/ })).toBeNull()
    })

    it('asksForConfirmationInAThemedModalNamingTheConversation_AndDeletesOnlyAfterTheyConfirm', async () => {
      const onDelete = vi.fn().mockResolvedValue({ ok: true })
      renderSidebar(onDelete)

      fireEvent.click(deleteButton('Deploy Web Shop'))
      const dialog = within(await confirmDialog())

      expect(dialog.getByText(/Deploy Web Shop/)).toBeInTheDocument()
      expect(dialog.getByText(/cannot be undone/)).toBeInTheDocument()
      expect(onDelete).not.toHaveBeenCalled()

      fireEvent.click(dialog.getByRole('button', { name: 'Delete' }))

      await waitFor(() => expect(onDelete).toHaveBeenCalledWith('c1'))
      expect(onDelete).toHaveBeenCalledTimes(1)
    })

    it('deletesNothingWhenTheyCancel', async () => {
      const onDelete = vi.fn().mockResolvedValue({ ok: true })
      renderSidebar(onDelete)

      fireEvent.click(deleteButton('Deploy Web Shop'))
      fireEvent.click(within(await confirmDialog()).getByRole('button', { name: 'Cancel' }))

      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(onDelete).not.toHaveBeenCalled()
    })

    it('doesNotSelectTheRowWhenItsDeleteButtonIsClicked', async () => {
      const onSelect = vi.fn()
      render(<ConversationSidebar mode="split" conversations={items} totalCount={2} selectedId={null} statuses={{}} loading={false} error={null} hasMore={false} externalApprovals={[]} approvalsError={null} onSelect={onSelect} onStartNew={vi.fn()} onLoadMore={vi.fn()} onApprovalsChanged={vi.fn()} onClose={vi.fn()} onDelete={vi.fn()} />)

      fireEvent.click(deleteButton('Deploy Web Shop'))
      await confirmDialog()

      expect(onSelect).not.toHaveBeenCalled()
    })

    it('showsWhyItFailedAndKeepsTheRow', async () => {
      const onDelete = vi.fn().mockResolvedValue({ ok: false, text: 'A run is still active in this conversation. Stop it first, then delete the conversation.' })
      renderSidebar(onDelete)

      fireEvent.click(deleteButton('Deploy Web Shop'))
      fireEvent.click(within(await confirmDialog()).getByRole('button', { name: 'Delete' }))

      expect(await screen.findByText(/Stop it first, then delete/)).toBeInTheDocument()
      expect(screen.getByRole('alert')).toHaveTextContent(/Stop it first/)
      expect(screen.getByRole('button', { name: /^Deploy Web Shop/ })).toBeInTheDocument()
    })

    it('clearsThePreviousFailureWhenTheyTryAgain', async () => {
      const onDelete = vi.fn().mockResolvedValueOnce({ ok: false, text: 'Network down' }).mockResolvedValueOnce({ ok: true })
      renderSidebar(onDelete)

      fireEvent.click(deleteButton('Deploy Web Shop'))
      fireEvent.click(within(await confirmDialog()).getByRole('button', { name: 'Delete' }))
      await screen.findByText('Network down')

      fireEvent.click(deleteButton('Deploy Web Shop'))
      fireEvent.click(within(await confirmDialog()).getByRole('button', { name: 'Delete' }))

      await waitFor(() => expect(screen.queryByText('Network down')).toBeNull())
    })

    it('letsTabMoveInsideTheConfirmationInsteadOfBeingTrappedBackInTheSidebar', async () => {
      renderSidebar(vi.fn(), 'overlay')
      fireEvent.click(deleteButton('Deploy Web Shop'))
      const dialog = await confirmDialog()
      const cancel = within(dialog).getByRole('button', { name: 'Cancel' })
      cancel.focus()

      const notPrevented = fireEvent.keyDown(cancel, { key: 'Tab' })

      expect(notPrevented).toBe(true)
      expect(document.activeElement).toBe(cancel)
    })

    it('showsTheDeleteButtonOnHoverAndOnKeyboardFocus_AndAlwaysOnTouch', () => {
      const css = readFileSync('src/components/assistant/assistant.css', 'utf8')

      expect(css).toMatch(/\.sq-asst-conv-row:hover \.sq-asst-conv-delete/)
      expect(css).toMatch(/\.sq-asst-conv-row:focus-within \.sq-asst-conv-delete/)
      expect(css).toMatch(/\.sq-asst-conv-delete:focus-visible/)
      expect(css).toMatch(/@media \(hover: none\)[^{]*\{[^}]*\.sq-asst-conv-delete[^}]*opacity: 1/)
    })
  })

  describe('titles that start with the page context', () => {
    const CONTEXT = '[Context: Project "Web Shop"] '
    const list = [makeConv('c1', `${CONTEXT}Deploy the latest release`, 0), makeConv('c2', '[Context: Environments]', 1)]

    function renderList(onDelete = vi.fn().mockResolvedValue({ ok: true })) {
      render(<ConversationSidebar mode="split" conversations={list} totalCount={2} selectedId={null} statuses={{}} loading={false} error={null} hasMore={false} externalApprovals={[]} approvalsError={null} onSelect={vi.fn()} onStartNew={vi.fn()} onLoadMore={vi.fn()} onApprovalsChanged={vi.fn()} onClose={vi.fn()} onDelete={onDelete} />)
    }

    it('showsTheTitleWithoutThePrefix_InTheRowAndTheDeleteButtonName', () => {
      renderList()

      expect(screen.getByRole('button', { name: /^Deploy the latest release/ })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Delete conversation Deploy the latest release' })).toBeInTheDocument()
      expect(screen.queryByText(/\[Context: Project/)).toBeNull()
    })

    it('showsTheOriginalWhenNothingIsLeftAfterStripping', () => {
      renderList()

      expect(screen.getByRole('button', { name: 'Delete conversation [Context: Environments]' })).toBeInTheDocument()
    })

    it('namesTheStrippedTitleInTheDeleteDialog', async () => {
      renderList()

      fireEvent.click(screen.getByRole('button', { name: 'Delete conversation Deploy the latest release' }))

      const dialogs = await screen.findAllByRole('dialog', { name: /Delete this conversation/ })
      expect(within(dialogs[dialogs.length - 1]).getByText(/“Deploy the latest release” and all/)).toBeInTheDocument()
    })

    it('stillSearchesTheWholeTitle', () => {
      const many = Array.from({ length: 9 }, (_, idx) => makeConv(`m${idx}`, idx === 3 ? `${CONTEXT}Roll back` : `Chat ${idx}`, 0))
      render(<ConversationSidebar mode="split" conversations={many} totalCount={9} selectedId={null} statuses={{}} loading={false} error={null} hasMore={false} externalApprovals={[]} approvalsError={null} onSelect={vi.fn()} onStartNew={vi.fn()} onLoadMore={vi.fn()} onApprovalsChanged={vi.fn()} onClose={vi.fn()} />)

      fireEvent.change(screen.getByPlaceholderText(/Search conversations/i), { target: { value: 'web shop' } })

      expect(screen.getByRole('button', { name: /^Roll back/ })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /^Chat 1/ })).toBeNull()
    })
  })

  describe('the message that a run is still active', () => {
    const items = [makeConv('c1', 'First', 0), makeConv('c2', 'Second', 1)]
    const ACTIVE = { ok: false as const, text: 'A run is still active in this conversation. Stop it first, then delete the conversation.' }

    function renderWith(props: { selectedId: string | null; statuses: Record<string, 'Running'>; onDelete: (id: string) => Promise<{ ok: true } | { ok: false; text: string }> }) {
      const element = (next: typeof props) => (
        <ConversationSidebar mode="split" conversations={items} totalCount={2} selectedId={next.selectedId} statuses={next.statuses} loading={false} error={null} hasMore={false} externalApprovals={[]} approvalsError={null} onSelect={vi.fn()} onStartNew={vi.fn()} onLoadMore={vi.fn()} onApprovalsChanged={vi.fn()} onClose={vi.fn()} onDelete={next.onDelete} />
      )
      const view = render(element(props))

      return (next: Partial<typeof props>) => view.rerender(element({ ...props, ...next }))
    }

    async function tryDelete(title: string) {
      fireEvent.click(screen.getByRole('button', { name: `Delete conversation ${title}` }))
      const dialogs = await screen.findAllByRole('dialog', { name: /Delete this conversation/ })
      fireEvent.click(within(dialogs[dialogs.length - 1]).getByRole('button', { name: 'Delete' }))
      await screen.findByText(/Stop it first/)
    }

    it('goesAwayWhenThatRunEnds', async () => {
      const rerender = renderWith({ selectedId: 'c1', statuses: { c1: 'Running' }, onDelete: vi.fn().mockResolvedValue(ACTIVE) })
      await tryDelete('First')

      rerender({ statuses: {} })

      await waitFor(() => expect(screen.queryByText(/Stop it first/)).toBeNull())
    })

    it('staysWhenADifferentConversationsRunEnds', async () => {
      const rerender = renderWith({ selectedId: 'c1', statuses: { c1: 'Running', c2: 'Running' }, onDelete: vi.fn().mockResolvedValue(ACTIVE) })
      await tryDelete('First')

      rerender({ statuses: { c1: 'Running' } })

      expect(screen.getByText(/Stop it first/)).toBeInTheDocument()
    })

    it('goesAwayWhenAnotherConversationIsSelected', async () => {
      const rerender = renderWith({ selectedId: 'c1', statuses: {}, onDelete: vi.fn().mockResolvedValue(ACTIVE) })
      await tryDelete('First')

      rerender({ selectedId: 'c2' })

      await waitFor(() => expect(screen.queryByText(/Stop it first/)).toBeNull())
    })

    it('goesAwayWhenDeletingIsTriedAgain', async () => {
      renderWith({ selectedId: null, statuses: {}, onDelete: vi.fn().mockResolvedValueOnce(ACTIVE).mockResolvedValueOnce({ ok: false, text: 'Network down' }) })
      await tryDelete('First')

      fireEvent.click(screen.getByRole('button', { name: 'Delete conversation First' }))
      const dialogs = await screen.findAllByRole('dialog', { name: /Delete this conversation/ })
      fireEvent.click(within(dialogs[dialogs.length - 1]).getByRole('button', { name: 'Delete' }))

      expect(await screen.findByText('Network down')).toBeInTheDocument()
      expect(screen.queryByText(/Stop it first/)).toBeNull()
    })
  })
})
