import { Suspense, lazy, useEffect, useMemo } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useSpace } from 'contexts/SpaceContext'
import { usePermissions } from 'contexts/PermissionContext'
import { PageFallback } from 'components/ui/PageFallback'
import { SidebarGroupLabel, SidebarNavButton, SidebarShell } from 'components/ui/SidebarNav'
import { prefetchWhenQuiet, triggerPrefetch } from 'routes/prefetch'

// Only one section is visible at a time, and together they are the biggest page of the app, so each is its own download.
const SECTION_LOADERS = {
  spaces: () => import('./SpacesSettings').then((m) => ({ default: m.SpacesSettings })),
  teams: () => import('./TeamsSettings').then((m) => ({ default: m.TeamsSettings })),
  users: () => import('./UsersSettings').then((m) => ({ default: m.UsersSettings })),
  'user-roles': () => import('./UserRolesSettings').then((m) => ({ default: m.UserRolesSettings })),
  'api-keys': () => import('./ApiKeysSettings').then((m) => ({ default: m.ApiKeysSettings })),
  'package-storage': () => import('./PackageStorageSettings').then((m) => ({ default: m.PackageStorageSettings })),
  authentication: () => import('./AuthenticationSettings').then((m) => ({ default: m.AuthenticationSettings })),
  'ai-agent': () => import('./AssistantSettings').then((m) => ({ default: m.AssistantSettings })),
}

const SpacesSettings = lazy(SECTION_LOADERS.spaces)
const TeamsSettings = lazy(SECTION_LOADERS.teams)
const UsersSettings = lazy(SECTION_LOADERS.users)
const UserRolesSettings = lazy(SECTION_LOADERS['user-roles'])
const ApiKeysSettings = lazy(SECTION_LOADERS['api-keys'])
const PackageStorageSettings = lazy(SECTION_LOADERS['package-storage'])
const AuthenticationSettings = lazy(SECTION_LOADERS.authentication)
const AssistantSettings = lazy(SECTION_LOADERS['ai-agent'])

type SettingsSection = {
  key: keyof typeof SECTION_LOADERS
  label: string
  description: string
  requiredPermission: string
}

const SETTINGS_SECTIONS: SettingsSection[] = [
  { key: 'spaces', label: 'Spaces', description: 'Manage spaces and space-level configuration.', requiredPermission: 'SpaceView' },
  { key: 'teams', label: 'Teams', description: 'Manage team membership and access scope.', requiredPermission: 'TeamView' },
  { key: 'users', label: 'Users', description: 'Manage local users and identity details.', requiredPermission: 'UserView' },
  { key: 'user-roles', label: 'User Roles', description: 'Manage role definitions and granted permissions.', requiredPermission: 'UserRoleView' },
  { key: 'api-keys', label: 'API Keys', description: 'Review and revoke the API keys of every user.', requiredPermission: 'UserView' },
  { key: 'package-storage', label: 'Built-in feed storage', description: 'Choose where the built-in feed stores pushed packages.', requiredPermission: 'AdministerSystem' },
  { key: 'authentication', label: 'Authentication', description: 'Configure instance-wide two-factor authentication policy.', requiredPermission: 'AdministerSystem' },
  { key: 'ai-agent', label: 'AI Agent', description: "Configure the model behind the in-product assistant.", requiredPermission: 'AdministerSystem' },
]

function getSectionKey(pathname: string, spaceId: string) {
  const prefix = `/${spaceId}/settings`
  if (!pathname.startsWith(prefix)) return ''
  const suffix = pathname.slice(prefix.length).replace(/^\/+/, '')
  const section = suffix.split('/')[0] ?? ''
  return section
}

