import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import SupportedTools from './SupportedTools'
import ToolMark from './ToolMark'

describe('ToolMark', () => {
  it.each([['claude-code', 'Cc'], ['codex', 'Cx'], ['gemini-cli', 'Ge'], ['antigravity', 'Ag'], ['github-copilot-cli', 'Co']])('marksTheKnownTool_%s', (id, letters) => {
    render(<ToolMark id={id} name="Some name" />)

    expect(screen.getByTestId(`tool-mark-${id}`)).toHaveTextContent(letters)
    expect(screen.getByTestId(`tool-mark-${id}`)).toHaveAttribute('data-known', 'true')
  })

  it('givesAnUnknownToolANeutralMonogramOfItsName_AndNeverAnImage', () => {
    const { container } = render(<ToolMark id="brand-new" name="zed agent" />)

    expect(screen.getByTestId('tool-mark-brand-new')).toHaveTextContent('Z')
    expect(screen.getByTestId('tool-mark-brand-new')).toHaveAttribute('data-known', 'false')
    expect(container.querySelector('img, svg, image')).toBeNull()
  })

  it('fallsBackToTheIdWhenThereIsNoName', () => {
    render(<ToolMark id="q-tool" name="" />)

    expect(screen.getByTestId('tool-mark-q-tool')).toHaveTextContent('Q')
  })

  it('isHiddenFromScreenReadersSinceTheNameIsAlwaysNextToIt', () => {
    render(<ToolMark id="codex" name="Codex" />)

    expect(screen.getByTestId('tool-mark-codex')).toHaveAttribute('aria-hidden', 'true')
  })
})

describe('SupportedTools', () => {
  it('listsTheToolsInOneLine', () => {
    render(<SupportedTools />)

    expect(screen.getByTestId('supported-tools')).toHaveTextContent(/Works with.*Claude Code.*Codex.*Gemini CLI.*Antigravity.*GitHub Copilot.*and other tools/)
  })
})
