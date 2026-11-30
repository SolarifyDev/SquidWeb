import React, { useState } from 'react'
import { Alert, Button } from 'antd'
import type { ConnectionTestResult } from 'pages/apis/connectionTest'

export const NOT_VERIFIABLE_EXPLANATION = 'This account type can only be verified through the targets that use it.'

function RawOutput({ output }: { output: string }) {
  const [open, setOpen] = useState(false)

  if (!output.trim()) return null

  return (
    <div className="mt-2">
      <Button type="link" size="small" className="!p-0" onClick={() => setOpen((prev) => !prev)}>
        {open ? 'Hide raw output' : 'Show raw output'}
      </Button>
      {open && (
        <pre className="mt-1 max-h-72 overflow-auto rounded bg-gray-900 text-gray-100 text-xs p-3 whitespace-pre-wrap break-words" data-testid="connection-test-output">
          {output}
        </pre>
      )}
    </div>
  )
}

/** A failure told cause first, in plain language, with the raw output folded away beneath it. */
export function ConnectionFailure({ title, cause, output }: { title: string; cause: string; output?: string | null }) {
  return (
    <Alert
      type="error"
      showIcon
      message={title}
      description={(
        <div>
          <div className="whitespace-pre-wrap break-words">{cause || 'The connection failed without a reason.'}</div>
          <RawOutput output={output ?? ''} />
        </div>
      )}
    />
  )
}

/**
 * The outcome of a "Test connection": success with who the server authenticated as, the cause of a failure, or — for an
 * account type that cannot be checked on its own — why, with an optional action to test the targets that use it.
 */
export function ConnectionTestResultView({ result, notVerifiableAction }: { result: ConnectionTestResult; notVerifiableAction?: React.ReactNode }) {
  if (!result.verifiable) {
    return (
      <Alert
        type="info"
        showIcon
        message="Can't be tested on its own"
        description={(
          <div>
            <div>{NOT_VERIFIABLE_EXPLANATION}</div>
            {notVerifiableAction && <div className="mt-2">{notVerifiableAction}</div>}
          </div>
        )}
      />
    )
  }

  if (!result.successful) return <ConnectionFailure title="Connection failed" cause={result.cause ?? ''} output={result.output} />

  return (
    <Alert
      type="success"
      showIcon
      message="Connected"
      description={(
        <div>
          {result.identity ? <div>Authenticated as <code className="break-all">{result.identity}</code></div> : result.cause && <div>{result.cause}</div>}
          <RawOutput output={result.output ?? ''} />
        </div>
      )}
    />
  )
}

/** Per-target results of testing an account through every target that uses it. */
export function TargetTestResultList({ results }: { results: { machineId: number; machineName: string; result: ConnectionTestResult }[] }) {
  if (results.length === 0) return <div className="text-sm text-gray-500">No deployment target uses this account yet, so there is nothing to test it through.</div>

  return (
    <ul className="list-none p-0 m-0 space-y-3" aria-label="Target test results">
      {results.map((item) => (
        <li key={item.machineId}>
          <div className="text-sm font-medium text-gray-800 mb-1">{item.machineName}</div>
          <ConnectionTestResultView result={item.result} />
        </li>
      ))}
    </ul>
  )
}
