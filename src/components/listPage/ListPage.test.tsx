import React, { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { DetailHeader, ListPagination, ListSearch, NoMatches } from './ListPage'

function Search() {
  const [value, setValue] = useState('')
  return <ListSearch value={value} onChange={setValue} />
}

describe('ListSearch', () => {
  it('focuses on "/" and clears on Escape', () => {
    render(<Search />)
    const input = screen.getByRole('searchbox')

    fireEvent.keyDown(window, { key: '/' })
    expect(document.activeElement).toBe(input)

    fireEvent.change(input, { target: { value: 'prd' } })
    fireEvent.keyDown(input, { key: 'Escape' })
    expect((input as HTMLInputElement).value).toBe('')
  })
})

describe('ListPagination', () => {
  it('hides when everything fits on one page', () => {
    const { container } = render(<ListPagination page={1} pageSize={30} total={30} onChange={() => {}} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the range and moves pages', () => {
    const onChange = vi.fn()
    render(<ListPagination page={1} pageSize={30} total={45} onChange={onChange} />)

    expect(screen.getByText('1–30 of 45')).toBeInTheDocument()
    expect(screen.getByLabelText('Previous page')).toBeDisabled()

    fireEvent.click(screen.getByLabelText('Next page'))
    expect(onChange).toHaveBeenCalledWith(2)
  })
})

describe('NoMatches', () => {
  it('names the filter and offers to clear it', () => {
    const onClear = vi.fn()
    render(<NoMatches query=" web " onClear={onClear} />)

    expect(screen.getByText('Nothing matches “web”')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Clear filter'))
    expect(onClear).toHaveBeenCalled()
  })
})

describe('DetailHeader', () => {
  const renderHeader = (dirty: boolean, saving: boolean, onSave = vi.fn()) => {
    render(<MemoryRouter><DetailHeader backTo="/x" backLabel="Accounts" title="Azure" dirty={dirty} saving={saving} onSave={onSave} /></MemoryRouter>)
    return onSave
  }

  it.each([
    [false, false, 'Save', true],
    [true, false, 'Save', false],
    [true, true, 'Saving…', true],
  ])('dirty=%s saving=%s → "%s", disabled=%s', (dirty, saving, label, disabled) => {
    renderHeader(dirty, saving)
    const button = screen.getByRole('button', { name: label })

    expect(button.hasAttribute('disabled')).toBe(disabled)
  })

  it('saves on ⌘S only when dirty', () => {
    const onSave = renderHeader(true, false)

    fireEvent.keyDown(window, { key: 's', metaKey: true })
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
  })
})
