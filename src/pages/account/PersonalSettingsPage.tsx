import { useEffect, useMemo, useState } from 'react'
import { Button, Dropdown, Input, Modal, Spin, message } from 'antd'
import type { MenuProps } from 'antd'
import { MoreOutlined } from '@ant-design/icons'
import { useLocation, useNavigate } from 'react-router-dom'
import { changePassword, getCurrentUser, type CurrentUserDto } from 'pages/apis/account'
import { MY_API_KEYS } from 'pages/apis/apiKey'
import { ApiKeyList } from 'components/apiKeys/ApiKeyList'
import { SettingsDetailPanel as DetailPanel } from 'pages/settings/components/DetailFormTemplate'
import { SidebarGroupLabel, SidebarNavButton, SidebarShell } from 'components/ui/SidebarNav'
import { clearMustChangePasswordRequirement, getAuthUser } from 'utils/auth'
import { MyComputerSection } from './myComputer/MyComputerSection'

type AccountSectionKey = 'profile' | 'logins' | 'api-keys' | 'my-computer' | 'recent-activity'
type ProfileCardKey = 'displayName' | 'emailAddress'
type LoginCardKey = 'ldap'

interface PasswordFormState {
  currentPassword: string
  newPassword: string
  confirmPassword: string
}

const ACCOUNT_SECTIONS: Array<{ key: AccountSectionKey; label: string }> = [
  { key: 'profile', label: 'My Profile' },
  { key: 'logins', label: 'My Logins' },
  { key: 'api-keys', label: 'My API Keys' },
  { key: 'my-computer', label: 'My Computer' },
  { key: 'recent-activity', label: 'My Recent Activity' },
]

const EMPTY_PASSWORD_FORM: PasswordFormState = {
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
}

const INITIAL_PROFILE_CARDS: Record<ProfileCardKey, boolean> = {
  displayName: false,
  emailAddress: false,
}

const INITIAL_LOGIN_CARDS: Record<LoginCardKey, boolean> = {
  ldap: false,
}

function readSection(search: string): AccountSectionKey {
  const params = new URLSearchParams(search)
  const value = params.get('tab')
  return ACCOUNT_SECTIONS.some((section) => section.key === value)
    ? (value as AccountSectionKey)
    : 'profile'
}

