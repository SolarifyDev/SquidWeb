import React, { useCallback, useState } from 'react'
import type { GenerateKubernetesAgentUpgradeScriptData } from 'pages/apis/machine'
import { StatusChip } from 'components/listPage/ListPage'

interface AgentVersionInfoProps {
  agentVersion: string | null
  upgradeData: GenerateKubernetesAgentUpgradeScriptData | null
  upgradeError: string | null
}

// The Kubernetes agent's version, whether it's current, and the helm command that upgrades it.
export default function AgentVersionInfo({ agentVersion, upgradeData, upgradeError }: AgentVersionInfoProps) {
  const [copied, setCopied] = useState(false)
  const latestVersion = upgradeData?.latestVersion ?? null
  const upgradeAvailable = upgradeData?.needsUpgrade ?? false
  const upgradeCommand = upgradeData?.upgradeScript ?? ''

  const handleCopy = useCallback(() => {
    if (!upgradeCommand) return
    navigator.clipboard.writeText(upgradeCommand).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    })
  }, [upgradeCommand])

  return (
    <div>
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-sm font-medium text-gray-700">Agent Version:</span>
        <span className="text-sm font-mono text-gray-600">{agentVersion ?? 'Unknown'}</span>
        {upgradeAvailable && (
          <StatusChip tone="warning">Update available: {latestVersion}</StatusChip>
        )}
        {agentVersion && latestVersion && !upgradeAvailable && (
          <StatusChip tone="success">Up to date</StatusChip>
        )}
      </div>
      {latestVersion && (
        <div className="flex items-center gap-2 mt-1">
          <span className="text-sm font-medium text-gray-700">Latest Version:</span>
          <span className="text-sm font-mono text-gray-600">{latestVersion}</span>
        </div>
      )}
      {upgradeAvailable && (
        <div className="mt-3 bg-gray-50 border border-gray-200 rounded-md p-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-medium text-gray-500 uppercase tracking-wide">Upgrade Command</span>
            <button type="button" onClick={handleCopy} className="sq-btn sq-btn-quiet sq-btn-sm">{copied ? 'Copied' : 'Copy'}</button>
          </div>
          <pre className="text-xs font-mono text-gray-700 whitespace-pre-wrap break-all m-0 leading-relaxed">
            {upgradeCommand}
          </pre>
        </div>
      )}
      {upgradeError && (
        <div className="mt-2 text-xs text-amber-700">
          Upgrade command unavailable: {upgradeError}
        </div>
      )}
    </div>
  )
}
