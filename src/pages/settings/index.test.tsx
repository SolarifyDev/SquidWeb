import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { usePermissions } from 'contexts/PermissionContext'
import SettingsPage from '.'

const downloaded = vi.hoisted((): string[] => [])

vi.mock('contexts/PermissionContext', () => ({ usePermissions: vi.fn() }))
vi.mock('contexts/SpaceContext', () => ({ useSpace: () => ({ space: { name: 'Default' } }) }))
vi.mock('./SpacesSettings', () => ({ SpacesSettings: () => <div>spaces section</div> }))
vi.mock('./TeamsSettings', () => {
  downloaded.push('teams')
  return { TeamsSettings: () => <div>teams section</div> }
})
vi.mock('./UsersSettings', () => ({ UsersSettings: () => <div>users section</div> }))
vi.mock('./UserRolesSettings', () => ({ UserRolesSettings: () => <div>user roles section</div> }))
vi.mock('./PackageStorageSettings', () => ({ PackageStorageSettings: () => <div>package storage section</div> }))
vi.mock('./AuthenticationSettings', () => ({ AuthenticationSettings: () => <div>authentication section</div> }))
vi.mock('./ApiKeysSettings', () => ({ ApiKeysSettings: ({ canEdit }: { canEdit: boolean }) => <div>{`api keys section, canEdit=${canEdit}`}</div> }))

function grant(...permissions: string[]) {
  vi.mocked(usePermissions).mockReturnValue({
    loading: false,
    loaded: true,
    error: null,
    permissions,
    isAdmin: false,
    hasPermission: (permission: string) => permissions.includes(permission),
    refreshPermissions: async () => {},
  })
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/:spaceId/settings/*" element={<SettingsPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('Settings → API Keys section', () => {
  afterEach(() => {
    vi.resetAllMocks()
    document.body.innerHTML = ''
  })

  it('shows the section to a user with UserView, read-only without UserEdit', async () => {
    grant('UserView')
    renderAt('/Spaces-1/settings/api-keys')

    expect(screen.getByRole('button', { name: 'API Keys' })).toBeInTheDocument()
    expect(await screen.findByText('api keys section, canEdit=false')).toBeInTheDocument()
  })

  it('lets a user with UserEdit delete', async () => {
    grant('UserView', 'UserEdit')
    renderAt('/Spaces-1/settings/api-keys')

    expect(await screen.findByText('api keys section, canEdit=true')).toBeInTheDocument()
  })

  it('hides the section without UserView', () => {
    grant('SpaceView')
    renderAt('/Spaces-1/settings/api-keys')

    expect(screen.queryByRole('button', { name: 'API Keys' })).toBeNull()
    expect(screen.queryByText(/api keys section/)).toBeNull()
  })

  it('shows Authentication only to users with AdministerSystem', async () => {
    grant('AdministerSystem')
    const first = renderAt('/Spaces-1/settings/authentication')

    expect(screen.getByRole('button', { name: 'Authentication' })).toBeInTheDocument()
    expect(await screen.findByText('authentication section')).toBeInTheDocument()
    first.unmount()

    grant('UserView')
    renderAt('/Spaces-1/settings/authentication')
    expect(screen.queryByRole('button', { name: 'Authentication' })).toBeNull()
    expect(screen.queryByText('authentication section')).toBeNull()
  })
})

describe('Settings → code of the sections', () => {
  afterEach(() => {
    vi.resetAllMocks()
    document.body.innerHTML = ''
  })

  it('loads a section with its first visit, not with the page', async () => {
    grant('SpaceView', 'TeamView')
    renderAt('/Spaces-1/settings/spaces')

    expect(await screen.findByText('spaces section')).toBeInTheDocument()
    expect(downloaded).toEqual([])

    fireEvent.click(screen.getByRole('button', { name: 'Teams' }))

    expect(await screen.findByText('teams section')).toBeInTheDocument()
    expect(downloaded).toEqual(['teams'])
  })
})
