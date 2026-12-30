import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { message } from 'antd'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import * as team from 'pages/apis/team'
import { getEnvironments } from 'pages/apis/environment'
import { TeamsSettings } from './TeamsSettings'

vi.mock('contexts/SpaceContext', () => ({ useSpace: () => ({ space: { id: 1, name: 'Default' } }) }))
vi.mock('pages/apis/team', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pages/apis/team')>()
  return { ...actual, getTeams: vi.fn(), getTeam: vi.fn(), getTeamMembers: vi.fn(), getTeamRoles: vi.fn(), giveTeamRole: vi.fn(), removeTeamRole: vi.fn(), updateTeamRoleScope: vi.fn() }
})
vi.mock('pages/apis/user', () => ({ getUsers: vi.fn().mockResolvedValue({ users: [] }) }))
vi.mock('pages/apis/userRole', () => ({ getUserRoles: vi.fn().mockResolvedValue(['Deployer', 'Viewer'].map((name, index) => ({ id: index + 2, name, description: '', canApplyAtSpaceLevel: true, canApplyAtSystemLevel: true, permissions: [] }))) }))
vi.mock('pages/apis/space', () => ({ getSpaces: vi.fn().mockResolvedValue([{ id: 1, name: 'Default' }, { id: 2, name: 'Other' }]) }))
vi.mock('pages/apis/project', () => ({ getProjects: vi.fn().mockResolvedValue({ projects: [{ id: 4, name: 'Shop' }] }) }))
vi.mock('pages/apis/projectGroup', () => ({ getProjectGroups: vi.fn().mockResolvedValue({ projectGroups: [{ id: 3, name: 'Web' }] }) }))
vi.mock('pages/apis/environment', () => ({ getEnvironments: vi.fn() }))

const TEAM: team.TeamDto = { id: 5, name: 'Ops', description: '', slug: 'ops', spaceId: 1, isBuiltIn: false }
const WHOLE_SPACE = /the team gets this role for the whole space: every project and every environment/

const held = (id: number, userRoleId: number, userRoleName: string, projectIds: number[] = []): team.ScopedUserRoleDto => ({ id, teamId: 5, userRoleId, userRoleName, spaceId: 1, projectIds, environmentIds: [], projectGroupIds: [] })

async function openAssignDialog() {
  render(
    <MemoryRouter initialEntries={['/Spaces-1/settings/teams/Teams-5']}>
      <TeamsSettings spaceId="Spaces-1" canView canCreate canEdit canDelete />
    </MemoryRouter>,
  )
  fireEvent.click(await screen.findByText('User Roles'))

  return includeAnother()
}

async function includeAnother() {
  fireEvent.click(await screen.findByRole('button', { name: 'Include User Role' }))
  const heading = await screen.findByText('Include User Role', { selector: '.ant-modal-title' })

  return within(heading.closest('.ant-modal') as HTMLElement)
}

async function choose(box: HTMLElement, option: string) {
  fireEvent.mouseDown(box)
  fireEvent.click(await screen.findByText(option, { selector: '.ant-select-item-option-content' }))
}

async function save(dialog: ReturnType<typeof within>) {
  fireEvent.click(dialog.getByRole('button', { name: 'Apply' }))
  await clickSave()
}

// The spinning icon of the save before fades out, so it may still be part of the button's name.
async function clickSave() {
  const button = await screen.findByRole('button', { name: /Save$/ })
  await waitFor(() => expect(button).not.toHaveClass('ant-btn-loading'))
  fireEvent.click(button)
}

