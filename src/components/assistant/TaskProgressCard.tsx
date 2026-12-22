import { useEffect, useMemo, useRef, useState } from 'react'
import { DeploymentStatusIcon } from 'components/deployments/DeploymentStatusIcon'
import type { ServerTaskActivityNodeDto, ServerTaskLogElementDto } from 'pages/apis/serverTask'
import { earliestStart, elapsedSeconds, finalizeNodeStatusForCompletedTask, formatElapsed, formatStepDisplayName, isTaskActive, nodeTone, normalizeNodeStatus, stepClock, summaryNodesOf, taskHeadline, taskTone } from 'pages/project-detail/deploymentTaskModel'
import { TaskAnnouncer, useNow } from 'pages/project-detail/deploymentTaskView'
import { isOver } from 'pages/project-detail/liveTask'
import { useLiveTask } from 'pages/project-detail/useLiveTask'
import { useIsInView } from './useIsInView'
import { useStreamSlot } from './useStreamSlot'

/** More than these would push the answer out of sight; the ones before are counted. */
const SHOWN_STEPS = 4
const PARAMS = { tail: 1 }
/** A task that is gone, or that this person may not read, leaves the conversation as it is, without a card. */
const leaveWithoutCard = () => {}

function newestLine(nodes: ServerTaskActivityNodeDto[]): ServerTaskLogElementDto | null {
  return nodes.reduce<ServerTaskLogElementDto | null>((newest, node) => {
    const own = [node.logElements?.at(-1) ?? null, newestLine(node.children ?? [])]

    return own.reduce((last, line) => (line && line.sequenceNumber > (last?.sequenceNumber ?? 0) ? line : last), newest)
  }, null)
}

/** A task the assistant waits for, live. The page follows it itself with the person's own sign-in, so it costs the model nothing. It does so only while the card can be seen, and leaves most streams to the page. */
export default function TaskProgressCard({ taskId, onGrow }: { taskId: number; onGrow?: () => void }) {
  const place = useRef<HTMLDivElement>(null)
  const isInView = useIsInView(place)
  const [isGoingOn, setIsGoingOn] = useState(false)
  const hasStream = useStreamSlot(isInView && isGoingOn)
  const { held } = useLiveTask(taskId, PARAMS, null, leaveWithoutCard, { pace: !isInView ? 'rest' : hasStream ? 'stream' : 'ask', isAside: true, keepsOnlyTail: true })
  const task = held?.details.task
  const active = task != null && !task.isImported && isTaskActive(task.state)
  const now = useNow(active && isInView)
  const roots = held?.details.activityLogs
  const line = useMemo(() => newestLine(roots ?? []), [roots])

  const stepNodes = summaryNodesOf(roots ?? []).filter((node) => node.parentId != null)

  const isShown = task != null
  const hasLine = active && line != null

  useEffect(() => setIsGoingOn(held != null && !isOver(held.details)), [held])
  useEffect(() => onGrow?.(), [onGrow, isShown, hasLine, stepNodes.length])

  // Even without a card, its place has to be seen for the task to be read; it takes no room.
  if (!task || !roots) return <div ref={place} className="-mt-2.5" />

  const tone = taskTone(task.state, Boolean(task.hasPendingInterruptions))
  const steps = stepNodes.map((node) => ({ node, status: finalizeNodeStatusForCompletedTask(normalizeNodeStatus(node.status), task.state), name: formatStepDisplayName(node.name, node.sortOrder) }))
  const elapsed = elapsedSeconds(earliestStart(task.startTime, roots[0]?.startedAt), active ? null : task.completedTime, now)
  const earlier = steps.length - SHOWN_STEPS

  return (
    <div ref={place}>
      <section className="sq-asst-task-card" data-testid="task-card" data-tone={tone} aria-label={task.name}>
        <div aria-live="off">
          <div className="flex items-center gap-2">
            <DeploymentStatusIcon tone={tone} size={16} />
            <span className="min-w-0 flex-1 truncate font-medium text-[var(--sq-text-primary)]" title={task.name}>{task.name}</span>
            <span className="flex-shrink-0 text-xs tabular-nums text-[var(--sq-text-tertiary)]">{taskHeadline(tone, task.state)}{elapsed == null ? '' : ` · ${formatElapsed(elapsed)}`}</span>
          </div>
          {steps.length > 0 ? (
            <ol className="m-0 mt-2 list-none space-y-1 p-0">
              {earlier > 0 ? <li className="pl-[23px] text-xs text-[var(--sq-text-tertiary)]">{earlier} earlier {earlier === 1 ? 'step' : 'steps'}</li> : null}
              {steps.slice(-SHOWN_STEPS).map(({ node, status, name }) => {
                const seconds = elapsedSeconds(node.startedAt, status === 'Running' ? null : node.endedAt, stepClock(active, task.completedTime, now))

                return (
                  <li key={node.id} data-status={status} className="flex items-center gap-2 text-[12.5px] text-[var(--sq-text-secondary)]">
                    <DeploymentStatusIcon tone={nodeTone(status)} size={15} shape="dot" />
                    <span className="min-w-0 flex-1 truncate">{name}</span>
                    {seconds == null ? null : <span className="flex-shrink-0 text-[11px] tabular-nums text-[var(--sq-text-tertiary)]">{formatElapsed(seconds)}</span>}
                  </li>
                )
              })}
            </ol>
          ) : null}
          {hasLine ? <div className="sq-asst-task-line" title={line.messageText}>{line.messageText}</div> : null}
        </div>
        <TaskAnnouncer tone={tone} state={task.state} steps={steps} />
      </section>
    </div>
  )
}
