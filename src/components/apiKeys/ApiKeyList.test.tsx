import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { message } from 'antd'
import * as api from 'pages/apis/apiKey'
import { ApiError } from 'utils/request'
import { ApiKeyList } from './ApiKeyList'
import { sampleApiKey } from './sampleApiKey'

vi.mock('pages/apis/apiKey', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pages/apis/apiKey')>()
  return { ...actual, listApiKeys: vi.fn(), createApiKey: vi.fn(), deleteApiKey: vi.fn() }
})

const mocked = vi.mocked(api)

const NOW = new Date('2026-11-30T12:00:00Z')
const DAY_MS = 24 * 60 * 60 * 1000
const RAW_KEY = sampleApiKey()

function key(overrides: Partial<api.ApiKeyItem>): api.ApiKeyItem {
  return {
    id: 1,
    ownerUserId: 7,
    ownerDisplayName: 'Alice',
    ownerIsServiceAccount: false,
    purpose: 'CI pipeline',
    hint: 'API-H0G4',
    kind: api.API_KEY_KIND_USER,
    createdDate: new Date(NOW.getTime() - 2 * DAY_MS).toISOString(),
    expiresAt: null,
    lastUsedAt: null,
    isExpired: false,
    ...overrides,
  }
}

const FUTURE = key({ id: 1, purpose: 'CI pipeline', expiresAt: new Date(NOW.getTime() + 150 * DAY_MS).toISOString(), lastUsedAt: new Date(NOW.getTime() - 3 * 60 * 60 * 1000).toISOString() })
const NEVER = key({ id: 2, purpose: 'Octo CLI', hint: 'ab12', expiresAt: null })
const EXPIRED = key({ id: 3, purpose: 'Old script', hint: '', expiresAt: new Date(NOW.getTime() - 120 * DAY_MS).toISOString(), isExpired: true })

function page(items: api.ApiKeyItem[], totalCount = items.length) {
  return { items, totalCount }
}

function renderList(props: Partial<Parameters<typeof ApiKeyList>[0]> = {}) {
  return render(<ApiKeyList source={api.MY_API_KEYS} canCreate canDelete {...props} />)
}

function rowOf(id: number) {
  return within(screen.getByTestId(`api-key-${id}`))
}

// Under test antd gives every modal title the same id, so a dialog's accessible name is unreliable once two have been open.
async function findDialog(title: string) {
  const heading = await screen.findByText(title, { selector: '.ant-modal-title' })
  return within(heading.closest('.ant-modal') as HTMLElement)
}

async function openCreateDialog() {
  fireEvent.click(await screen.findByRole('button', { name: 'New API Key' }))
  return findDialog('Generate New API Key')
}

async function chooseExpiry(label: string) {
  const dialog = (await screen.findByText('Generate New API Key', { selector: '.ant-modal-title' })).closest('.ant-modal') as HTMLElement
  fireEvent.mouseDown(dialog.querySelector('.ant-select-selector') as HTMLElement)
  const options = await screen.findAllByTitle(label)
  fireEvent.click(options[options.length - 1])
}

