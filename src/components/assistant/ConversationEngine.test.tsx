import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import ConversationEngine from './ConversationEngine'

describe('ConversationEngine', () => {
  it('showsTheEngineAsAFixedLabelNotAMenu_WithOneClickToUseAnother', () => {
    const onChange = vi.fn()
    render(<ConversationEngine label="Antigravity · Mars's MacBook" local onChange={onChange} />)

    expect(screen.getByTestId('conversation-engine')).toHaveTextContent("Engine: Antigravity · Mars's MacBook")
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.queryByRole('button', { name: /Engine:/ })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Use another engine' }))
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('saysOfflineInWords', () => {
    render(<ConversationEngine label="Antigravity · Office" local offline onChange={vi.fn()} />)

    expect(screen.getByTestId('conversation-engine')).toHaveTextContent('Offline')
  })
})
