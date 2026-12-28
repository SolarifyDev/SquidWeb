import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ConfigProvider, Modal } from 'antd'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from 'utils/request'
import type { AccessCandidate, AvailableProjectRole } from 'pages/apis/projectAccess'
import type { Decides } from './accessModel'
import { ShareButton } from './ShareProject'

const api = vi.hoisted(() => ({
  canLookForCandidates: vi.fn(),
  getAccessCandidates: vi.fn(),
  getAvailableProjectRoles: vi.fn(),
  shareProject: vi.fn(),
  removeProjectRole: vi.fn(),
}))

vi.mock('pages/apis/projectAccess', () => api)
vi.mock('pages/apis/environment', () => ({ getEnvironments: () => Promise.resolve({ count: 2, environments: [{ id: 5, name: 'Test' }, { id: 6, name: 'Production' }] }) }))

const candidate = (over: Partial<AccessCandidate> = {}): AccessCandidate => ({ userId: 11, teamId: null, name: 'Ben', isService: false, inSpace: true, ...over })
const TEAM = candidate({ userId: null, teamId: 4, name: 'Shop team' })
const OUTSIDER = candidate({ userId: 12, name: 'Hannah', inSpace: false })
const offer = (over: Partial<AvailableProjectRole> = {}): AvailableProjectRole => ({ userRoleId: 9, name: 'Project Viewer', description: 'Can look', isBuiltIn: true, permissions: ['ProjectView'], allEnvironments: true, environmentIds: [], ...over })
const page = (...items: AccessCandidate[]) => ({ items, totalCount: items.length })

const onShared = vi.fn()
const show = (decides: Decides = 'everywhere') => render(<ShareButton projectId={7} projectName="Shop" decides={decides} onShared={onShared} />)

async function open(decides?: Decides) {
  show(decides)
  fireEvent.click(await screen.findByRole('button', { name: /Share/ }))
}

const who = () => screen.findByRole('combobox', { name: 'People and teams' })
const share = () => within(screen.getByRole('dialog')).getByRole('button', { name: /Share$/ })

async function pick(name: string) {
  fireEvent.mouseDown(await who())
  fireEvent.click(await screen.findByText(name, { selector: '.ant-select-item-option-content *' }))
}

beforeEach(() => {
  vi.resetAllMocks()
  api.canLookForCandidates.mockResolvedValue(true)
  api.getAccessCandidates.mockResolvedValue(page(candidate(), TEAM, OUTSIDER))
  api.getAvailableProjectRoles.mockResolvedValue([offer({ userRoleId: 8, name: 'Project Owner' }), offer(), offer({ userRoleId: 12, name: 'Project Publisher', allEnvironments: false, environmentIds: [5] })])
  api.shareProject.mockResolvedValue([{ id: 31 }, { id: 32 }])
})

afterEach(async () => {
  cleanup()
  await act(async () => { Modal.destroyAll() })
  document.querySelectorAll('.ant-modal-root').forEach((dialog) => dialog.remove())
})