describe('ApiKeyList', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    mocked.listApiKeys.mockResolvedValue(page([FUTURE, NEVER, EXPIRED]))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.resetAllMocks()
    document.body.innerHTML = ''
  })

  it('shows each key with its masked hint, created time and expiry pill', async () => {
    renderList()
    await screen.findByText('CI pipeline')

    expect(mocked.listApiKeys).toHaveBeenCalledWith(api.MY_API_KEYS, { skip: 0, take: 30 }, {})

    expect(rowOf(1).getByText('(API-H0G4••••••••)')).toHaveClass('whitespace-nowrap', 'shrink-0')
    expect(rowOf(1).getByText('CI pipeline')).toHaveClass('truncate')
    expect(rowOf(1).getByText('CI pipeline')).toHaveAttribute('title', 'CI pipeline')
    expect(rowOf(1).getByText('2 days ago').parentElement).toHaveClass('whitespace-nowrap')
    expect(screen.getByTestId('api-key-1-last-used').parentElement).toHaveClass('whitespace-nowrap')
    expect(rowOf(1).getByText('2 days ago')).toBeInTheDocument()
    expect(rowOf(1).getByText('Expires in 5 months')).toHaveAttribute('data-tone', 'valid')
    expect(screen.getByTestId('api-key-1-last-used')).toHaveTextContent('3 hours ago')
    expect(screen.getByTestId('api-key-2-last-used')).toHaveTextContent('Never')

    expect(rowOf(2).getByText('(ab12••••••••)')).toBeInTheDocument()
    expect(rowOf(2).getByText('Does not expire')).toHaveAttribute('data-tone', 'never')

    expect(rowOf(3).getByText('Expired 4 months ago')).toHaveAttribute('data-tone', 'expired')
    expect(screen.getByTestId('api-key-3').textContent).not.toContain('(')
    expect(screen.getByTestId('api-key-3').textContent).not.toContain('•')
  })

  it('pages on the server when there are more keys than one page', async () => {
    mocked.listApiKeys.mockResolvedValue(page([FUTURE], 45))
    renderList()

    expect(await screen.findByTestId('api-key-pager-text')).toHaveTextContent('1 - 1 of 45 API Keys')
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))

    await waitFor(() => expect(mocked.listApiKeys).toHaveBeenLastCalledWith(api.MY_API_KEYS, { skip: 30, take: 30 }, {}))
  })

  it('has no pager when every key fits on one page', async () => {
    renderList()
    await screen.findByText('CI pipeline')

    expect(screen.queryByTestId('api-key-pager-text')).toBeNull()
  })

  it('hides create and delete without the rights to them', async () => {
    renderList({ canCreate: false, canDelete: false })
    await screen.findByText('CI pipeline')

    expect(screen.queryByRole('button', { name: 'New API Key' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Delete / })).toBeNull()
  })

  it('never offers to delete a bootstrap key', async () => {
    mocked.listApiKeys.mockResolvedValue(page([FUTURE, key({ id: 9, purpose: 'Tentacle bootstrap', kind: api.API_KEY_KIND_BOOTSTRAP })]))
    renderList()
    await screen.findByText('Tentacle bootstrap')

    expect(rowOf(1).getByRole('button', { name: 'Delete CI pipeline' })).toBeInTheDocument()
    expect(rowOf(9).queryByRole('button')).toBeNull()
    expect(rowOf(9).getByText('Bootstrap')).toBeInTheDocument()
    expect(rowOf(1).queryByText('Bootstrap')).toBeNull()
  })

  it('shows an AI agent badge on an AI agent key only', async () => {
    mocked.listApiKeys.mockResolvedValue(page([FUTURE, key({ id: 8, purpose: 'Claude Code', kind: api.API_KEY_KIND_AI_AGENT })]))
    renderList()
    await screen.findByText('Claude Code')

    expect(rowOf(8).getByText('AI agent')).toBeInTheDocument()
    expect(rowOf(1).queryByText('AI agent')).toBeNull()
  })

  it('offers a standard key by default, explains both types, and sends an AI agent key as kind 3', async () => {
    mocked.createApiKey.mockResolvedValue({ ...FUTURE, id: 10, kind: api.API_KEY_KIND_AI_AGENT, apiKey: RAW_KEY })
    renderList()
    const dialog = await openCreateDialog()

    expect(dialog.getByRole('radio', { name: 'Standard key' })).toBeChecked()
    expect(dialog.getByText("For CI/CD pipelines and scripts. Has all of its owner's permissions; every operation runs directly.")).toBeInTheDocument()
    expect(dialog.getByText("For AI tools such as Claude Code, Codex or Gemini CLI. Has all of its owner's permissions, but high-risk changes need a preview and your confirmation in the tool, and it can't handle manual interventions or change protection settings.")).toBeInTheDocument()
    expect(dialog.getByText("The type can't be changed after the key is created. To limit what an AI tool can do, create a service account with only the roles it needs and create its key there.")).toBeInTheDocument()

    fireEvent.change(dialog.getByLabelText('Purpose'), { target: { value: 'Claude Code' } })
    fireEvent.click(dialog.getByRole('radio', { name: 'AI agent key' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Generate New' }))

    await waitFor(() => expect(mocked.createApiKey).toHaveBeenCalledWith(api.MY_API_KEYS, { purpose: 'Claude Code', expiresInDays: 180, kind: api.API_KEY_KIND_AI_AGENT }))
  })

  it('says inline which permission a refused list needs', async () => {
    mocked.listApiKeys.mockRejectedValue(new ApiError('Permission denied', 403, 403, { code: 403, msg: 'Permission denied', missingPermission: 'UserView' }))
    renderList()

    expect(await screen.findByText("You don't have permission to do this. It requires the UserView permission.")).toBeInTheDocument()
  })

  it.each([
    ['30 days', { purpose: 'Deploy bot', expiresInDays: 30 }],
    ['90 days', { purpose: 'Deploy bot', expiresInDays: 90 }],
    ['1 year', { purpose: 'Deploy bot', expiresInDays: 365 }],
    ['Does not expire', { purpose: 'Deploy bot' }],
  ])('creates with "%s" and sends exactly %j', async (label, expected) => {
    mocked.createApiKey.mockResolvedValue({ ...FUTURE, id: 10, apiKey: RAW_KEY })
    renderList()
    const dialog = await openCreateDialog()

    fireEvent.change(dialog.getByLabelText('Purpose'), { target: { value: 'Deploy bot' } })
    await chooseExpiry(label)
    fireEvent.click(dialog.getByRole('button', { name: 'Generate New' }))

    await waitFor(() => expect(mocked.createApiKey).toHaveBeenCalledWith(api.MY_API_KEYS, expected))
  })

  it('defaults to 180 days', async () => {
    mocked.createApiKey.mockResolvedValue({ ...FUTURE, id: 10, apiKey: RAW_KEY })
    renderList()
    const dialog = await openCreateDialog()

    // Helper text is the field's `extra`, so it keeps the form's spacing before the next field and stays under an error.
    expect(dialog.getByText('Record the purpose of this key so that you can revoke it when no longer required.').closest('.ant-form-item-extra')).not.toBeNull()
    fireEvent.change(dialog.getByLabelText('Purpose'), { target: { value: 'Deploy bot' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Generate New' }))

    await waitFor(() => expect(mocked.createApiKey).toHaveBeenCalledWith(api.MY_API_KEYS, { purpose: 'Deploy bot', expiresInDays: 180 }))
  })

  it('requires a purpose', async () => {
    renderList()
    const dialog = await openCreateDialog()

    fireEvent.click(dialog.getByRole('button', { name: 'Generate New' }))

    expect((await dialog.findByText('Purpose is required.')).closest('.ant-form-item-explain')).not.toBeNull()
    expect(dialog.getByText('Record the purpose of this key so that you can revoke it when no longer required.')).toBeInTheDocument()
    expect(mocked.createApiKey).not.toHaveBeenCalled()
  })

  it('requires a custom date, refuses a past one, and sends a future one as expiresAt', async () => {
    mocked.createApiKey.mockResolvedValue({ ...FUTURE, id: 10, apiKey: RAW_KEY })
    renderList()
    const dialog = await openCreateDialog()
    fireEvent.change(dialog.getByLabelText('Purpose'), { target: { value: 'Deploy bot' } })
    await chooseExpiry('Custom date')

    fireEvent.click(dialog.getByRole('button', { name: 'Generate New' }))
    expect(await dialog.findByText('Choose the date the key expires.')).toBeInTheDocument()

    const dateInput = dialog.getByLabelText('Expiry date')
    fireEvent.mouseDown(dateInput)
    fireEvent.change(dateInput, { target: { value: '2026-11-29' } })
    fireEvent.keyDown(dateInput, { key: 'Enter', code: 'Enter' })
    fireEvent.click(dialog.getByRole('button', { name: 'Generate New' }))
    // The picker disables past days, so a typed past date is not taken and the date is still missing.
    expect(await dialog.findByText('Choose the date the key expires.')).toBeInTheDocument()
    expect(mocked.createApiKey).not.toHaveBeenCalled()

    fireEvent.mouseDown(dateInput)
    fireEvent.change(dateInput, { target: { value: '2027-01-15' } })
    fireEvent.keyDown(dateInput, { key: 'Enter', code: 'Enter' })
    fireEvent.click(dialog.getByRole('button', { name: 'Generate New' }))

    await waitFor(() => expect(mocked.createApiKey).toHaveBeenCalledWith(api.MY_API_KEYS, { purpose: 'Deploy bot', expiresAt: new Date(2027, 0, 15, 23, 59, 59, 999).toISOString() }))
  })

  it('shows server field errors on the form', async () => {
    mocked.createApiKey.mockRejectedValue(new ApiError('Validation failed', 400, 400, { code: 400, msg: 'Validation failed', fieldErrors: [{ field: 'Purpose', message: 'Purpose is already used by another key' }] }))
    renderList()
    const dialog = await openCreateDialog()

    fireEvent.change(dialog.getByLabelText('Purpose'), { target: { value: 'Deploy bot' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Generate New' }))

    expect(await dialog.findByText('Purpose is already used by another key')).toBeInTheDocument()
  })

  it('says which permission a refused create needs', async () => {
    mocked.createApiKey.mockRejectedValue(new ApiError('Permission denied', 403, 403, { code: 403, msg: 'Permission denied', missingPermission: 'UserEdit' }))
    renderList()
    const dialog = await openCreateDialog()

    fireEvent.change(dialog.getByLabelText('Purpose'), { target: { value: 'Deploy bot' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Generate New' }))

    expect(await dialog.findByText("You don't have permission to do this. It requires the UserEdit permission.")).toBeInTheDocument()
  })

  it('reveals the new key once, copies it, and forgets it on close', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    mocked.createApiKey.mockResolvedValue({ ...FUTURE, id: 10, apiKey: RAW_KEY })
    renderList()
    const dialog = await openCreateDialog()

    fireEvent.change(dialog.getByLabelText('Purpose'), { target: { value: 'Deploy bot' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Generate New' }))

    const reveal = await findDialog('API Key Generated')
    expect(reveal.getByText('Your new API key is:')).toBeInTheDocument()
    expect(reveal.getByLabelText('New API key')).toHaveValue(RAW_KEY)
    expect(reveal.getByText(/API keys cannot be retrieved once they are created/)).toBeInTheDocument()
    await waitFor(() => expect(mocked.listApiKeys).toHaveBeenCalledTimes(2))

    fireEvent.click(reveal.getByRole('button', { name: /Copy/ }))
    expect(await reveal.findByRole('button', { name: /Copied/ })).toBeInTheDocument()
    expect(writeText).toHaveBeenCalledWith(RAW_KEY)

    fireEvent.click(reveal.getByText('Close', { selector: 'button > span' }))

    await waitFor(() => expect(document.body.innerHTML).not.toContain(RAW_KEY))
    expect(Object.values({ ...window.localStorage })).not.toContain(RAW_KEY)
    expect(Object.values({ ...window.sessionStorage })).not.toContain(RAW_KEY)
    expect(window.location.href).not.toContain(RAW_KEY)
  })

  it('deletes after confirming and reloads the list', async () => {
    mocked.deleteApiKey.mockResolvedValue(undefined)
    renderList()
    await screen.findByText('CI pipeline')

    fireEvent.click(rowOf(1).getByRole('button', { name: 'Delete CI pipeline' }))
    const confirm = (await findDialog('Delete API Key'))
    expect(confirm.getByText(/Are you sure you want to delete the API Key/)).toHaveTextContent('Are you sure you want to delete the API Key CI pipeline?')

    fireEvent.click(confirm.getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(mocked.deleteApiKey).toHaveBeenCalledWith(api.MY_API_KEYS, FUTURE))
    await waitFor(() => expect(mocked.listApiKeys).toHaveBeenCalledTimes(2))
  })

  it('cancelling the confirm deletes nothing', async () => {
    renderList()
    await screen.findByText('CI pipeline')

    fireEvent.click(rowOf(1).getByRole('button', { name: 'Delete CI pipeline' }))
    fireEvent.click((await findDialog('Delete API Key')).getByRole('button', { name: 'Cancel' }))

    expect(mocked.deleteApiKey).not.toHaveBeenCalled()
  })

  it('refreshes and says so when the key was already gone', async () => {
    const warning = vi.spyOn(message, 'warning')
    mocked.deleteApiKey.mockRejectedValue(new ApiError('Not found', 404, 404, { code: 404, msg: 'Not found' }))
    renderList()
    await screen.findByText('CI pipeline')

    fireEvent.click(rowOf(1).getByRole('button', { name: 'Delete CI pipeline' }))
    fireEvent.click((await findDialog('Delete API Key')).getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(warning).toHaveBeenCalledWith('That API key no longer exists. The list has been refreshed.'))
    await waitFor(() => expect(mocked.listApiKeys).toHaveBeenCalledTimes(2))
  })

  it('shows the server message when a delete is refused', async () => {
    mocked.deleteApiKey.mockRejectedValue(new ApiError('Bootstrap keys cannot be deleted', 409, 409, { code: 409, msg: 'Bootstrap keys cannot be deleted' }))
    renderList()
    await screen.findByText('CI pipeline')

    fireEvent.click(rowOf(1).getByRole('button', { name: 'Delete CI pipeline' }))
    const confirm = (await findDialog('Delete API Key'))
    fireEvent.click(confirm.getByRole('button', { name: 'Delete' }))

    expect(await confirm.findByText('Bootstrap keys cannot be deleted')).toBeInTheDocument()
    await act(async () => {})
    expect(mocked.listApiKeys).toHaveBeenCalledTimes(1)
  })

  it("routes a user's keys through that user's source", async () => {
    const source: api.ApiKeyOwnerSource = { scope: 'user', userId: 42 }
    mocked.createApiKey.mockResolvedValue({ ...FUTURE, id: 10, apiKey: RAW_KEY })
    renderList({ source })
    const dialog = await openCreateDialog()

    fireEvent.change(dialog.getByLabelText('Purpose'), { target: { value: 'Bot' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Generate New' }))

    await waitFor(() => expect(mocked.createApiKey).toHaveBeenCalledWith(source, { purpose: 'Bot', expiresInDays: 180 }))
    expect(mocked.listApiKeys).toHaveBeenCalledWith(source, { skip: 0, take: 30 }, {})
  })
})
