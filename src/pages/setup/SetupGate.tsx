import { Suspense, lazy, type ReactNode, useCallback, useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import squidLogo from 'assets/squid-logo.webp'
import { getSetupStatus, type SetupStatus } from './api'

const SetupWizard = lazy(() => import('./SetupWizard'))

export const SETUP_PATH = '/setup'
export const SIGN_IN_PATH = '/users/sign-in'

type GateState = { kind: 'loading' } | { kind: 'normal' } | { kind: 'setup'; status: SetupStatus }

const STATUS_ATTEMPTS = 2
export const SETUP_DONE_KEY = 'squid:setupDone:v1'

/** This browser has already heard from the server that setup is done, so the app need not wait to hear it again. */
function knowsSetupIsDone(): boolean {
  try {
    return window.localStorage.getItem(SETUP_DONE_KEY) === '1'
  } catch {
    return false
  }
}

function rememberSetup(done: boolean) {
  try {
    if (done) window.localStorage.setItem(SETUP_DONE_KEY, '1')
    else window.localStorage.removeItem(SETUP_DONE_KEY)
  } catch {
    // Storage is blocked: every load asks and waits.
  }
}

async function fetchStatusWithRetry(): Promise<SetupStatus> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await getSetupStatus()
    } catch (error) {
      if (attempt >= STATUS_ATTEMPTS) throw error
    }
  }
}

// A server that predates the setup endpoint (404), cannot be reached, or answers with anything but
// the setup contract (an HTML page, an enveloped body) must not block the app: only an explicit
// `required: true` means "run the wizard".
async function loadGateState(): Promise<GateState> {
  try {
    const status = await fetchStatusWithRetry()
    if (typeof status?.required === 'boolean') rememberSetup(!status.required)

    return status?.required === true ? { kind: 'setup', status } : { kind: 'normal' }
  } catch {
    return { kind: 'normal' }
  }
}

const SetupSplash = () => (
  <div className="min-h-screen w-full flex flex-col items-center justify-center gap-4 bg-[var(--sq-bg-canvas,#f6f6f4)]">
    <div className="h-11 w-11 rounded-[12px] bg-white border border-black/[0.07] shadow-[0_2px_8px_rgba(24,24,27,0.06)] flex items-center justify-center">
      <img src={squidLogo} alt="" width="24" height="24" className="h-6 w-6 object-contain" />
    </div>
    <span className="sq-btn-spinner text-squid-blue" role="status" aria-label="Loading" />
  </div>
)

/** Decides, before any auth redirect, whether this server still needs first-run setup. */
const SetupGate = ({ children }: { children: ReactNode }) => {
  const location = useLocation()
  const navigate = useNavigate()
  const isSetupPath = location.pathname === SETUP_PATH
  const [state, setState] = useState<GateState>(() => ({ kind: !isSetupPath && knowsSetupIsDone() ? 'normal' : 'loading' }))

  useEffect(() => {
    let cancelled = false
    loadGateState().then((next) => {
      if (!cancelled) setState(next)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const handleSetupFinished = useCallback(() => {
    setState({ kind: 'normal' })
    navigate(SIGN_IN_PATH, { replace: true })
  }, [navigate])

  if (state.kind === 'loading') return <SetupSplash />

  if (state.kind === 'setup') {
    if (!isSetupPath) return <Navigate to={`${SETUP_PATH}${location.search}`} replace />
    return (
      <Suspense fallback={<SetupSplash />}>
        <SetupWizard status={state.status} onFinished={handleSetupFinished} />
      </Suspense>
    )
  }

  if (isSetupPath) return <Navigate to={SIGN_IN_PATH} replace />

  return <>{children}</>
}

export default SetupGate
