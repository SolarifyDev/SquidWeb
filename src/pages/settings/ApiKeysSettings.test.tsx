import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import * as api from 'pages/apis/apiKey'
import * as users from 'pages/apis/user'
import { ApiKeysSettings, BOOTSTRAP_DELETE_TOOLTIP, COLUMN_WIDTHS, PURPOSE_MIN_WIDTH, PURPOSE_SEARCH_DEBOUNCE_MS, TABLE_MIN_WIDTH } from './ApiKeysSettings'

vi.mock('pages/apis/apiKey', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pages/apis/apiKey')>()
  return { ...actual, listApiKeys: vi.fn(), createApiKey: vi.fn(), deleteApiKey: vi.fn() }
})

vi.mock('pages/apis/user', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pages/apis/user')>()
  return { ...actual, getUsers: vi.fn() }
})

const mocked = vi.mocked(api)
const NOW = new Date('2026-11-30T12:00:00Z')
const DAY_MS = 24 * 60 * 60 * 1000

function key(overrides: Partial<api.ApiKeyItem>): api.ApiKeyItem {
  return {
    id: 1,
    ownerUserId: 7,
    ownerDisplayName: 'Alice',
    ownerIsServiceAccount: false,
    purpose: 'CI pipeline',
    hint: 'API-H0G4',
    kind: api.API_KEY_KIND_USER,
    createdDate: new Date(NOW.getTime() - 3 * DAY_MS).toISOString(),
    expiresAt: new Date(NOW.getTime() + 150 * DAY_MS).toISOString(),
    lastUsedAt: null,
    isExpired: false,
    ...overrides,
  }
}

const ALICE_KEY = key({ id: 1, lastUsedAt: new Date(NOW.getTime() - 2 * DAY_MS).toISOString() })
const BOT_KEY = key({ id: 2, ownerUserId: 9, ownerDisplayName: 'deploy-bot', ownerIsServiceAccount: true, purpose: 'Nightly deploy', hint: 'zz99', expiresAt: null })
const BOOTSTRAP = key({ id: 3, ownerUserId: 8888, ownerDisplayName: 'Tentacle bootstrap', purpose: 'Linux tentacle install', kind: api.API_KEY_KIND_BOOTSTRAP, expiresAt: null })

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>
}

function renderPage(canEdit = true) {
  return render(
    <MemoryRouter initialEntries={['/Spaces-1/settings/api-keys']}>
      <Routes>
        <Route path="/Spaces-1/settings/api-keys" element={<ApiKeysSettings spaceId="Spaces-1" canEdit={canEdit} />} />
        <Route path="*" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  )
}

function rowOf(text: string) {
  return within(screen.getByText(text).closest('tr') as HTMLElement)
}

async function choose(selectLabel: string, option: string) {
  const select = screen.getByRole('combobox', { name: selectLabel }).closest('.ant-select') as HTMLElement
  fireEvent.mouseDown(select.querySelector('.ant-select-selector') as HTMLElement)
  const options = await screen.findAllByTitle(option)
  fireEvent.click(options[options.length - 1])
}

function lastFilter() {
  return mocked.listApiKeys.mock.lastCall?.[2]
}

