import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Modal } from 'antd'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from 'utils/request'
import type { AccessSource, AvailableProjectRole, ProjectRole } from 'pages/apis/projectAccess'
import { OWN_LOSS } from './accessModel'
import { ProjectAccess } from './ProjectAccess'

const api = vi.hoisted(() => ({
  getProjectAccess: vi.fn(),
  setProjectAccess: vi.fn(),
  getProjectAccessChanges: vi.fn(),
  getProjectPeople: vi.fn(),
  getProjectPerson: vi.fn(),
  getProjectAccessChange: vi.fn(),
  addProjectRole: vi.fn(),
  getProjectRoles: vi.fn(),
  getAvailableProjectRoles: vi.fn(),
  updateProjectRole: vi.fn(),
  removeProjectRole: vi.fn(),
}))

vi.mock('pages/apis/projectAccess', () => api)
vi.mock('utils/auth', () => ({ getAuthUser: () => ({ id: 1 }) }))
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

async function clickSetting(name: RegExp) {
  await waitFor(() => expect(screen.getByRole('radio', { name })).toBeEnabled())
  fireEvent.click(screen.getByRole('radio', { name }))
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

// A dialog is drawn outside the page and goes with an animation that never ends here, so it would still be there in the next test.
afterEach(async () => {
  cleanup()
  await act(async () => { Modal.destroyAll() })
  document.querySelectorAll('.ant-modal-root').forEach((dialog) => dialog.remove())
})

describe('ProjectAccess', () => {
  it('saysWhoWasAdded_WhoSeesIt_AndWhy', async () => {
    api.getProjectPeople.mockResolvedValue(page({ userId: 1, name: 'Cleo', isService: false, roles: [source({ teamName: 'Ops', namesTheProject: false, allEnvironments: false, environmentIds: [5] })], asMember: [] }))
    show()

    expect(await screen.findByText('Project Viewer, in all environments')).toBeInTheDocument()
    expect(await screen.findByText('1 person can see it')).toBeInTheDocument()
    expect(await screen.findByText('See it, in Test only')).toBeInTheDocument()
    expect(screen.getByText(/through Ops, on the space or a group, in Test only/)).toHaveTextContent('Project Viewer through Ops')
    expect(screen.getByRole('radio', { name: /People with a role in this space/ })).toBeChecked()
  })

  it('saysWhatMembershipAdds_BesideARoleThatOnlyShowsTheProject', async () => {
    api.getProjectPeople.mockResolvedValue(page({ userId: 1, name: 'Cleo', isService: false, roles: [source()], asMember: ['ReleaseView', 'DeploymentView'] }))
    show()

    expect(await screen.findByText('See its releases · See what runs where')).toBeInTheDocument()
    expect(screen.getByText(/this project is shown to everyone in it/)).toHaveTextContent('Member of this space, and this project is shown to everyone in it, in all environments')
  })

  it('saysWhoSeesTheProject_NotHowTheRuleIsCalled', async () => {
    show()

    const choices = within(await screen.findByRole('group', { name: 'Who else can see it' })).getAllByRole('radio')
    expect(choices.map((choice) => [choice.getAttribute('value'), choice.closest('label')!.querySelector('.access-strong')!.textContent])).toEqual([['Private', 'Only people added here'], ['FollowsSpace', 'People with a role in this space'], ['Open', 'Everyone in this space']])
    expect(screen.getByText('Default').closest('label')).toBe(choices[1].closest('label'))
    expect(screen.getByText('People added above can always see it.')).toBeInTheDocument()
  })

  it('namesWhoAnotherSettingAffects_BeforeItIsSet', async () => {
    show()
    await clickSetting(/Only people added here/)

    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('Ben')).toBeInTheDocument()
    expect(within(dialog).getByText('Can no longer see it')).toBeInTheDocument()
    expect(within(dialog).getByText('Loses Project Viewer through Ops, on the space or a group')).toBeInTheDocument()
    expect(api.setProjectAccess).not.toHaveBeenCalled()

    api.getProjectAccess.mockResolvedValue('Private')
    expect(within(dialog).getByText('Show it only to people added here?')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Limit to people added' }))

    await waitFor(() => expect(screen.getByRole('radio', { name: /Only people added here/ })).toBeChecked())
    expect(api.setProjectAccess).toHaveBeenCalledWith(7, 'Private')
    expect(api.getProjectPeople).toHaveBeenCalledTimes(2)
    expect(onChanged).toHaveBeenCalledTimes(1)
  })

  it('isNotSet_WhileWhoItAffectsIsUnknown', async () => {
    api.getProjectAccessChanges.mockRejectedValue(new ApiError('Busy', 500, 500))
    show()
    await clickSetting(/Only people added here/)

    expect(await screen.findByText('Who this affects could not be loaded')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Limit to people added' })).toBeDisabled()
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
    expect(await screen.findByRole('radio', { name: /Only people added here/ })).toBeDisabled()
    expect(api.getAvailableProjectRoles).not.toHaveBeenCalled()
  })

  describe('whatItTakesFromTheCaller', () => {
    const OWNS = ['ProjectView', 'ProjectAccessEdit']
    const me = (...roles: AccessSource[]) => api.getProjectPerson.mockResolvedValue({ userId: 1, name: 'Amy', isService: false, roles, asMember: [] })
    const other = (over: Partial<AccessSource> = {}) => source({ id: 40, permissions: OWNS, teamName: 'Owners', namesTheProject: false, ...over })

    it.each([
      ['their only role that decides', [source({ permissions: OWNS })], true],
      ['one of two', [source({ permissions: OWNS }), other()], false],
      ['the other one decides in some environments only', [source({ permissions: OWNS }), other({ allEnvironments: false, environmentIds: [5] })], true],
      ['an administrator', [source({ permissions: OWNS }), other({ permissions: ['AdministerSystem'] })], false],
      ['somebody else', [other()], false],
    ])('isSaidBeforeARoleIsRemoved: %s', async (_, roles, warned) => {
      me(...roles)
      show()
      await choose('Remove')
      await screen.findByText(/will no longer be Project Viewer on Shop/)

      expect(screen.queryByText(OWN_LOSS) !== null).toBe(warned)
      expect(api.getProjectPerson).toHaveBeenCalledWith(7, 1)
    })

    it('isSaidBeforeARoleIsChanged', async () => {
      me(source({ permissions: OWNS }))
      api.getAvailableProjectRoles.mockResolvedValue([offer({ permissions: OWNS }), offer({ userRoleId: 12, name: 'Project Publisher' })])
      show()
      await choose('Change role')

      expect(screen.queryByText(OWN_LOSS)).toBeNull()
      fireEvent.click(await screen.findByRole('radio', { name: 'Only these' }))
      expect(screen.getByText(OWN_LOSS)).toBeInTheDocument()
      fireEvent.click(screen.getByRole('radio', { name: 'All environments' }))
      expect(screen.queryByText(OWN_LOSS)).toBeNull()

      await pickRole('Project Publisher')
      expect(screen.getByText(OWN_LOSS)).toBeInTheDocument()
    })

    it.each([[[40], true], [[], false]])('isSaidBeforeTheSettingIsChanged: loses %s', async (lost, warned) => {
      me(other())
      api.getProjectAccessChange.mockResolvedValue({ userId: 1, name: 'Amy', isService: false, seesItNow: true, wouldSeeIt: false, lostRoles: lost.map((id) => other({ id })), gainedRoles: [], lostAsMember: [], gainedAsMember: [] })
      show()
      await clickSetting(/Only people added here/)
      const dialog = await screen.findByRole('dialog')
      await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Limit to people added' })).toBeEnabled())

      expect(within(dialog).queryByText(OWN_LOSS) !== null).toBe(warned)
      expect(api.getProjectAccessChange).toHaveBeenCalledWith(7, 'Private', 1)
    })

    it('mustBeKnown_BeforeTheSettingCanBeChanged', async () => {
      me(other())
      api.getProjectAccessChange.mockRejectedValue(new ApiError('Busy', 500, 500))
      show()
      await clickSetting(/Only people added here/)

      expect(await screen.findByText('Who this affects could not be loaded')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Limit to people added' })).toBeDisabled()
    })

    it('mustBeKnown_BeforeAnythingCanBeChanged', async () => {
      api.getProjectPerson.mockReturnValue(new Promise(() => {}))
      show()
      await screen.findByText('Project Viewer, in all environments')

      expect(screen.queryByRole('button', { name: 'Change what Amy may do' })).toBeNull()
      expect(await screen.findByRole('radio', { name: /Only people added here/ })).toBeDisabled()
    })
  })

  it('changesNothing_WhileWhatTheCallerHoldsCannotBeRead_ButTriesAgain', async () => {
    api.getProjectPerson.mockRejectedValueOnce(new ApiError('Busy', 500, 500))
    show()

    const again = await screen.findByRole('button', { name: 'Try again' })
    await screen.findByText('Project Viewer, in all environments')
    expect(screen.queryByRole('button', { name: 'Change what Amy may do' })).toBeNull()
    expect(await screen.findByRole('radio', { name: /Only people added here/ })).toBeDisabled()

    fireEvent.click(again)

    expect(await screen.findByRole('button', { name: 'Change what Amy may do' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('showsWhatWasShared_ReadsTheListsAgain_AndTakesItBack', async () => {
    const undo = vi.fn().mockResolvedValue(undefined)
    const { rerender } = show()
    await screen.findByText('Project Viewer, in all environments')
    const read = api.getProjectRoles.mock.calls.length

    rerender(<ProjectAccess projectId={7} projectName="Shop" decides="everywhere" shared={{ text: 'Shared with Ben.', undo }} onChanged={onChanged} />)
    expect(await screen.findByText('Shared with Ben.')).toBeInTheDocument()
    await waitFor(() => expect(api.getProjectRoles.mock.calls.length).toBe(read + 1))
    expect(onChanged).toHaveBeenCalledTimes(1)

    rerender(<ProjectAccess projectId={7} projectName="Shop" decides="everywhere" shared={null} onChanged={onChanged} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))

    expect(await screen.findByText('It was put back.')).toBeInTheDocument()
    expect(undo).toHaveBeenCalledTimes(1)
  })

  describe('undo', () => {
    const undo = async () => fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))

    it('givesARemovedRoleBack', async () => {
      const team = held({ userId: null, teamId: 4, holderName: 'Amy', allEnvironments: false, environmentIds: [5] })
      api.getProjectRoles.mockResolvedValue(page(team))
      show()
      await choose('Remove')
      fireEvent.click(await screen.findByRole('button', { name: 'Remove' }))
      expect(await screen.findByText('Amy was removed.')).toBeInTheDocument()

      await undo()

      expect(await screen.findByText('It was put back.')).toBeInTheDocument()
      expect(api.addProjectRole).toHaveBeenCalledWith(7, team, { userRoleId: 9, allEnvironments: false, environmentIds: [5] })
      expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
      expect(onChanged).toHaveBeenCalledTimes(2)
    })

    it('givesAChangedRoleBack', async () => {
      api.getAvailableProjectRoles.mockResolvedValue([offer(), offer({ userRoleId: 12, name: 'Project Publisher' })])
      show()
      await choose('Change role')
      await pickRole('Project Publisher')
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      await undo()

      await waitFor(() => expect(api.updateProjectRole).toHaveBeenLastCalledWith(7, 31, { userRoleId: 9, allEnvironments: true, environmentIds: [] }))
    })

    it('putsTheSettingBack_AndSaysWhyItCannot', async () => {
      show()
      await clickSetting(/Only people added here/)
      const button = await screen.findByRole('button', { name: 'Limit to people added' })
      await waitFor(() => expect(button).toBeEnabled())
      fireEvent.click(button)
      expect(await screen.findByText('It is now: Only people added here.')).toBeInTheDocument()

      api.setProjectAccess.mockRejectedValue(new ApiError('Not any more', 403, 403))
      await undo()

      expect(await screen.findByText('Not any more')).toBeInTheDocument()
      expect(api.setProjectAccess).toHaveBeenLastCalledWith(7, 'FollowsSpace')
      expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled()
    })

    it.each([
      ['a role they cannot give', [offer({ userRoleId: 12 })]],
      ['a role they can give in some environments only', [offer({ allEnvironments: false, environmentIds: [5] })]],
      ['an older server', null],
    ])('isNotOffered_ForWhatWouldBeRefused: %s', async (_, available) => {
      api.getAvailableProjectRoles.mockResolvedValue(available)
      show()
      await choose('Remove')
      fireEvent.click(await screen.findByRole('button', { name: 'Remove' }))

      expect(await screen.findByText('Amy was removed.')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    })

    it('isNotOffered_ToWhoNoLongerDecidesEverywhere', async () => {
      const { rerender } = show()
      await choose('Remove')
      fireEvent.click(await screen.findByRole('button', { name: 'Remove' }))
      expect(await screen.findByRole('button', { name: 'Undo' })).toBeInTheDocument()

      rerender(<ProjectAccess projectId={7} projectName="Shop" decides="somewhere" onChanged={onChanged} />)

      expect(screen.getByText('Amy was removed.')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    })
  })
})
