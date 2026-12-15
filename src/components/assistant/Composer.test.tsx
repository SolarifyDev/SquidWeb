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
    expect(screen.getByTestId('context-chip')).toHaveTextContent('Web Shop')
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

  it('focusesAfterSlowLoadingButNeverStealsFocusAfterRunningOrOutsideFocus', () => {
    vi.useFakeTimers()
    const rafQueue: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb)
      return rafQueue.length
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})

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
        <input aria-label="External page input" />
        <div className="sq-asst-drawer">
          <Composer {...baseProps} disabled running focusSeq={1} />
        </div>
      </div>,
    )

    const pageInput = screen.getByLabelText('External page input')
    pageInput.focus()
    expect(document.activeElement).toBe(pageInput)

    rerender(
      <div>
        <input aria-label="External page input" />
        <div className="sq-asst-drawer">
          <Composer {...baseProps} disabled={false} running={false} focusSeq={1} />
        </div>
      </div>,
    )
    expect(document.activeElement).toBe(pageInput)

    // 2. Selecting a loading conversation, then clicking a page input before load resolves -> no focus jump.
    rerender(
      <div>
        <input aria-label="External page input" />
        <div className="sq-asst-drawer">
          <Composer {...baseProps} disabled running={false} loading focusSeq={2} />
        </div>
      </div>,
    )

    pageInput.blur()
    fireEvent.focusIn(pageInput)
    pageInput.focus()

    act(() => {
      while (rafQueue.length > 0) rafQueue.shift()?.(16)
      vi.advanceTimersByTime(150)
    })

    rerender(
      <div>
        <input aria-label="External page input" />
        <div className="sq-asst-drawer">
          <Composer {...baseProps} disabled={false} running={false} loading={false} focusSeq={2} />
        </div>
      </div>,
    )
    expect(document.activeElement).toBe(pageInput)

    // 3. Loading a conversation for ~150ms (well past two animation frames) while user did not leave drawer -> composer MUST get focus.
    pageInput.blur()
    rerender(
      <div>
        <input aria-label="External page input" />
        <div className="sq-asst-drawer">
          <Composer {...baseProps} disabled running={false} loading focusSeq={3} />
        </div>
      </div>,
    )

    act(() => {
      while (rafQueue.length > 0) rafQueue.shift()?.(16)
      vi.advanceTimersByTime(150)
    })

    rerender(
      <div>
        <input aria-label="External page input" />
        <div className="sq-asst-drawer">
          <Composer {...baseProps} disabled={false} running={false} loading={false} focusSeq={3} />
        </div>
      </div>,
    )
    expect(document.activeElement).toBe(screen.getByLabelText('Message to the assistant'))
  })
})
