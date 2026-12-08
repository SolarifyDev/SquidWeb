import { FormEvent, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { EyeInvisibleOutlined, EyeOutlined, ExclamationCircleFilled } from '@ant-design/icons'
import { login } from 'pages/apis/account'
import { setAuthSession } from 'utils/auth'
import { AntigravityCanvas } from './AntigravityCanvas'

function readRedirect(search: string): string {
  const params = new URLSearchParams(search)
  const redirect = params.get('redirect')
  if (!redirect || !redirect.startsWith('/')) return '/Spaces-1/projects'
  if (redirect.startsWith('/users/sign-in')) return '/Spaces-1/projects'
  return redirect
}

const INPUT_CLASS =
  'w-full h-11 rounded-[11px] border border-black/[0.13] bg-white px-3.5 text-[14px] text-[#18181b] placeholder:text-[#a1a1aa] outline-none transition-all duration-150 hover:border-black/[0.26] focus:border-squid-blue focus:bg-white focus:ring-[3px] focus:ring-squid-blue/15'

const SignInPage = () => {
  const navigate = useNavigate()
  const location = useLocation()

  const [userName, setUserName] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const redirectTo = useMemo(() => readRedirect(location.search), [location.search])

  const canSubmit =
    userName.trim().length > 0 &&
    password.length > 0 &&
    !submitting

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!canSubmit) return

    setSubmitting(true)
    setError(null)
    try {
      const result = await login({
        userName: userName.trim(),
        password,
      })

      setAuthSession(result.accessToken, {
        id: result.userAccount.id,
        userName: result.userAccount.userName,
        displayName: result.userAccount.displayName,
      }, {
        expiresAtUtc: result.expiresAtUtc,
        mustChangePassword: result.mustChangePassword,
      })

      if (result.mustChangePassword) {
        navigate(`/users/change-password?redirect=${encodeURIComponent(redirectTo)}`, { replace: true })
        return
      }

      navigate(redirectTo, { replace: true })
    } catch (err: any) {
      setError(err?.message || 'Sign in failed. Please check your credentials.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="relative min-h-screen w-full flex flex-col items-center justify-center px-5 py-12 overflow-hidden bg-white">
      {/* Interactive 3D Antigravity mouse-following field */}
      <AntigravityCanvas />

      <main className="relative z-10 w-full max-w-[408px] animate-slide-up">
        <div className="rounded-[24px] border border-black/[0.08] bg-white shadow-[0_1px_2px_rgba(24,24,27,0.04),0_28px_68px_-14px_rgba(24,24,27,0.13)] px-8 py-9 sm:px-9 sm:py-10">
          {/* Brand emblem & heading (original squid-logo.png untouched) */}
          <div className="flex flex-col items-center text-center mb-8">
            <div className="h-[54px] w-[54px] rounded-[15px] bg-white border border-black/[0.07] shadow-[0_4px_14px_rgba(24,24,27,0.07),inset_0_1px_0_rgba(255,255,255,0.9)] flex items-center justify-center mb-5">
              <img src="/squid-logo.png" alt="Squid Deploy" width="34" height="34" className="h-[34px] w-[34px] object-contain" />
            </div>
            <h1 className="m-0 text-[24px] font-semibold tracking-[-0.025em] text-[#18181b] leading-tight">
              Sign in to Squid
            </h1>
            <p className="mt-2 mb-0 text-[14px] text-[#71717a]">
              Enter your credentials to access your workspace.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="signin-username" className="mb-1.5 block text-[13px] font-medium text-[#3f3f46]">
                Username
              </label>
              <input
                id="signin-username"
                type="text"
                value={userName}
                onChange={(e) => setUserName(e.target.value)}
                autoComplete="username"
                autoFocus
                className={INPUT_CLASS}
                placeholder="name or username"
              />
            </div>

            <div>
              <label htmlFor="signin-password" className="mb-1.5 block text-[13px] font-medium text-[#3f3f46]">
                Password
              </label>
              <div className="relative">
                <input
                  id="signin-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  className={`${INPUT_CLASS} pr-10`}
                  placeholder="Enter your password"
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-md border-0 bg-transparent text-[#a1a1aa] hover:text-[#18181b] hover:bg-black/[0.04] transition-colors cursor-pointer"
                >
                  {showPassword ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-[11px] border border-rose-200/80 bg-rose-50/90 px-3.5 py-2.5 text-[13px] text-rose-700 animate-fade-in"
              >
                <ExclamationCircleFilled className="mt-0.5 flex-shrink-0 text-rose-500" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={!canSubmit}
              aria-busy={submitting}
              className="sq-btn sq-btn-loud !mt-6 w-full !h-11 !rounded-[11px] !text-[14px] !font-medium"
            >
              {submitting ? <span className="sq-btn-spinner" aria-hidden /> : null}
              {submitting ? 'Signing in…' : 'Continue'}
            </button>
          </form>
        </div>

        <p className="mt-6 mb-0 text-center text-[12px] text-[#71717a]/80 tracking-[0.01em]">
          Squid Deploy · Deployment Automation
        </p>
      </main>
    </div>
  )
}

export default SignInPage
