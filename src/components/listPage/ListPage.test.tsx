import React, { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router-dom'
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

  it('only warns on page unload while dirty and enables save shortcuts outside a pending save', () => {
    const onSave = vi.fn()
    const header = (dirty: boolean, saving = false) => (
      <MemoryRouter>
        <DetailHeader backTo="/accounts" backLabel="Accounts" title="Azure" dirty={dirty} saving={saving} onSave={onSave} />
      </MemoryRouter>
    )
    const canUnload = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
    const { rerender, unmount } = render(header(false))
    expect(canUnload()).toBe(true)
    fireEvent.keyDown(window, { key: 's', ctrlKey: true })
    expect(onSave).not.toHaveBeenCalled()

    rerender(header(true))
    expect(canUnload()).toBe(false)
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 's', metaKey: true })
    fireEvent.keyDown(window, { key: 's', ctrlKey: true })
    expect(onSave).toHaveBeenCalledTimes(2)

    rerender(header(true, true))
    fireEvent.keyDown(window, { key: 's', ctrlKey: true })
    expect(onSave).toHaveBeenCalledTimes(2)
    rerender(header(false))
    expect(canUnload()).toBe(true)
    rerender(header(true))
    unmount()
    expect(canUnload()).toBe(true)
  })

  it('keeps the Accounts link usable without a Runbook prompt even when dirty', async () => {
    const router = createMemoryRouter([
      { path: '/', element: <DetailHeader backTo="/accounts" backLabel="Accounts" title="Azure" dirty onSave={vi.fn()} /> },
      { path: '/accounts', element: <h1>Accounts</h1> },
    ])
    render(<RouterProvider router={router} />)
    fireEvent.click(screen.getByRole('link', { name: /Accounts/ }))
    expect(await screen.findByRole('heading', { name: 'Accounts' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
