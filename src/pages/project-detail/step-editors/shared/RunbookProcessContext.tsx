import { createContext, useContext, type ReactNode } from 'react'
import {
  DEPLOYMENT_PROCESS_CAPABILITIES,
  RUNBOOK_PROCESS_CAPABILITIES,
  type ProcessCapabilities,
} from './ProcessCapabilities'

export interface RunbookProcessContextValue {
  runbookId: number
  projectId: number
  processId: number
  runbookName: string
  spaceId?: number
  capabilities?: ProcessCapabilities
}

const RunbookProcessContext = createContext<RunbookProcessContextValue | null>(null)

export function RunbookProcessContextProvider({
  value,
  children,
}: {
  value: RunbookProcessContextValue | null | undefined
  children: ReactNode
}) {
  return (
    <RunbookProcessContext.Provider value={value ?? null}>
      {children}
    </RunbookProcessContext.Provider>
  )
}

export function useRunbookProcessContext() {
  return useContext(RunbookProcessContext)
}

export function useProcessCapabilities(): ProcessCapabilities {
  const runbookContext = useRunbookProcessContext()
  return runbookContext ? (runbookContext.capabilities ?? RUNBOOK_PROCESS_CAPABILITIES) : DEPLOYMENT_PROCESS_CAPABILITIES
}
