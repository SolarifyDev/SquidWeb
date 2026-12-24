import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from 'utils/request'
import type { AccessSource, AvailableProjectRole, ProjectRole } from 'pages/apis/projectAccess'
import { ProjectAccess } from './ProjectAccess'

const api = vi.hoisted(() => ({
  getProjectAccess: vi.fn(),
  setProjectAccess: vi.fn(),
  getProjectAccessChanges: vi.fn(),
  getProjectPeople: vi.fn(),
  getProjectRoles: vi.fn(),
  getAvailableProjectRoles: vi.fn(),
  updateProjectRole: vi.fn(),
  removeProjectRole: vi.fn(),
}))

vi.mock('pages/apis/projectAccess', () => api)
vi.mock('pages/apis/environment', () => ({ getEnvironments: () => Promise.resolve({ count: 2, environments: [{ id: 5, name: 'Test' }, { id: 6, name: 'Production' }] }) }))

const source = (over: Partial<AccessSource> = {}): AccessSource => ({ id: 31, userRoleId: 9, userRoleName: 'Project Viewer', teamId: null, teamName: null, namesTheProject: true, allEnvironments: true, environmentIds: [], permissions: ['ProjectView'], ...over })
const held = (over: Partial<ProjectRole> = {}): ProjectRole => ({ id: 31, userId: 1, holderName: 'Amy', userRoleId: 9, userRoleName: 'Project Viewer', allEnvironments: true, environmentIds: [], ...over })
const offer = (over: Partial<AvailableProjectRole> = {}): AvailableProjectRole => ({ userRoleId: 9, name: 'Project Viewer', description: 'Can look', isBuiltIn: true, permissions: ['ProjectView'], allEnvironments: true, environmentIds: [], ...over })
const page = <T,>(...items: T[]) => ({ items, totalCount: items.length })

const onChanged = vi.fn()
const show = (decides: 'everywhere' | 'somewhere' = 'everywhere') => render(<ProjectAccess projectId={7} projectName="Shop" decides={decides} onChanged={onChanged} />)

async function choose(action: string) {
  fireEvent.click(await screen.findByRole('button', { name: 'Change what Amy may do' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: action }))
}

async function pickRole(name: string) {
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Role' }))
  fireEvent.click(await screen.findByTitle(name))
}

beforeEach(() => {
  vi.resetAllMocks()
  api.getProjectAccess.mockResolvedValue('FollowsSpace')
  api.getProjectRoles.mockResolvedValue(page(held()))
  api.getProjectPeople.mockResolvedValue(page({ userId: 1, name: 'Amy', isService: false, roles: [source()], asMember: [] }))
  api.getAvailableProjectRoles.mockResolvedValue([offer(), offer({ userRoleId: 12, name: 'Project Publisher', permissions: ['ProjectView', 'DeploymentCreate'], allEnvironments: false, environmentIds: [5] })])
  api.getProjectAccessChanges.mockResolvedValue(page({ userId: 2, name: 'Ben', isService: false, seesItNow: true, wouldSeeIt: false, lostRoles: [source({ teamName: 'Ops', namesTheProject: false })], gainedRoles: [], lostAsMember: [], gainedAsMember: [] }))
})