describe('ApiKeysSettings', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    mocked.listApiKeys.mockResolvedValue({ items: [ALICE_KEY, BOT_KEY, BOOTSTRAP], totalCount: 3 })
    vi.mocked(users.getUsers).mockResolvedValue({ users: [{ id: 7, userName: 'alice', displayName: 'Alice' }, { id: 9, userName: 'deploy-bot', displayName: 'deploy-bot', isService: true }] })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.resetAllMocks()
    document.body.innerHTML = ''
  })

  it('lists every key with its owner, purpose, hint, age and expiry', async () => {
    renderPage()
    await screen.findByText('CI pipeline')

    expect(mocked.listApiKeys).toHaveBeenCalledWith(api.ALL_API_KEYS, { skip: 0, take: 30 }, { purpose: undefined, userId: undefined, state: undefined, expiringWithinDays: undefined })

    const alice = rowOf('CI pipeline')
    expect(alice.getByRole('link', { name: 'Alice' })).toHaveAttribute('href', '/Spaces-1/settings/users/Users-7')
    expect(alice.getByText('API-H0G4••••••••')).toBeInTheDocument()
    expect(alice.getByText('3 days ago')).toBeInTheDocument()
    expect(alice.getByText('Expires in 5 mo.')).toHaveAttribute('title', expect.stringMatching(/^Expires in 5 months · /))
    expect(screen.getByRole('columnheader', { name: 'Last used' })).toBeInTheDocument()
    expect(alice.getByText('2 days ago')).toBeInTheDocument()

    const bot = rowOf('Nightly deploy')
    expect(bot.getByText('Service')).toHaveAttribute('title', 'Service account')
    expect(alice.queryByText('Service')).toBeNull()
    expect(bot.getByText('Does not expire')).toBeInTheDocument()
    expect(bot.getByText('Never')).toBeInTheDocument()
    expect(screen.getByTestId('api-key-pager-text')).toHaveTextContent('1 - 3 of 3 API Keys')
  })

  it('shows the kind badge in the all-keys table', async () => {
    mocked.listApiKeys.mockResolvedValue({ items: [ALICE_KEY, key({ id: 4, purpose: 'Codex', kind: api.API_KEY_KIND_AI_AGENT }), BOOTSTRAP], totalCount: 3 })
    renderPage()
    await screen.findByText('Codex')

    expect(rowOf('Codex').getByText('AI agent')).toBeInTheDocument()
    expect(rowOf('Linux tentacle install').getByText('Bootstrap')).toBeInTheDocument()
    expect(rowOf('CI pipeline').queryByText('AI agent')).toBeNull()
  })

  it('cannot delete a bootstrap key', async () => {
    renderPage()
    await screen.findByText('Linux tentacle install')

    expect(rowOf('Linux tentacle install').getByRole('button', { name: 'Delete Linux tentacle install' })).toBeDisabled()
    expect(rowOf('Linux tentacle install').getByText('Bootstrap')).toBeInTheDocument()
    expect(rowOf('Linux tentacle install').queryByRole('link')).toBeNull()
    expect(rowOf('CI pipeline').getByRole('button', { name: 'Delete CI pipeline' })).toBeEnabled()
    expect(rowOf('CI pipeline').queryByText('Bootstrap')).toBeNull()

    const disabledDelete = rowOf('Linux tentacle install').getByRole('button', { name: 'Delete Linux tentacle install' })
    fireEvent.mouseEnter(disabledDelete)
    fireEvent.pointerEnter(disabledDelete)
    expect(await screen.findByText(BOOTSTRAP_DELETE_TOOLTIP, {}, { timeout: 3000 })).toBeInTheDocument()
  })

  it('offers no delete without UserEdit', async () => {
    renderPage(false)
    await screen.findByText('CI pipeline')

    expect(screen.queryByRole('button', { name: /^Delete / })).toBeNull()
  })

  it("deletes another user's key through that owner and reloads", async () => {
    mocked.deleteApiKey.mockResolvedValue(undefined)
    renderPage()
    await screen.findByText('Nightly deploy')

    fireEvent.click(rowOf('Nightly deploy').getByRole('button', { name: 'Delete Nightly deploy' }))
    const confirm = (await screen.findByText('Delete API Key', { selector: '.ant-modal-title' })).closest('.ant-modal') as HTMLElement
    expect(confirm).toHaveTextContent('Are you sure you want to delete the API Key Nightly deploy?')
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(mocked.deleteApiKey).toHaveBeenCalledWith(api.ALL_API_KEYS, BOT_KEY))
    await waitFor(() => expect(mocked.listApiKeys).toHaveBeenCalledTimes(2))
  })

  it('debounces the purpose search and sends only the settled text', async () => {
    renderPage()
    await screen.findByText('CI pipeline')
    const search = screen.getByLabelText('Search by purpose')

    fireEvent.change(search, { target: { value: 'n' } })
    fireEvent.change(search, { target: { value: 'ni' } })
    fireEvent.change(search, { target: { value: 'night' } })

    expect(mocked.listApiKeys).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(lastFilter()).toMatchObject({ purpose: 'night' }), { timeout: PURPOSE_SEARCH_DEBOUNCE_MS * 5 })
    expect(mocked.listApiKeys).toHaveBeenCalledTimes(2)
    expect(mocked.listApiKeys.mock.calls.map((call) => call[2]?.purpose)).toEqual([undefined, 'night'])
  })

  it('filters by user and state from the advanced filters', async () => {
    renderPage()
    await screen.findByText('CI pipeline')
    expect(screen.queryByRole('combobox', { name: 'State' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Show advanced filters' }))
    await waitFor(() => expect(users.getUsers).toHaveBeenCalled())

    await choose('State', 'Expired')
    await waitFor(() => expect(lastFilter()).toMatchObject({ state: 'expired', expiringWithinDays: undefined }))

    await choose('State', 'Expiring within 14 days')
    await waitFor(() => expect(lastFilter()).toMatchObject({ state: 'expiring', expiringWithinDays: 14 }))

    await choose('User', 'deploy-bot')
    await waitFor(() => expect(lastFilter()).toMatchObject({ userId: 9, state: 'expiring' }))
  })

  it('pages with skip/take and restarts at the first page when a filter changes', async () => {
    const SLOW = { timeout: 5000 }
    const pagerText = () => screen.getByTestId('api-key-pager-text')
    const next = async (expected: string) => {
      fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
      await waitFor(() => expect(pagerText()).toHaveTextContent(expected), SLOW)
    }
    mocked.listApiKeys.mockResolvedValue({ items: Array.from({ length: 30 }, (_, index) => key({ id: 100 + index, purpose: `Key ${index}` })), totalCount: 134 })
    renderPage()

    expect(await screen.findByTestId('api-key-pager-text', {}, SLOW)).toHaveTextContent('1 - 30 of 134 API Keys')
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled()

    await next('31 - 60 of 134 API Keys')
    expect(mocked.listApiKeys).toHaveBeenLastCalledWith(api.ALL_API_KEYS, { skip: 30, take: 30 }, expect.anything())
    await next('61 - 90 of 134 API Keys')
    await next('91 - 120 of 134 API Keys')

    mocked.listApiKeys.mockResolvedValue({ items: Array.from({ length: 14 }, (_, index) => key({ id: 200 + index, purpose: `Last ${index}` })), totalCount: 134 })
    await next('121 - 134 of 134 API Keys')
    expect(mocked.listApiKeys).toHaveBeenLastCalledWith(api.ALL_API_KEYS, { skip: 120, take: 30 }, expect.anything())
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled()

    fireEvent.change(screen.getByLabelText('Search by purpose'), { target: { value: 'Last' } })
    await waitFor(() => expect(mocked.listApiKeys).toHaveBeenLastCalledWith(api.ALL_API_KEYS, { skip: 0, take: 30 }, expect.objectContaining({ purpose: 'Last' })), SLOW)
  }, 20000)

  // happy-dom computes no layout, so these pin the rules that keep the columns readable at any width: a fixed table
  // layout with a minimum width that scrolls inside the card, fixed widths for the short columns, no wrapping in them,
  // and a Purpose cell that ellipsizes and shows the full text in a tooltip.
  it.each([1280, 1024, 800])('keeps short columns on one line and scrolls instead of squeezing at %ipx', async (width) => {
    window.innerWidth = width
    window.dispatchEvent(new Event('resize'))
    const longPurpose = `Deploy pipeline for the payments platform ${'and its many satellites '.repeat(4)}`.trim()
    mocked.listApiKeys.mockResolvedValue({ items: [key({ id: 1, purpose: longPurpose, hint: 'API-5NV3' }), BOOTSTRAP], totalCount: 2 })
    renderPage()
    await screen.findByTestId('purpose-1')

    const table = document.querySelector('.ant-table table') as HTMLTableElement
    expect(table.style.tableLayout).toBe('fixed')
    expect(table.style.width).toBe(`${TABLE_MIN_WIDTH}px`)
    expect(table.closest('.ant-table-content')).toHaveStyle({ overflowX: 'auto' })
    const widths = Array.from(table.querySelectorAll('colgroup col')).map((col) => (col as HTMLElement).style.width)
    expect(widths).toEqual([`${COLUMN_WIDTHS.user}px`, '', `${COLUMN_WIDTHS.hint}px`, `${COLUMN_WIDTHS.created}px`, `${COLUMN_WIDTHS.lastUsed}px`, `${COLUMN_WIDTHS.expires}px`, `${COLUMN_WIDTHS.actions}px`])

    const row = rowOf('API-5NV3••••••••')
    expect(row.getByText('API-5NV3••••••••')).toHaveClass('whitespace-nowrap')
    expect(row.getByText('3 days ago')).toHaveClass('whitespace-nowrap')
    expect(row.getByText('Never')).toHaveClass('whitespace-nowrap')
    expect(row.getByText('Expires in 5 mo.')).toHaveClass('whitespace-nowrap')
    const actionCell = row.getByRole('button', { name: /^Delete / }).closest('td') as HTMLElement
    expect(actionCell).toHaveClass('ant-table-cell-fix-right')

    const purpose = screen.getByTestId('purpose-1')
    expect(purpose).toHaveClass('truncate')
    expect(purpose.closest('td')).toHaveClass('ant-table-cell-ellipsis')
    fireEvent.mouseEnter(purpose)
    expect(await screen.findByRole('tooltip', {}, { timeout: 3000 })).toHaveTextContent(longPurpose)
    expect(within(screen.getByTestId('purpose-3').parentElement as HTMLElement).getByText('Bootstrap')).toHaveClass('shrink-0')
  })

  it('fits the ~850px a 1280px viewport leaves: fixed widths plus the Purpose floor stay within 820px', () => {
    const fixed = Object.values(COLUMN_WIDTHS).reduce((sum, width) => sum + width, 0)

    expect(fixed + PURPOSE_MIN_WIDTH).toBeLessThanOrEqual(820)
    expect(TABLE_MIN_WIDTH).toBe(fixed + PURPOSE_MIN_WIDTH)
    expect(PURPOSE_MIN_WIDTH).toBeGreaterThanOrEqual(120)
  })

  it('links to My API Keys', async () => {
    renderPage()
    await screen.findByText('CI pipeline')

    fireEvent.click(screen.getByRole('button', { name: 'My API Keys' }))

    expect(await screen.findByTestId('location')).toHaveTextContent('/users/me?tab=api-keys')
  })
})
