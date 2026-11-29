import React, { useCallback, useEffect, useRef, useState } from 'react'

export type DeployOutcome = 'navigated' | 'stayed'

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

export const DEPLOY_SHORTCUT_LABEL = IS_MAC ? '⌘↵' : 'Ctrl+↵'

// The waiting state holds until the page navigates away; a ref guards against a second submit landing before React re-renders.
export function useDeploySubmit(deploy: () => Promise<DeployOutcome>) {
  const inFlight = useRef(false)
  const [deploying, setDeploying] = useState(false)

  const submit = useCallback(async () => {
    if (inFlight.current) return

    inFlight.current = true
    setDeploying(true)

    const outcome = await deploy().catch((): DeployOutcome => 'stayed')
    if (outcome === 'navigated') return

    inFlight.current = false
    setDeploying(false)
  }, [deploy])

  return { deploying, submit }
}

function isDeployShortcut(event: KeyboardEvent): boolean {
  return event.key === 'Enter' && (event.metaKey || event.ctrlKey)
}

export function useDeployShortcut(enabled: boolean, onDeploy: () => void) {
  useEffect(() => {
    if (!enabled) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isDeployShortcut(event)) return

      event.preventDefault()
      onDeploy()
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [enabled, onDeploy])
}

interface DeployButtonProps {
  deploying: boolean
  disabledReason: string | null
  onDeploy: () => void
}

export function DeployButton({ deploying, disabledReason, onDeploy }: DeployButtonProps) {
  const title = deploying ? undefined : disabledReason ?? `Deploy (${DEPLOY_SHORTCUT_LABEL})`

  return (
    <span title={title} className="inline-flex">
      <button type="button" className="sq-btn sq-btn-primary min-w-[96px]" disabled={deploying || disabledReason != null} aria-busy={deploying || undefined} onClick={onDeploy}>
        {deploying && <span className="sq-btn-spinner" aria-hidden />}
        {deploying ? 'Deploying…' : 'Deploy'}
      </button>
    </span>
  )
}