export default function SettingsPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { spaceId = 'Spaces-1' } = useParams()
  const { space } = useSpace()
  const { loading: loadingPermissions, error: permissionError, hasPermission, permissions } = usePermissions()

  const sectionKey = getSectionKey(location.pathname, spaceId)
  const visibleSections = useMemo(
    () => SETTINGS_SECTIONS.filter((section) => hasPermission(section.requiredPermission)),
    [hasPermission],
  )

  const firstVisibleSection = visibleSections[0] ?? null
  const activeSection = useMemo(
    () => visibleSections.find((section) => section.key === sectionKey) ?? firstVisibleSection,
    [firstVisibleSection, sectionKey, visibleSections],
  )

  useEffect(() => {
    if (loadingPermissions) return
    if (visibleSections.length === 0) return
    if (!activeSection) {
      navigate(buildSectionPath(firstVisibleSection!.key), { replace: true })
    }
  }, [activeSection, firstVisibleSection, loadingPermissions, navigate, visibleSections])

  // The permissions decide what is shown, but the code of the requested section need not wait for them.
  useEffect(() => {
    const requested = SETTINGS_SECTIONS.find((section) => section.key === sectionKey)
    if (requested) void triggerPrefetch(SECTION_LOADERS[requested.key])
  }, [sectionKey])

  useEffect(() => prefetchWhenQuiet(visibleSections.map((section) => SECTION_LOADERS[section.key])), [visibleSections])

  const buildSectionPath = (sectionKeyToOpen: string) => {
    if (sectionKeyToOpen !== 'teams') return `/${spaceId}/settings/${sectionKeyToOpen}`
    const teamSpace = encodeURIComponent(space.name || 'Default')
    return `/${spaceId}/settings/teams?spaces=${teamSpace}`
  }

  return (
    <div className="flex min-h-full bg-[var(--sq-bg-canvas)]">
      <div className="w-[224px] flex-shrink-0">
        <SidebarShell label="Settings navigation">
          <SidebarGroupLabel className="!pt-0">Settings</SidebarGroupLabel>
          {visibleSections.map((section) => (
            <SidebarNavButton
              key={section.key}
              active={section.key === activeSection?.key}
              onClick={() => navigate(buildSectionPath(section.key))}
            >
              {section.label}
            </SidebarNavButton>
          ))}
        </SidebarShell>
      </div>

      <main className="min-w-0 flex-1 p-6 sm:p-8 max-w-[1160px]">
        <Suspense fallback={<PageFallback />}>
          {loadingPermissions ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="text-sm text-slate-600">Loading permissions...</div>
            </div>
          ) : permissionError ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="m-0 text-xl font-semibold text-slate-900">Settings</h2>
              <p className="mt-2 mb-0 text-sm text-slate-600">{permissionError}</p>
            </div>
          ) : visibleSections.length === 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 shadow-sm">
              <h2 className="m-0 text-xl font-semibold text-amber-900">Access denied</h2>
              <p className="mt-2 mb-0 text-sm text-amber-800">You do not have permission to view any Settings section.</p>
            </div>
          ) : activeSection?.key === 'spaces' ? (
            <SpacesSettings
              currentSpaceId={spaceId}
              canView={hasPermission('SpaceView')}
              canCreate={hasPermission('SpaceCreate')}
              canEdit={hasPermission('SpaceEdit')}
              canDelete={hasPermission('SpaceDelete')}
              canManageManagers={hasPermission('TeamView') && hasPermission('TeamEdit') && hasPermission('UserRoleView')}
            />
          ) : activeSection?.key === 'teams' ? (
            <TeamsSettings
              spaceId={spaceId}
              canView={hasPermission('TeamView')}
              canCreate={hasPermission('TeamCreate')}
              canEdit={hasPermission('TeamEdit')}
              canDelete={hasPermission('TeamDelete')}
            />
          ) : activeSection?.key === 'users' ? (
            <UsersSettings
              spaceId={spaceId}
              canView={hasPermission('UserView')}
              canEdit={hasPermission('UserEdit')}
              canResetPassword={permissions.includes('UserEdit')}
            />
          ) : activeSection?.key === 'user-roles' ? (
            <UserRolesSettings
              canView={hasPermission('UserRoleView')}
              canEdit={hasPermission('UserRoleEdit')}
            />
          ) : activeSection?.key === 'api-keys' ? (
            <ApiKeysSettings spaceId={spaceId} canEdit={hasPermission('UserEdit')} />
          ) : activeSection?.key === 'package-storage' ? (
            <PackageStorageSettings />
          ) : activeSection?.key === 'authentication' ? (
            <AuthenticationSettings />
          ) : activeSection?.key === 'ai-agent' ? (
            <AssistantSettings />
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="m-0 text-xl font-semibold text-slate-900">{activeSection?.label}</h2>
              <p className="mt-2 mb-0 text-sm text-slate-600">{activeSection?.description}</p>
            </div>
          )}
        </Suspense>
      </main>
    </div>
  )
}
