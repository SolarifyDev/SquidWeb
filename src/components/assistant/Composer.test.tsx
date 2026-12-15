import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_ASSISTANT_ENGINE } from './assistantEngine'
import Composer from './Composer'
import { parsePageContext } from './pageContext'

vi.mock('contexts/PermissionContext', () => ({ usePermissions: () => ({ hasPermission: () => false }) }))

const SPACE = { id: 1, slug: 'Spaces-1', name: 'Default' }
const PROJECT_CTX = parsePageContext('/Spaces-1/projects/web-shop/deployments', '', SPACE)

describe('Composer', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.resetAllMocks()
    document.body.innerHTML = ''
  })

  it('rendersOneRoundedContainerWithToolbarContextEnginePickerAndRoundSendButton', async () => {
    const onSend = vi.fn().mockResolvedValue(true)

    render(
      <Composer
        disabled={false}
        running={false}
        stopping={false}
        pageContext={PROJECT_CTX}
        contextAttached
        onToggleContext={vi.fn()}
        engine={DEFAULT_ASSISTANT_ENGINE}
        onEngineChange={vi.fn()}
        onSend={onSend}
        onStop={vi.fn()}
      />,
    )

    const shell = screen.getByTestId('composer-shell')
    expect(shell).toHaveAttribute('data-state', 'idle')
    const chip = screen.getByTestId('context-chip')
    expect(chip).toHaveTextContent('Web Shop')
    expect(chip.querySelector('.truncate')).toBeNull()
    expect(chip.querySelector('.sq-asst-context-label')).toHaveTextContent('Web Shop')
    expect(screen.getByRole('button', { name: /Engine: Built-in/i })).toBeInTheDocument()

    const sendBtn = screen.getByRole('button', { name: 'Send' })
    expect(sendBtn).toBeDisabled()
    expect(sendBtn).toHaveAttribute('data-action', 'send')

    const textarea = screen.getByLabelText('Message to the assistant')
    fireEvent.change(textarea, { target: { value: 'Deploy status?' } })
    expect(sendBtn).not.toBeDisabled()

    fireEvent.click(sendBtn)
    await waitFor(() => expect(onSend).toHaveBeenCalledWith('Deploy status?'))
  })

  it('switchesToRunningAndAwaitingStatesWithRoundStopButton', () => {
    const onStop = vi.fn()
    const { rerender } = render(
      <Composer
        disabled
        running
        stopping={false}
        awaiting={false}
        engine={DEFAULT_ASSISTANT_ENGINE}
        onEngineChange={vi.fn()}
        onSend={vi.fn().mockResolvedValue(false)}
        onStop={onStop}
      />,
    )

    expect(screen.getByTestId('composer-shell')).toHaveAttribute('data-state', 'running')
    const stopBtn = screen.getByRole('button', { name: 'Stop' })
    expect(stopBtn).toHaveAttribute('data-action', 'stop')
    fireEvent.click(stopBtn)
    expect(onStop).toHaveBeenCalledTimes(1)

    rerender(
      <Composer
        disabled
        running
        stopping={false}
        awaiting
        engine={DEFAULT_ASSISTANT_ENGINE}
        onEngineChange={vi.fn()}
        onSend={vi.fn().mockResolvedValue(false)}
        onStop={onStop}
      />,
    )

    expect(screen.getByTestId('composer-shell')).toHaveAttribute('data-state', 'awaiting')
    expect(screen.getByLabelText('Message to the assistant')).toHaveAttribute('placeholder', 'Waiting for your approval')
  })

  it('rendersNoHoverTooltipsOrNativeTitleAttributesInOrAroundComposer', async () => {
    vi.useFakeTimers()
    const baseProps = {
      stopping: false,
      pageContext: PROJECT_CTX,
      contextAttached: true,
      onToggleContext: vi.fn(),
      engine: DEFAULT_ASSISTANT_ENGINE,
      onEngineChange: vi.fn(),
      onSend: vi.fn().mockResolvedValue(false),
      onStop: vi.fn(),
    }

    const { container, rerender } = render(
      <Composer {...baseProps} disabled={false} running={false} loading={false} />,
    )

    expect(container.querySelectorAll('[title]')).toHaveLength(0)

    const idleTargets = [
      screen.getByRole('button', { name: 'Send' }),
      screen.getByTestId('context-chip'),
      screen.getByRole('button', { name: 'Remove page context' }),
      screen.getByRole('button', { name: /Engine: Built-in/i }),
      screen.getByLabelText('Message to the assistant'),
      screen.getByText(/Enter to send/),
    ]
    for (const el of idleTargets) {
      fireEvent.mouseEnter(el)
      fireEvent.mouseOver(el)
    }
    await act(async () => { await vi.advanceTimersByTimeAsync(500) })

    expect(document.querySelector('.ant-tooltip')).toBeNull()
    expect(document.querySelector('[role="tooltip"]')).toBeNull()

    // Restore-context pill also has no tooltip or native title.
    rerender(<Composer {...baseProps} contextAttached={false} disabled={false} running={false} loading={false} />)
    expect(container.querySelectorAll('[title]')).toHaveLength(0)
    const restoreBtn = screen.getByTestId('restore-context')
    fireEvent.mouseEnter(restoreBtn)
    fireEvent.mouseOver(restoreBtn)
    await act(async () => { await vi.advanceTimersByTimeAsync(500) })
    expect(document.querySelector('.ant-tooltip')).toBeNull()
    expect(document.querySelector('[role="tooltip"]')).toBeNull()

    // Loading state communicates via placeholder with no tooltip or title.
    rerender(<Composer {...baseProps} disabled running={false} loading />)
    expect(screen.getByLabelText('Message to the assistant')).toHaveAttribute('placeholder', 'Loading conversation…')
    expect(container.querySelectorAll('[title]')).toHaveLength(0)

    const disabledSend = screen.getByRole('button', { name: 'Send' })
    fireEvent.mouseEnter(disabledSend)
    fireEvent.mouseOver(disabledSend)
    await act(async () => { await vi.advanceTimersByTimeAsync(500) })
    expect(document.querySelector('.ant-tooltip')).toBeNull()

    // Running state (Stop button) also renders no tooltip or title.
    rerender(<Composer {...baseProps} disabled running loading={false} />)
    expect(container.querySelectorAll('[title]')).toHaveLength(0)

    const stopBtn = screen.getByRole('button', { name: 'Stop' })
    fireEvent.mouseEnter(stopBtn)
    fireEvent.mouseOver(stopBtn)
    await act(async () => { await vi.advanceTimersByTimeAsync(500) })
    expect(document.querySelector('.ant-tooltip')).toBeNull()
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
  })

  it('announcesComposerStatusViaVisuallyHiddenPoliteLiveRegion', () => {
    const baseProps = {
      stopping: false,
      engine: DEFAULT_ASSISTANT_ENGINE,
      onEngineChange: vi.fn(),
      onSend: vi.fn().mockResolvedValue(false),
      onStop: vi.fn(),
    }

    const { rerender } = render(<Composer {...baseProps} disabled={false} running={false} />)
    const status = screen.getByTestId('composer-status')
    expect(status).toHaveAttribute('role', 'status')
    expect(status).toHaveAttribute('aria-live', 'polite')
    expect(status).toHaveClass('sr-only')
    expect(status).toHaveTextContent('')

    rerender(<Composer {...baseProps} disabled running={false} loading />)
    expect(status).toHaveTextContent('Loading conversation…')

    rerender(<Composer {...baseProps} disabled running={false} sending />)
    expect(status).toHaveTextContent('Sending…')

    rerender(<Composer {...baseProps} disabled running awaiting />)
    expect(status).toHaveTextContent('Waiting for your approval')
  })

  it('focusesAfterSlowLoadingButNeverStealsFocusAfterRunningOutsideFocusOrTimeout', () => {
    vi.useFakeTimers()

    const baseProps = {
      stopping: false,
      engine: DEFAULT_ASSISTANT_ENGINE,
      onEngineChange: vi.fn(),
      onSend: vi.fn().mockResolvedValue(false),
      onStop: vi.fn(),
    }

    // 1. Selecting a running conversation: user works on a page input while run finishes later -> no focus jump.
    const { rerender } = render(
      <div>
        <div data-testid="page-bg">Page background</div>
        <input aria-label="External page input" />
        <div className="sq-asst-drawer">
          <div data-testid="drawer-header">Drawer header</div>
          <Composer {...baseProps} disabled running focusSeq={1} />
        </div>
      </div>,
    )

    const pageInput = screen.getByLabelText('External page input')
    const pageBg = screen.getByTestId('page-bg')
    const drawerHeader = screen.getByTestId('drawer-header')
    const textarea = screen.getByLabelText('Message to the assistant')

    pageInput.focus()
    expect(document.activeElement).toBe(pageInput)

    rerender(
      <div>
        <div data-testid="page-bg">Page background</div>
        <input aria-label="External page input" />
        <div className="sq-asst-drawer">
          <div data-testid="drawer-header">Drawer header</div>
          <Composer {...baseProps} disabled={false} running={false} focusSeq={1} />
        </div>
      </div>,
    )
    expect(document.activeElement).toBe(pageInput)

    // 2. Focus a page input, then blur to body while loading -> pending focus MUST already have been dropped.
    rerender(
      <div>
        <div data-testid="page-bg">Page background</div>
        <input aria-label="External page input" />
        <div className="sq-asst-drawer">
          <div data-testid="drawer-header">Drawer header</div>
          <Composer {...baseProps} disabled running={false} loading focusSeq={2} />
        </div>
      </div>,
    )

    pageInput.blur()
    pageInput.focus()
    pageInput.blur()
    expect(document.activeElement).toBe(document.body)

    act(() => { vi.advanceTimersByTime(150) })

    rerender(
      <div>
        <div data-testid="page-bg">Page background</div>
        <input aria-label="External page input" />
        <div className="sq-asst-drawer">
          <div data-testid="drawer-header">Drawer header</div>
          <Composer {...baseProps} disabled={false} running={false} loading={false} focusSeq={2} />
        </div>
      </div>,
    )
    expect(document.activeElement).toBe(document.body)

    // 3. Loading a conversation for ~150ms while user stays inside drawer (even clicking drawer header) -> composer gets focus.
    rerender(
      <div>
        <div data-testid="page-bg">Page background</div>
        <input aria-label="External page input" />
        <div className="sq-asst-drawer">
          <div data-testid="drawer-header">Drawer header</div>
          <Composer {...baseProps} disabled running={false} loading focusSeq={3} />
        </div>
      </div>,
    )

    fireEvent.pointerDown(drawerHeader)
    act(() => { vi.advanceTimersByTime(150) })

    rerender(
      <div>
        <div data-testid="page-bg">Page background</div>
        <input aria-label="External page input" />
        <div className="sq-asst-drawer">
          <div data-testid="drawer-header">Drawer header</div>
          <Composer {...baseProps} disabled={false} running={false} loading={false} focusSeq={3} />
        </div>
      </div>,
    )
    expect(document.activeElement).toBe(textarea)

    // 4. Pointerdown outside the drawer (e.g. clicking empty page space or starting text selection) drops pending focus.
    textarea.blur()
    rerender(
      <div>
        <div data-testid="page-bg">Page background</div>
        <input aria-label="External page input" />
        <div className="sq-asst-drawer">
          <div data-testid="drawer-header">Drawer header</div>
          <Composer {...baseProps} disabled running={false} loading focusSeq={4} />
        </div>
      </div>,
    )

    fireEvent.pointerDown(pageBg)
    act(() => { vi.advanceTimersByTime(150) })

    rerender(
      <div>
        <div data-testid="page-bg">Page background</div>
        <input aria-label="External page input" />
        <div className="sq-asst-drawer">
          <div data-testid="drawer-header">Drawer header</div>
          <Composer {...baseProps} disabled={false} running={false} loading={false} focusSeq={4} />
        </div>
      </div>,
    )
    expect(document.activeElement).not.toBe(textarea)

    // 5. 5s focus cap: a load that finishes after 5s must not take focus.
    rerender(
      <div>
        <div data-testid="page-bg">Page background</div>
        <input aria-label="External page input" />
        <div className="sq-asst-drawer">
          <div data-testid="drawer-header">Drawer header</div>
          <Composer {...baseProps} disabled running={false} loading focusSeq={5} />
        </div>
      </div>,
    )

    act(() => { vi.advanceTimersByTime(5100) })

    rerender(
      <div>
        <div data-testid="page-bg">Page background</div>
        <input aria-label="External page input" />
        <div className="sq-asst-drawer">
          <div data-testid="drawer-header">Drawer header</div>
          <Composer {...baseProps} disabled={false} running={false} loading={false} focusSeq={5} />
        </div>
      </div>,
    )
    expect(document.activeElement).not.toBe(textarea)

    // 6. Loading ended while composer remained disabled -> pending focus is dropped and does not fire when later enabled.
    rerender(
      <div>
        <div data-testid="page-bg">Page background</div>
        <input aria-label="External page input" />
        <div className="sq-asst-drawer">
          <div data-testid="drawer-header">Drawer header</div>
          <Composer {...baseProps} disabled running={false} loading focusSeq={6} />
        </div>
      </div>,
    )

    rerender(
      <div>
        <div data-testid="page-bg">Page background</div>
        <input aria-label="External page input" />
        <div className="sq-asst-drawer">
          <div data-testid="drawer-header">Drawer header</div>
          <Composer {...baseProps} disabled running={false} loading={false} focusSeq={6} />
        </div>
      </div>,
    )

    rerender(
      <div>
        <div data-testid="page-bg">Page background</div>
        <input aria-label="External page input" />
        <div className="sq-asst-drawer">
          <div data-testid="drawer-header">Drawer header</div>
          <Composer {...baseProps} disabled={false} running={false} loading={false} focusSeq={6} />
        </div>
      </div>,
    )
    expect(document.activeElement).not.toBe(textarea)
  })
})
