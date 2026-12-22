import { useEffect, useRef, useState } from 'react'
import { isStillChanging } from 'pages/project-detail/liveTask'
import { useLiveTask } from 'pages/project-detail/useLiveTask'
import { logLines, publishSteps } from './appsModel'
import { StepRow } from './StepRow'

const LOG_TAIL = 500
const PARAMS = { tail: LOG_TAIL }

/** Who may see the app but not its task sees the steps without their progress. */
const showStepsOnly = () => {}

/** What went wrong stands at the end of the log, so it opens there. */
const showEnd = (log: HTMLDivElement | null) => {
  if (log) log.scrollTop = log.scrollHeight
}

/** The steps of one publish and, on request, its log. `onOver`: the publish has just ended. */
export function PublishProgress({ taskId, onOver }: { taskId: number; onOver: () => void }) {
  const [showLog, setShowLog] = useState(false)
  const { held } = useLiveTask(taskId, PARAMS, null, showStepsOnly)
  const details = held?.details ?? null
  const lines = logLines(details).slice(-LOG_TAIL)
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