export default function PersonalSettingsPage() {
  const authUser = getAuthUser()
  const location = useLocation()
  const navigate = useNavigate()
  const activeSection = useMemo(() => readSection(location.search), [location.search])

  const [loading, setLoading] = useState(true)
  const [currentUser, setCurrentUser] = useState<CurrentUserDto | null>(null)
  const [passwordForm, setPasswordForm] = useState<PasswordFormState>(EMPTY_PASSWORD_FORM)
  const [passwordDialogOpen, setPasswordDialogOpen] = useState(false)
  const [savingPassword, setSavingPassword] = useState(false)
  const [profileCards, setProfileCards] = useState<Record<ProfileCardKey, boolean>>(INITIAL_PROFILE_CARDS)
  const [loginCards, setLoginCards] = useState<Record<LoginCardKey, boolean>>(INITIAL_LOGIN_CARDS)

  const profileName = useMemo(
    () => currentUser?.displayName || authUser?.displayName || authUser?.userName || 'My Profile',
    [authUser?.displayName, authUser?.userName, currentUser?.displayName],
  )
  const emailAddress = currentUser?.emailAddress?.trim() || ''
  const userName = currentUser?.userName || authUser?.userName || '-'
  const avatarInitial = profileName.trim().charAt(0).toUpperCase() || 'U'
  const allProfileCardsExpanded = Object.values(profileCards).every(Boolean)
  const allLoginCardsExpanded = Object.values(loginCards).every(Boolean)

  const loadData = async () => {
    try {
      setLoading(true)
      setCurrentUser(await getCurrentUser())
    } catch (error: any) {
      message.error(error?.message || 'Failed to load your profile.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadData()
  }, [])

  const openSection = (section: AccountSectionKey) => {
    const params = new URLSearchParams(location.search)
    if (section === 'profile') params.delete('tab')
    else params.set('tab', section)
    const nextSearch = params.toString()
    navigate(`/users/me${nextSearch ? `?${nextSearch}` : ''}`)
  }

  const toggleProfileCard = (card: ProfileCardKey) => {
    setProfileCards((previous) => ({ ...previous, [card]: !previous[card] }))
  }

  const toggleAllProfileCards = () => {
    const nextValue = !allProfileCardsExpanded
    setProfileCards({
      displayName: nextValue,
      emailAddress: nextValue,
    })
  }

  const toggleLoginCard = (card: LoginCardKey) => {
    setLoginCards((previous) => ({ ...previous, [card]: !previous[card] }))
  }

  const toggleAllLoginCards = () => {
    const nextValue = !allLoginCardsExpanded
    setLoginCards({
      ldap: nextValue,
    })
  }

  const openPasswordDialog = () => {
    setPasswordDialogOpen(true)
  }

  const closePasswordDialog = () => {
    if (savingPassword) return
    setPasswordDialogOpen(false)
    setPasswordForm(EMPTY_PASSWORD_FORM)
  }

  const handleChangePassword = async () => {
    const currentPassword = passwordForm.currentPassword.trim()
    const newPassword = passwordForm.newPassword.trim()
    const confirmPassword = passwordForm.confirmPassword.trim()
    const userId = currentUser?.id ?? authUser?.id

    if (!userId) {
      message.error('Current user is unavailable.')
      return
    }
    if (!currentPassword) {
      message.warning('Current password is required.')
      return
    }
    if (!newPassword) {
      message.warning('New password is required.')
      return
    }
    if (newPassword.length < 6) {
      message.warning('New password must be at least 6 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      message.warning('Passwords do not match.')
      return
    }

    try {
      setSavingPassword(true)
      await changePassword({ userId, currentPassword, newPassword })
      clearMustChangePasswordRequirement()
      setPasswordDialogOpen(false)
      setPasswordForm(EMPTY_PASSWORD_FORM)
      message.success('Password updated.')
    } catch (error: any) {
      message.error(error?.message || 'Failed to change password.')
    } finally {
      setSavingPassword(false)
    }
  }

  const headerMenuItems: MenuProps['items'] = [
    { key: 'refresh', label: 'Refresh' },
  ]

  const handleHeaderMenuClick: MenuProps['onClick'] = ({ key }) => {
    if (key === 'refresh') void loadData()
  }

  const renderProfileSection = () => (
    <>
      <div className="mb-4 flex justify-end">
        <button
          type="button"
          onClick={toggleAllProfileCards}
          className="border-0 bg-transparent px-0 text-xs font-semibold tracking-[0.12em] text-squid-blue cursor-pointer"
        >
          {allProfileCardsExpanded ? 'COLLAPSE ALL' : 'EXPAND ALL'}
        </button>
      </div>

      <div className="space-y-4">
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm px-6 py-5">
          <div className="grid items-start gap-4" style={{ gridTemplateColumns: '260px 1fr' }}>
            <div className="text-base font-bold text-slate-900">Profile Picture</div>
            <div className="flex items-center gap-3 text-sm text-slate-600">
              <div className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-sm font-semibold text-slate-700 shadow-sm">
                {avatarInitial}
              </div>
              <span>
                Your profile avatar is generated from your display name.
              </span>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          <DetailPanel
            title="Display Name"
            subtitle={profileName}
            subtitlePlaceholder={!profileName}
            isOpen={profileCards.displayName}
            onToggle={() => toggleProfileCard('displayName')}
            hasBorder={false}
          >
            <div className="space-y-3 max-w-[560px]">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700">Display Name</label>
                <Input value={profileName} readOnly />
              </div>
              <div className="text-xs text-slate-500">
                Profile editing is not available in this portal yet.
              </div>
            </div>
          </DetailPanel>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          <DetailPanel
            title="Email Address"
            subtitle={emailAddress || 'No email address set'}
            subtitlePlaceholder={!emailAddress}
            isOpen={profileCards.emailAddress}
            onToggle={() => toggleProfileCard('emailAddress')}
            hasBorder={false}
          >
            <div className="space-y-3 max-w-[560px]">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700">Email Address</label>
                <Input value={emailAddress} readOnly placeholder="No email address set" />
              </div>
              <div className="text-xs text-slate-500">
                Email address is read-only here and comes from your account record.
              </div>
            </div>
          </DetailPanel>
        </div>
      </div>
    </>
  )

  const renderLoginsSection = () => (
    <>
      <div className="mb-4 flex justify-end">
        <button
          type="button"
          onClick={toggleAllLoginCards}
          className="border-0 bg-transparent px-0 text-xs font-semibold tracking-[0.12em] text-squid-blue cursor-pointer"
        >
          {allLoginCardsExpanded ? 'COLLAPSE ALL' : 'EXPAND ALL'}
        </button>
      </div>

      <div className="space-y-4">
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          <DetailPanel
            title="LDAP"
            subtitle="No logins are associated"
            subtitlePlaceholder
            isOpen={loginCards.ldap}
            onToggle={() => toggleLoginCard('ldap')}
            hasBorder={false}
          >
            <div className="space-y-3 max-w-[560px]">
              <div className="text-sm text-slate-600">
                No LDAP logins are currently associated with this account.
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500">
                Username: {userName}
              </div>
            </div>
          </DetailPanel>
        </div>
      </div>
    </>
  )

  const renderApiKeysSection = () => (
    <div className="rounded-[14px] border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] shadow-card overflow-hidden">
      <div className="border-b border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)]/60 px-6 py-4 text-[13.5px] leading-6 text-[var(--sq-text-secondary)]">
        You can use an API key to connect automated tools to Squid, in place of a username and password. API keys are useful because they avoid the need to record
        your personal password in configuration files and scripts. A unique API key can be created for each use,
        and then individually revoked when no longer needed.
      </div>

      <div className="px-6 py-5">
        <ApiKeyList source={MY_API_KEYS} canCreate canDelete emptyText="No API keys created yet." />
      </div>
    </div>
  )

  const showHeaderMenu = activeSection !== 'api-keys' && activeSection !== 'my-computer'

  const renderHeaderActions = () => {
    if (activeSection === 'profile') {
      return (
        <>
          <button type="button" className="sq-btn sq-btn-primary" onClick={openPasswordDialog}>
            Change password
          </button>
          <Dropdown menu={{ items: headerMenuItems, onClick: handleHeaderMenuClick }} trigger={['click']} placement="bottomRight">
            <button type="button" className="sq-btn sq-btn-icon" aria-label="Overflow Menu Button">
              <MoreOutlined style={{ fontSize: 16 }} />
            </button>
          </Dropdown>
        </>
      )
    }

    if (showHeaderMenu) {
      return (
        <Dropdown menu={{ items: headerMenuItems, onClick: handleHeaderMenuClick }} trigger={['click']} placement="bottomRight">
          <button type="button" className="sq-btn sq-btn-icon" aria-label="Overflow Menu Button">
            <MoreOutlined style={{ fontSize: 16 }} />
          </button>
        </Dropdown>
      )
    }

    return null
  }

  const renderRecentActivitySection = () => (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm px-6 py-5">
      <div className="text-base font-bold text-slate-900">Recent Activity</div>
      <div className="mt-1 text-sm text-slate-500">Recent activity is not available in this portal yet.</div>
      <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-500">
        When personal activity events are exposed by the backend, they will appear here.
      </div>
    </div>
  )

  const pageTitle = ACCOUNT_SECTIONS.find((section) => section.key === activeSection)?.label || 'My Profile'

  return (
    <div className="min-h-full bg-[var(--sq-bg-canvas)]">
      <div className="flex min-h-[calc(100vh-56px)]">
        <div className="w-[224px] flex-shrink-0">
          <SidebarShell label="Account navigation">
            <SidebarGroupLabel className="!pt-0">Account</SidebarGroupLabel>
            {ACCOUNT_SECTIONS.map((section) => (
              <SidebarNavButton
                key={section.key}
                active={section.key === activeSection}
                onClick={() => openSection(section.key)}
              >
                {section.label}
              </SidebarNavButton>
            ))}
          </SidebarShell>
        </div>

        <main className="min-w-0 flex-1 p-6 sm:p-8 max-w-[1040px]">
          {loading ? (
            <div className="rounded-[14px] border border-slate-900/[0.065] bg-white p-10 shadow-card flex items-center justify-center">
              <Spin />
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-1">
                <div>
                  <h1 className="m-0 text-[24px] leading-tight font-semibold tracking-[-0.025em] text-slate-900">{pageTitle}</h1>
                  <p className="mt-1.5 mb-0 text-[13.5px] text-slate-500">
                    {activeSection === 'profile'
                      ? 'Review your account details and profile information.'
                      : activeSection === 'logins'
                        ? 'Manage how you sign in to Squid.'
                        : activeSection === 'api-keys'
                          ? 'Create and revoke personal API keys.'
                          : activeSection === 'my-computer'
                            ? 'Connect your own computer so the AI tool on it can answer your Squid assistant.'
                            : 'Review the recent activity available for your account.'}
                  </p>
                </div>

                <div className="flex items-center gap-2">{renderHeaderActions()}</div>
              </div>

              {activeSection === 'profile'
                ? renderProfileSection()
                : activeSection === 'logins'
                  ? renderLoginsSection()
                  : activeSection === 'api-keys'
                    ? renderApiKeysSection()
                    : activeSection === 'my-computer'
                      ? <MyComputerSection />
                      : renderRecentActivitySection()}
            </div>
          )}
        </main>
      </div>

      <Modal
        open={passwordDialogOpen}
        title="Change Your Password"
        onCancel={closePasswordDialog}
        footer={[
          <Button key="cancel" onClick={closePasswordDialog} disabled={savingPassword}>
            Cancel
          </Button>,
          <Button key="save" type="primary" onClick={() => void handleChangePassword()} loading={savingPassword}>
            Save
          </Button>,
        ]}
      >
        <div className="space-y-4 pt-2">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">Current password</label>
            <Input.Password
              value={passwordForm.currentPassword}
              onChange={(event) => setPasswordForm((previous) => ({ ...previous, currentPassword: event.target.value }))}
              autoComplete="current-password"
              placeholder="Enter current password"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">New password</label>
            <Input.Password
              value={passwordForm.newPassword}
              onChange={(event) => setPasswordForm((previous) => ({ ...previous, newPassword: event.target.value }))}
              autoComplete="new-password"
              placeholder="At least 6 characters"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">Confirm new password</label>
            <Input.Password
              value={passwordForm.confirmPassword}
              onChange={(event) => setPasswordForm((previous) => ({ ...previous, confirmPassword: event.target.value }))}
              autoComplete="new-password"
              placeholder="Re-enter new password"
            />
          </div>
        </div>
      </Modal>
    </div>
  )
}
