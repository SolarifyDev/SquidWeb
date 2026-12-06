import { Suspense, lazy, type ReactNode, useCallback, useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Spin } from 'antd'
import { getSetupStatus, type SetupStatus } from './api'

const SetupWizard = lazy(() => import('./SetupWizard'))

export const SETUP_PATH = '/setup'
export const SIGN_IN_PATH = '/users/sign-in'

type GateState = { kind: 'loading' } | { kind: 'normal' } | { kind: 'setup'; status: SetupStatus }

const STATUS_ATTEMPTS = 2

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
    return status?.required === true ? { kind: 'setup', status } : { kind: 'normal' }
  } catch {
    return { kind: 'normal' }
  }
}

const SetupSplash = () => (
  <div className="min-h-screen w-full flex flex-col items-center justify-center gap-4 bg-[var(--sq-bg-canvas,#f6f6f4)]">
    <div className="h-11 w-11 rounded-[12px] bg-white border border-black/[0.07] shadow-[0_2px_8px_rgba(24,24,27,0.06)] flex items-center justify-center">
      <img src="/squid-logo.png" alt="" width="24" height="24" className="h-6 w-6 object-contain" />
    </div>
    <Spin size="small" />
  </div>
)

/** Decides, before any auth redirect, whether this server still needs first-run setup. */
const SetupGate = ({ children }: { children: ReactNode }) => {
  const location = useLocation()
  const navigate = useNavigate()
  const [state, setState] = useState<GateState>({ kind: 'loading' })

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

  const isSetupPath = location.pathname === SETUP_PATH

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