async function removeFromDraft(name: string) {
  const row = (await screen.findByRole('link', { name })).closest('.rounded-md') as HTMLElement
  fireEvent.click(within(row).getByRole('button', { name: 'OverflowMenu' }))
  fireEvent.click(await screen.findByText('Delete', { selector: '.ant-dropdown-menu-title-content' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Delete' }))
  await waitFor(() => expect(screen.queryByRole('link', { name })).toBeNull())
}

const given = () => vi.mocked(team.giveTeamRole).mock.calls.map(([, userRoleId, , limits]) => [userRoleId, limits.projectIds])

describe('TeamsSettings: giving a role', () => {
  beforeEach(() => {
    vi.mocked(team.getTeams).mockResolvedValue({ teams: [TEAM] })
    vi.mocked(team.getTeam).mockResolvedValue(TEAM)
    vi.mocked(team.getTeamMembers).mockResolvedValue({ members: [] })
    vi.mocked(team.getTeamRoles).mockResolvedValue({ roles: [] })
    vi.mocked(team.giveTeamRole).mockResolvedValue(undefined)
    vi.mocked(getEnvironments).mockResolvedValue({ environments: [{ id: 6, name: 'Production' }] } as Awaited<ReturnType<typeof getEnvironments>>)
  })

  afterEach(() => {
    vi.clearAllMocks()
    document.body.innerHTML = ''
  })

  it('sends what is chosen in the dialog with the role', async () => {
    const dialog = await openAssignDialog()
    await choose(dialog.getAllByRole('combobox')[0], 'Deployer')
    expect(dialog.getByRole('status')).toHaveTextContent(WHOLE_SPACE)

    await choose(dialog.getByRole('combobox', { name: 'Select projects' }), 'Shop')
    expect(dialog.getByRole('status')).toHaveTextContent('The team gets this role only for what is chosen above.')
    await save(dialog)

    await waitFor(() => expect(team.giveTeamRole).toHaveBeenCalledWith(5, 2, 1, expect.objectContaining({ projectIds: [4], environmentIds: [], projectGroupIds: [] })))
  })

  it('offers the projects also to somebody who may not see the environments', async () => {
    vi.mocked(getEnvironments).mockRejectedValue(new Error('Permission denied: EnvironmentView'))
    const dialog = await openAssignDialog()

    await choose(dialog.getByRole('combobox', { name: 'Select projects' }), 'Shop')

    expect(dialog.getByRole('status')).toHaveTextContent('only for what is chosen above')
  })

  it('limits nothing, and says so, when another space or the whole system is chosen', async () => {
    const dialog = await openAssignDialog()
    await choose(dialog.getByRole('combobox', { name: 'Select projects' }), 'Shop')
    await choose(dialog.getAllByRole('combobox')[1], 'Other')

    expect(dialog.queryByRole('combobox', { name: 'Select projects' })).toBeNull()
    expect(dialog.getByRole('status')).toHaveTextContent('for the whole space')

    fireEvent.click(dialog.getByText('System Permissions'))
    expect(dialog.queryByRole('status')).toBeNull()
  })

  it('sends only the refused role again when another one was given before it', async () => {
    vi.mocked(team.giveTeamRole).mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Not yours to give'))
    const shown = vi.spyOn(message, 'error')
    const first = await openAssignDialog()
    await choose(first.getAllByRole('combobox')[0], 'Deployer')
    fireEvent.click(first.getByRole('button', { name: 'Apply' }))
    const second = await includeAnother()
    await choose(second.getAllByRole('combobox')[0], 'Viewer')
    await choose(second.getByRole('combobox', { name: 'Select projects' }), 'Shop')
    vi.mocked(team.getTeamRoles).mockResolvedValue({ roles: [held(8, 2, 'Deployer')] })
    await save(second)

    await waitFor(() => expect(shown).toHaveBeenCalledWith('Viewer (Default): Not yours to give'))
    expect(await screen.findByRole('link', { name: 'Deployer' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Viewer' })).toBeInTheDocument()

    await clickSave()

    await waitFor(() => expect(given()).toEqual([[2, []], [3, [4]], [3, [4]]]))
  })

  it('does not list a removed role again when the role after it is refused', async () => {
    vi.mocked(team.getTeamRoles).mockResolvedValue({ roles: [held(8, 2, 'Deployer')] })
    vi.mocked(team.giveTeamRole).mockRejectedValueOnce(new Error('Not yours to give'))
    const dialog = await openAssignDialog()
    await choose(dialog.getAllByRole('combobox')[0], 'Viewer')
    fireEvent.click(dialog.getByRole('button', { name: 'Apply' }))
    await removeFromDraft('Deployer')
    vi.mocked(team.getTeamRoles).mockResolvedValue({ roles: [] })
    await clickSave()

    await waitFor(() => expect(team.getTeamRoles).toHaveBeenCalledTimes(2))
    expect(await screen.findByRole('link', { name: 'Viewer' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Deployer' })).toBeNull()

    await clickSave()

    await waitFor(() => expect(team.giveTeamRole).toHaveBeenCalledTimes(2))
    expect(team.removeTeamRole).toHaveBeenCalledTimes(1)
  })

  it('sets only the limits of a role that stayed on the team without them', async () => {
    vi.mocked(team.giveTeamRole).mockRejectedValueOnce(new Error('The team now has this role for the whole space'))
    const shown = vi.spyOn(message, 'error')
    const dialog = await openAssignDialog()
    await choose(dialog.getAllByRole('combobox')[0], 'Deployer')
    await choose(dialog.getByRole('combobox', { name: 'Select projects' }), 'Shop')
    vi.mocked(team.getTeamRoles).mockResolvedValue({ roles: [held(8, 2, 'Deployer')] })
    await save(dialog)

    await waitFor(() => expect(shown).toHaveBeenCalledWith('The team now has this role for the whole space'))
    expect(await screen.findAllByRole('link', { name: 'Deployer' })).toHaveLength(1)

    await clickSave()

    await waitFor(() => expect(team.updateTeamRoleScope).toHaveBeenCalledWith(5, 8, { projectIds: [4], environmentIds: [], projectGroupIds: [] }))
    expect(team.giveTeamRole).toHaveBeenCalledTimes(1)
  })
})
