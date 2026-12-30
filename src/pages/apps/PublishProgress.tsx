import { useEffect, useMemo, useRef, useState } from 'react'
import type { ServerTaskDetailsDto } from 'pages/apis/serverTask'
import { isStillChanging } from 'pages/project-detail/liveTask'
import { useLiveTask } from 'pages/project-detail/useLiveTask'
import { logLines, publishSteps, type PublishStep } from './appsModel'
import { StepRow } from './StepRow'

const LOG_TAIL = 500
const PARAMS = { tail: LOG_TAIL }
const MANNER = { keepsOnlyTail: true }

/** Who may see the app but not its task sees the steps without their progress. */
const showStepsOnly = () => {}

/** What went wrong stands at the end of the log, so it opens there. */
const showEnd = (log: HTMLDivElement | null) => {
  if (log) log.scrollTop = log.scrollHeight
}

/** Drawn only while it is open: putting the lines in order at every event is work nobody sees otherwise. */
function TechnicalLog({ details }: { details: ServerTaskDetailsDto | null }) {
  const lines = useMemo(() => logLines(details).slice(-LOG_TAIL), [details])

  return (
    <div ref={showEnd} className="apps-log" tabIndex={0} role="log" aria-label="Technical log">
      {lines.length === 0 ? 'Nothing yet.' : lines.map((line) => <div key={line.id} data-error={line.error}>{line.text}</div>)}
    </div>
  )
}

/** The steps of one publish and, on request, its log. `before`: what came before its task. `onOver`: the publish has just ended. */
export function PublishProgress({ taskId, before = [], onOver }: { taskId: number; before?: PublishStep[]; onOver: () => void }) {
  const [showLog, setShowLog] = useState(false)
  const { held } = useLiveTask(taskId, PARAMS, null, showStepsOnly, MANNER)
  const details = held?.details ?? null
  const isGoingOn = details !== null && isStillChanging(details.task)
  const wasGoingOn = useRef(false)
  const tell = useRef(onOver)
  tell.current = onOver

  useEffect(() => {
    if (wasGoingOn.current && !isGoingOn) tell.current()
    wasGoingOn.current = isGoingOn
  }, [isGoingOn])

  return (
    <div className="sq-list-card mb-4 px-5 py-3">
      <div aria-live="polite">{[...before, ...publishSteps(details)].map((step) => <StepRow key={step.title} {...step} />)}</div>
      <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm -ml-2 mt-2" aria-expanded={showLog} onClick={() => setShowLog(!showLog)}>{showLog ? 'Hide' : 'Show'} technical log</button>
      {showLog ? <TechnicalLog details={details} /> : null}
    </div>
  )
}