describe('ShareButton', () => {
  it.each<[string, Decides, boolean]>([['the caller does not decide', 'no', true], ['the server cannot look for people', 'everywhere', false]])('isNotThere_When: %s', async (_, decides, supported) => {
    api.canLookForCandidates.mockResolvedValue(supported)
    show(decides)
    await act(async () => {})

    expect(screen.queryByRole('button')).toBeNull()
    expect(api.canLookForCandidates).toHaveBeenCalledTimes(decides === 'no' ? 0 : 1)
  })

  it('givesPeopleAndTeams_TheRoleThatAllowsLeast_UnlessAnotherIsChosen', async () => {
    await open()
    expect(await who()).toBeInTheDocument()
    expect(share()).toBeDisabled()

    await pick('Ben')
    await pick('Shop team')
    fireEvent.click(share())

    await waitFor(() => expect(onShared).toHaveBeenCalledWith({ text: 'Shared with Ben and Shop team.', undo: expect.any(Function) }))
    expect(api.shareProject).toHaveBeenCalledWith(7, [candidate(), TEAM], { userRoleId: 9, allEnvironments: true, environmentIds: [] })
    expect(screen.queryByRole('combobox', { name: 'People and teams' })).toBeNull()
  })

  it('opensReadyToType', async () => {
    render(<ConfigProvider theme={{ token: { motion: false } }}><ShareButton projectId={7} projectName="Shop" decides="everywhere" onShared={onShared} /></ConfigProvider>)
    fireEvent.click(await screen.findByRole('button', { name: /Share/ }))

    await waitFor(async () => expect(await who()).toHaveFocus())
  })

  it('isUndone_ByTakingEveryRoleAway_AlsoWhenOneIsGone', async () => {
    api.removeProjectRole.mockRejectedValueOnce(new ApiError('Gone', 404, 404)).mockResolvedValue(undefined)
    await open()
    await pick('Ben')
    fireEvent.click(share())
    await waitFor(() => expect(onShared).toHaveBeenCalled())

    await onShared.mock.calls[0][0].undo()

    expect(api.removeProjectRole.mock.calls).toEqual([[7, 31], [7, 32]])

    api.removeProjectRole.mockRejectedValue(new ApiError('Not any more', 403, 403))
    await expect(onShared.mock.calls[0][0].undo()).rejects.toThrow('Not any more')
  })

  it('isLimited_ToWhereTheRoleMayBeGiven', async () => {
    await open()
    await pick('Ben')
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Role' }))
    fireEvent.click(await screen.findByTitle('Project Publisher'))

    expect(screen.getByRole('radio', { name: 'All environments' })).toBeDisabled()
    expect(share()).toBeDisabled()

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Environments' }))
    expect(screen.queryByTitle('Production')).toBeNull()
    fireEvent.click(await screen.findByTitle('Test'))
    fireEvent.click(share())

    await waitFor(() => expect(api.shareProject).toHaveBeenCalledWith(7, [candidate()], { userRoleId: 12, allEnvironments: false, environmentIds: [5] }))
  })

  it.each([[['RunbookEdit', 'RunbookPublish', 'RunbookRun'], 1], [['ProjectView', 'RunbookRun'], 0]])('warnsOfSecrets_WithARoleThatAllows: %o', async (permissions, warnings) => {
    api.getAvailableProjectRoles.mockResolvedValue([offer({ permissions })])
    await open()
    await who()

    expect(screen.queryAllByText(/can also read the secrets the project uses/)).toHaveLength(warnings)
  })

  it('looksOnceTheTypingPauses_AndSaysHowSomebodyOutsideIsFound', async () => {
    await open()
    fireEvent.mouseDown(await who())
    await screen.findByText('Ben', { selector: '.ant-select-item-option-content *' })
    api.getAccessCandidates.mockResolvedValue(page())
    for (const value of ['h', 'ha', 'han']) fireEvent.change(await who(), { target: { value } })

    expect(await screen.findByText(/found only by their whole user name/)).toBeInTheDocument()
    expect(api.getAccessCandidates.mock.calls.map(([, keyword]) => keyword)).toEqual(['', 'han'])
  })

  it('saysThatThereAreMore', async () => {
    api.getAccessCandidates.mockResolvedValue({ items: [candidate()], totalCount: 41 })
    await open()
    fireEvent.mouseDown(await who())

    expect(await screen.findByText('40 more. Keep typing to find them.')).toBeInTheDocument()
  })

  it('tellsWhoIsNotInTheSpace', async () => {
    await open()
    await pick('Ben')
    expect(screen.queryByText(/not in this space, and will/)).toBeNull()
    await pick('Hannah')

    expect(await screen.findByText('Hannah is not in this space, and will get into this project only.')).toBeInTheDocument()
  })

  it('saysWhyItIsRefused_AndKeepsWhatWasChosen', async () => {
    api.shareProject.mockRejectedValue(new ApiError('Ben holds it already', 409, 409))
    await open()
    await pick('Ben')
    fireEvent.click(share())

    expect(await screen.findByText('Ben holds it already')).toBeInTheDocument()
    await waitFor(() => expect(share()).toBeEnabled())
    expect(onShared).not.toHaveBeenCalled()
  })

  it('saysWhyNobodyCanBeLookedFor', async () => {
    api.getAccessCandidates.mockRejectedValue(new ApiError('Not any more', 403, 403))
    await open()
    fireEvent.mouseDown(await who())

    expect(await screen.findByText('Not any more')).toBeInTheDocument()
  })

  it('whoDecidesForSomeEnvironmentsOnly_ReadsThatASpaceOwnerHasTo', async () => {
    await open('somewhere')

    expect(await screen.findByText(/A space owner has to share it for you/)).toBeInTheDocument()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(api.getAvailableProjectRoles).not.toHaveBeenCalled()
  })

  it.each([[[]], [null]])('saysSo_WhenThereIsNoRoleToGive: %s', async (roles) => {
    api.getAvailableProjectRoles.mockResolvedValue(roles)
    await open()

    expect(await screen.findByText(/There is no role you may give/)).toBeInTheDocument()
  })
})
