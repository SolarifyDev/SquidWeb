import { useState } from 'react'
import { getServerTaskDetails } from 'pages/apis/serverTask'
import { logLines, publishSteps } from './appsModel'
import { StepRow } from './StepRow'
import { usePolling } from './usePolling'

const POLL_MS = 2_000
const LOG_TAIL = 500

const isOver = (state: string | undefined) => state !== undefined && !['Pending', 'Executing', 'Cancelling', 'Paused'].includes(state)

/** What went wrong stands at the end of the log, so it opens there. */
const showEnd = (log: HTMLDivElement | null) => {
  if (log) log.scrollTop = log.scrollHeight
}

/** The steps of one publish and, on request, its log. */
export function PublishProgress({ taskId }: { taskId: number }) {
  const [showLog, setShowLog] = useState(false)
  const { data: details } = usePolling(() => getServerTaskDetails(taskId, { tail: LOG_TAIL }, { noCache: true, silentLoading: true }), String(taskId), (shown) => (isOver(shown?.task.state) ? null : POLL_MS))
  const lines = logLines(details)

  return (
    <div className="sq-list-card mb-4 px-5 py-3">
      <div aria-live="polite">{publishSteps(details).map((step) => <StepRow key={step.title} {...step} />)}</div>
      <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm -ml-2 mt-2" aria-expanded={showLog} onClick={() => setShowLog(!showLog)}>{showLog ? 'Hide' : 'Show'} technical log</button>
      {showLog ? (
        <div ref={showEnd} className="apps-log" tabIndex={0} role="log" aria-label="Technical log">
          {lines.length === 0 ? 'Nothing yet.' : lines.map((line) => <div key={line.id} data-error={line.error}>{line.text}</div>)}
        </div>
      ) : null}
    </div>
  )
}