describe('ProjectAccess', () => {
  it('saysWhoWasAdded_WhoSeesIt_AndWhy', async () => {
    api.getProjectPeople.mockResolvedValue(page({ userId: 1, name: 'Cleo', isService: false, roles: [source({ teamName: 'Ops', namesTheProject: false, allEnvironments: false, environmentIds: [5] })], asMember: [] }))
    show()

    expect(await screen.findByText('Project Viewer, in all environments')).toBeInTheDocument()
    expect(await screen.findByText('1 person can see it')).toBeInTheDocument()
    expect(await screen.findByText('See it, in Test only')).toBeInTheDocument()
    expect(screen.getByText(/through Ops, on the space or a group, in Test only/)).toHaveTextContent('Project Viewer through Ops')
    expect(screen.getByRole('radio', { name: /Follows the space/ })).toBeChecked()
  })

  it('saysWhatMembershipAdds_BesideARoleThatOnlyShowsTheProject', async () => {
    api.getProjectPeople.mockResolvedValue(page({ userId: 1, name: 'Cleo', isService: false, roles: [source()], asMember: ['ReleaseView', 'DeploymentView'] }))
    show()

    expect(await screen.findByText('See its releases · See what runs where')).toBeInTheDocument()
    expect(screen.getByText(/which this project is open to/)).toHaveTextContent('Member of the space, which this project is open to, in all environments')
  })

  it('namesWhoAnotherSettingAffects_BeforeItIsSet', async () => {
    show()
    fireEvent.click(await screen.findByRole('radio', { name: /Private/ }))

    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('Ben')).toBeInTheDocument()
    expect(within(dialog).getByText('Can no longer see it')).toBeInTheDocument()
    expect(within(dialog).getByText('Loses Project Viewer through Ops, on the space or a group')).toBeInTheDocument()
    expect(api.setProjectAccess).not.toHaveBeenCalled()

    api.getProjectAccess.mockResolvedValue('Private')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make it private' }))

    await waitFor(() => expect(screen.getByRole('radio', { name: /Private/ })).toBeChecked())
    expect(api.setProjectAccess).toHaveBeenCalledWith(7, 'Private')
    expect(api.getProjectPeople).toHaveBeenCalledTimes(2)
    expect(onChanged).toHaveBeenCalledTimes(1)
  })

  it('isNotSet_WhileWhoItAffectsIsUnknown', async () => {
    api.getProjectAccessChanges.mockRejectedValue(new ApiError('Busy', 500, 500))
    show()
    fireEvent.click(await screen.findByRole('radio', { name: /Private/ }))

    expect(await screen.findByText('Who this affects could not be loaded')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Make it private' })).toBeDisabled()
  })

  it('changesARole_OnlyToOneTheyMayGive_WhereTheyMayGiveIt', async () => {
    show()
    await choose('Change role')
    expect(await screen.findByRole('button', { name: 'Save' })).toBeDisabled()

    await pickRole('Project Publisher')
    expect(screen.getByRole('radio', { name: 'All environments' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Environments' }))
    expect(screen.queryByTitle('Production')).toBeNull()
    fireEvent.click(await screen.findByTitle('Test'))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(api.updateProjectRole).toHaveBeenCalledWith(7, 31, { userRoleId: 12, allEnvironments: false, environmentIds: [5] }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
  })

  it('removes_AndSaysWhyTheServerRefuses', async () => {
    api.removeProjectRole.mockRejectedValue(new ApiError('The project needs an owner', 409, 409))
    show()
    await choose('Remove')
    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }))

    expect(await screen.findByText('The project needs an owner')).toBeInTheDocument()
    expect(api.removeProjectRole).toHaveBeenCalledWith(7, 31)
    expect(screen.getByText('Project Viewer, in all environments')).toBeInTheDocument()
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('withAServerThatCannotTellTheRoles_StillRemoves', async () => {
    api.getAvailableProjectRoles.mockResolvedValue(null)
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'Change what Amy may do' }))

    expect(await screen.findByRole('menuitem', { name: 'Remove' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Change role' })).toBeNull()
  })

  it('whoDecidesForSomeEnvironmentsOnly_ReadsButChangesNothing', async () => {
    show('somewhere')

    expect(await screen.findByText(/A space owner can change it for you/)).toBeInTheDocument()
    expect(await screen.findByText('Project Viewer, in all environments')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Change what Amy may do' })).toBeNull()
    expect(await screen.findByRole('radio', { name: /Private/ })).toBeDisabled()
    expect(api.getAvailableProjectRoles).not.toHaveBeenCalled()
  })
})
