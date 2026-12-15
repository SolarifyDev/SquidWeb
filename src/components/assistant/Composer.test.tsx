import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_ASSISTANT_ENGINE } from './assistantEngine'
import Composer, { getSendTooltipText } from './Composer'
import { parsePageContext } from './pageContext'

vi.mock('contexts/PermissionContext', () => ({ usePermissions: () => ({ hasPermission: () => false }) }))

const SPACE = { id: 1, slug: 'Spaces-1', name: 'Default' }
const PROJECT_CTX = parsePageContext('/Spaces-1/projects/web-shop/deployments', '', SPACE)

describe('getSendTooltipText', () => {
  it('matchesTheExactReasonSendIsEnabledOrDisabled', () => {
    expect(getSendTooltipText({ awaiting: true, loading: false, sending: false, disabled: true, hasText: false })).toBe('Waiting for your approval')
    expect(getSendTooltipText({ awaiting: false, loading: true, sending: false, disabled: true, hasText: false })).toBe('Loading conversation…')
    expect(getSendTooltipText({ awaiting: false, loading: false, sending: true, disabled: true, hasText: true })).toBe('Sending…')
    expect(getSendTooltipText({ awaiting: false, loading: false, sending: false, disabled: false, hasText: false })).toBe('Type a message to send')
    expect(getSendTooltipText({ awaiting: false, loading: false, sending: false, disabled: false, hasText: true })).toBe('Send (Enter)')
  })
})

describe('Composer', () => {
  afterEach(() => {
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

  it('doesNotStealFocusLaterWhenARunningConversationFinishesOrFocusMovesToThePage', () => {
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

    rerender(
      <div>
        <input aria-label="External page input" />
        <div className="sq-asst-drawer">
          <Composer {...baseProps} disabled={false} running={false} loading={false} focusSeq={2} />
        </div>
      </div>,
    )
    expect(document.activeElement).toBe(pageInput)

    // 3. Pending focus drops after two animation frames if still disabled, even if activeElement is body.
    pageInput.blur()
    rafQueue.length = 0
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
    })

    rerender(
      <div>
        <input aria-label="External page input" />
        <div className="sq-asst-drawer">
          <Composer {...baseProps} disabled={false} running={false} loading={false} focusSeq={3} />
        </div>
      </div>,
    )
    expect(document.activeElement).not.toBe(screen.getByLabelText('Message to the assistant'))
  })
})
