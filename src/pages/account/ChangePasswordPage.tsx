import { FormEvent, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ExclamationCircleFilled } from '@ant-design/icons'
import { changePassword } from 'pages/apis/account'
import { clearMustChangePasswordRequirement, getAuthUser } from 'utils/auth'

function readRedirect(search: string) {
  const params = new URLSearchParams(search)
  const redirect = params.get('redirect')
  if (!redirect || !redirect.startsWith('/')) return '/Spaces-1/projects'
  if (redirect.startsWith('/users/sign-in')) return '/Spaces-1/projects'
  if (redirect.startsWith('/users/change-password')) return '/Spaces-1/projects'
  return redirect
}

const INPUT_CLASS =
  'w-full h-11 rounded-[10px] border border-slate-900/[0.14] bg-white px-3.5 text-[14px] text-slate-900 placeholder:text-slate-400 outline-none transition-all duration-150 hover:border-slate-900/[0.26] focus:border-squid-blue focus:ring-[3px] focus:ring-squid-blue/15'

export default function ChangePasswordPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const authUser = getAuthUser()
  const redirectTo = useMemo(() => readRedirect(location.search), [location.search])

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const canSubmit =
    currentPassword.length > 0 &&
    newPassword.trim().length >= 6 &&
    confirmPassword.length > 0 &&
    !submitting

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!authUser?.id) {
      setError('Current user is unavailable. Please sign in again.')
      return
    }
    if (!canSubmit) return
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    try {
      setSubmitting(true)
      setError(null)
      await changePassword({
        userId: authUser.id,
        currentPassword,
        newPassword,
      })
      clearMustChangePasswordRequirement()
      navigate(redirectTo, { replace: true })
    } catch (err: any) {
      setError(err?.message || 'Failed to change password')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="min-h-screen w-full flex items-center justify-center px-5 py-12"
      style={{
        background:
          'radial-gradient(ellipse 80% 55% at 50% -10%, rgba(0, 113, 227, 0.08) 0%, rgba(247, 248, 250, 0) 70%), linear-gradient(180deg, #f8f9fb 0%, #f1f3f6 100%)',
      }}
    >
      <div className="w-full max-w-[440px] rounded-[22px] border border-slate-900/[0.07] bg-white/95 backdrop-blur-xl shadow-[0_1px_2px_rgba(15,23,42,0.04),0_24px_60px_-14px_rgba(15,23,42,0.12)] px-8 py-9 animate-slide-up">
        <div className="mb-7">
          <div className="text-[11px] uppercase tracking-[0.1em] text-squid-blue font-semibold">Security</div>
          <h1 className="m-0 mt-1.5 text-[24px] font-semibold tracking-[-0.025em] text-slate-900">Change your password</h1>
          <p className="mt-2 mb-0 text-[14px] text-slate-500">
            Update your password before continuing into Squid.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="cp-current" className="mb-1.5 block text-[13px] font-medium text-slate-700">Current password</label>
            <input
              id="cp-current"
              type="password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              autoComplete="current-password"
              autoFocus
              className={INPUT_CLASS}
              placeholder="Enter current password"
            />
          </div>

          <div>
            <label htmlFor="cp-new" className="mb-1.5 block text-[13px] font-medium text-slate-700">New password</label>
            <input
              id="cp-new"
              type="password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              autoComplete="new-password"
              className={INPUT_CLASS}
              placeholder="At least 6 characters"
            />
          </div>

          <div>
            <label htmlFor="cp-confirm" className="mb-1.5 block text-[13px] font-medium text-slate-700">Confirm new password</label>
            <input
              id="cp-confirm"
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              autoComplete="new-password"
              className={INPUT_CLASS}
              placeholder="Re-enter new password"
            />
          </div>

          {error && (
            <div role="alert" className="flex items-start gap-2.5 rounded-[10px] border border-rose-200/80 bg-rose-50/80 px-3.5 py-2.5 text-[13px] text-rose-700">
              <ExclamationCircleFilled className="mt-0.5 flex-shrink-0 text-rose-500" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={!canSubmit}
            aria-busy={submitting}
            className="sq-btn sq-btn-primary !mt-6 w-full !h-11 !rounded-[10px] !text-[14px]"
          >
            {submitting ? <span className="sq-btn-spinner" aria-hidden /> : null}
            {submitting ? 'Updating…' : 'Update password'}
          </button>
        </form>
      </div>
    </div>
  )
}
