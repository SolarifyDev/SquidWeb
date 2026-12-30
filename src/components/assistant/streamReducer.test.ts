import { describe, expect, it } from 'vitest'
import { RUN_EVENT, type RunEvent } from './runEvents'
import { applyRunEvent, decideLocally, initialStreamState, isAwaitingApproval, liveItems, markPersisted, settleRun, type RunStreamState } from './streamReducer'
import { liveThread } from './thread'

let seq = 0
const ev = (kind: string, payload: Record<string, unknown> = {}, at = ++seq): RunEvent => ({ seq: at, kind, payload })
const delta = (text: string) => ev(RUN_EVENT.textDelta, { text })
const run = (state: RunStreamState, ...events: RunEvent[]) => events.reduce(applyRunEvent, state)

describe('applyRunEvent', () => {
  it('appendsTextDeltasToOneText', () => {
    const state = run(initialStreamState(true), delta('Hel'), delta('lo'))

    expect(liveItems(state)).toEqual([{ kind: 'text', text: 'Hello' }])
  })

  it('showsToolRowsRunningThenFinishedInOrderAfterTheText', () => {
    const started = run(initialStreamState(true), delta('Checking'), ev(RUN_EVENT.toolStarted, { id: 't1', name: 'list_projects' }))

    expect(liveItems(started)[1]).toEqual({ kind: 'tool', id: 't1', name: 'list_projects', status: 'running' })

    const finished = run(started, ev(RUN_EVENT.toolFinished, { id: 't1', name: 'list_projects', isError: false, preview: '3 projects' }))

    expect(liveItems(finished)).toEqual([{ kind: 'text', text: 'Checking' }, { kind: 'tool', id: 't1', name: 'list_projects', status: 'ok', preview: '3 projects' }])
  })

  it('keepsWhichTaskACallWaitsFor_FromItsStartToItsEntryInTheThread', () => {
    const started = run(initialStreamState(true), ev(RUN_EVENT.toolStarted, { id: 't1', name: 'squid_wait_task', taskId: 42 }))
    const finished = run(started, ev(RUN_EVENT.toolFinished, { id: 't1', name: 'squid_wait_task', isError: false, preview: 'Success' }))

    expect(liveThread(liveItems(started))[0]).toMatchObject({ status: 'running', taskId: 42 })
    expect(liveThread(liveItems(finished))[0]).toMatchObject({ status: 'ok', taskId: 42 })
  })

  it('marksAFailedToolAsAnError', () => {
    const state = run(initialStreamState(true), ev(RUN_EVENT.toolStarted, { id: 't1', name: 'x' }), ev(RUN_EVENT.toolFinished, { id: 't1', name: 'x', isError: true, preview: 'nope' }))

    expect(liveItems(state)[0]).toMatchObject({ status: 'error', preview: 'nope' })
  })

  it('keepsCompletedTurnsAndStartsANewPendingTurn', () => {
    const state = run(initialStreamState(true), delta('one'), ev(RUN_EVENT.turnCompleted, { turn: 1 }), delta('two'))

    expect(state.completed).toEqual([{ turn: 1, items: [{ kind: 'text', text: 'one' }] }])
    expect(liveItems(state)).toEqual([{ kind: 'text', text: 'one' }, { kind: 'text', text: 'two' }])
  })

  it('runResumedDiscardsOnlyTheUnfinishedTurn', () => {
    const state = run(
      initialStreamState(true),
      delta('first turn'),
      ev(RUN_EVENT.turnCompleted, { turn: 1 }),
      delta('half of the second'),
      ev(RUN_EVENT.toolStarted, { id: 't9', name: 'partial' }),
      ev(RUN_EVENT.resumed, { attempt: 2 }),
      delta('second, again'),
    )

    expect(liveItems(state)).toEqual([{ kind: 'text', text: 'first turn' }, { kind: 'text', text: 'second, again' }])
  })

  it('runResumedClearsAFailureShownBefore', () => {
    const state = run(initialStreamState(true), ev(RUN_EVENT.failed, { kind: 'ModelUnreachable' }), ev(RUN_EVENT.resumed))

    expect(state.failure).toBeNull()
  })

  it('neverAppliesAnEventTwice_SoAReplayAfterAReconnectDoesNotDuplicate', () => {
    const events = [delta('a'), delta('b'), ev(RUN_EVENT.toolStarted, { id: 't', name: 'n' })]
    const once = run(initialStreamState(true), ...events)
    const replayed = run(once, ...events, delta('c'))

    expect(liveItems(replayed)).toEqual([{ kind: 'text', text: 'ab' }, { kind: 'tool', id: 't', name: 'n', status: 'running' }, { kind: 'text', text: 'c' }])
    expect(replayed.lastSeq).toBe(events[2].seq + 1)
  })

  it('ignoresAnOutOfOrderOlderEvent', () => {
    const state = run(initialStreamState(true), ev(RUN_EVENT.textDelta, { text: 'b' }, 5), ev(RUN_EVENT.textDelta, { text: 'a' }, 4))

    expect(liveItems(state)).toEqual([{ kind: 'text', text: 'b' }])
  })

  it('startsFromTheLastSeqItWasGiven', () => {
    const state = run(initialStreamState(true, 10), ev(RUN_EVENT.textDelta, { text: 'old' }, 9), ev(RUN_EVENT.textDelta, { text: 'new' }, 11))

    expect(liveItems(state)).toEqual([{ kind: 'text', text: 'new' }])
  })

  it('dropsCompletedTurnsWhenTheSavedConversationAlreadyHoldsThem', () => {
    const state = run(initialStreamState(false), delta('already saved'), ev(RUN_EVENT.turnCompleted, { turn: 1 }), delta('live'))

    expect(liveItems(state)).toEqual([{ kind: 'text', text: 'live' }])
  })

  it('recordsAFailureAndTheFinalStatus', () => {
    const state = run(initialStreamState(true), ev(RUN_EVENT.failed, { kind: 'ModelRateLimited', message: 'slow down' }), ev(RUN_EVENT.finished, { status: 'Failed' }))

    expect(state.failure).toEqual({ kind: 'ModelRateLimited', message: 'slow down' })
    expect(state.finishedStatus).toBe('Failed')
  })
})

describe('a tool still running when the run ends', () => {
  const running = () => run(initialStreamState(true), ev(RUN_EVENT.toolStarted, { id: 't1', name: 'slow' }), ev(RUN_EVENT.toolStarted, { id: 't2', name: 'done' }), ev(RUN_EVENT.toolFinished, { id: 't2', name: 'done', isError: false, preview: 'ok' }))

  it.each([
    ['Cancelled', () => ev(RUN_EVENT.finished, { status: 'Cancelled' })],
    ['a failure', () => ev(RUN_EVENT.failed, { kind: 'ModelUnreachable' })],
  ])('showsAsStoppedNotRunningAfter%s', (_name, ending) => {
    const items = liveItems(applyRunEvent(running(), ending()))

    expect(items).toEqual([{ kind: 'tool', id: 't1', name: 'slow', status: 'stopped' }, { kind: 'tool', id: 't2', name: 'done', status: 'ok', preview: 'ok' }])
  })

  it('staysRunningWhileTheRunIsStillGoing', () => {
    expect(liveItems(running())[0]).toMatchObject({ status: 'running' })
  })
})

describe('markPersisted', () => {
  it('dropsTheLiveCopiesOfTurnsTheSavedConversationNowHolds', () => {
    const state = run(initialStreamState(true), delta('one'), ev(RUN_EVENT.turnCompleted, { turn: 1 }), delta('two'), ev(RUN_EVENT.turnCompleted, { turn: 2 }))

    expect(markPersisted(state, 1).completed.map((item) => item.turn)).toEqual([2])
    expect(markPersisted(state, 2).completed).toEqual([])
  })
})

describe('settleRun', () => {
  it('keepsWhatAStoppedRunHadShownBecauseItWasNeverSaved', () => {
    const state = run(initialStreamState(true), delta('saved'), ev(RUN_EVENT.turnCompleted, { turn: 1 }), delta('partial'), ev(RUN_EVENT.finished, { status: 'Cancelled' }))

    expect(liveItems(settleRun(state))).toEqual([{ kind: 'text', text: 'partial' }])
  })

  it.each(['Completed', 'Failed'])('dropsEverythingLiveWhenTheRunEnded%s_ButKeepsTheFailure', (status) => {
    const state = run(initialStreamState(true), delta('x'), ev(RUN_EVENT.failed, { kind: 'Internal' }), ev(RUN_EVENT.finished, { status }))
    const settled = settleRun(state)

    expect(liveItems(settled)).toEqual([])
    expect(settled.failure).toEqual({ kind: 'Internal', message: undefined })
  })
})

describe('approval events', () => {
  const confirmation = { planId: 'p1', risk: 'High', expiresAt: '2026-12-20T10:00:00Z', operations: [{ ref: 'a', operationId: 'CreateDeployment', summary: 'Deploy 1.2 to Production' }] }
  const requested = () => ev(RUN_EVENT.approvalRequested, { planId: 'p1', toolCallId: 'call-1', expiresAt: '2026-12-20T10:00:00Z', confirmation })
  const decided = (outcome: string) => ev(RUN_EVENT.approvalDecided, { planId: 'p1', outcome })

  it('holdsTheServerBuiltConfirmationWhileWaiting', () => {
    const state = run(initialStreamState(true), requested())

    expect(isAwaitingApproval(state)).toBe(true)
    expect(state.approval).toMatchObject({ planId: 'p1', toolCallId: 'call-1', outcome: null, confirmation })
    expect(state.toolOverrides['call-1']).toEqual({ status: 'waiting' })
  })

  it('collapsesToTheOutcomeWhenDecided', () => {
    const state = run(initialStreamState(true), requested(), decided('approved'))

    expect(isAwaitingApproval(state)).toBe(false)
    expect(state.approval?.outcome).toBe('approved')
  })

  it.each(['approved', 'rejected', 'expired'])('showsTheOutcome%s', (outcome) => {
    expect(run(initialStreamState(true), requested(), decided(outcome)).approval?.outcome).toBe(outcome)
  })

  it('treatsAnIdenticalDecidedSentTwiceAsOne_AndNeverChangesADecisionAlreadyShown', () => {
    const once = run(initialStreamState(true), requested(), decided('approved'))
    const twice = run(once, decided('approved'), decided('rejected'))

    expect(twice.approval?.outcome).toBe('approved')
  })

  it('ignoresADecisionForAnotherPlan', () => {
    const state = run(initialStreamState(true), requested(), ev(RUN_EVENT.approvalDecided, { planId: 'other', outcome: 'approved' }))

    expect(isAwaitingApproval(state)).toBe(true)
  })

  it('aSecondRequestForTheSamePlanChangesNothing', () => {
    const state = run(initialStreamState(true), requested(), decided('approved'), requested())

    expect(state.approval?.outcome).toBe('approved')
  })

  it('theResumedRunContinuesOnTheSameStream_AndTheLateToolResultReplacesTheWaitingRow', () => {
    const waiting = run(initialStreamState(false), ev(RUN_EVENT.toolStarted, { id: 'call-1', name: 'apply' }), ev(RUN_EVENT.toolFinished, { id: 'call-1', name: 'apply', isError: false, preview: 'Waiting for the person' }), ev(RUN_EVENT.turnCompleted, { turn: 1 }), requested())
    const resumed = run(waiting, ev(RUN_EVENT.resumed, { attempt: 2 }), decided('approved'), ev(RUN_EVENT.toolFinished, { id: 'call-1', name: 'apply', isError: false, preview: 'Deployed' }), delta('Done.'))

    expect(resumed.toolOverrides['call-1']).toEqual({ status: 'ok', preview: 'Deployed' })
    expect(liveItems(resumed)).toEqual([{ kind: 'text', text: 'Done.' }])
    expect(resumed.approval?.outcome).toBe('approved')
  })

  it('showsTheDecisionAtOnceWhenThePersonDecidedOnTheCard', () => {
    const state = decideLocally(run(initialStreamState(true), requested()), 'p1', 'rejected')

    expect(state.approval?.outcome).toBe('rejected')
    expect(run(state, decided('rejected')).approval?.outcome).toBe('rejected')
  })

  it('marksAnUndecidedApprovalStoppedWhenTheRunIsCancelled', () => {
    const state = run(initialStreamState(true), requested(), ev(RUN_EVENT.finished, { status: 'Cancelled' }))

    expect(state.approval?.outcome).toBe('stopped')
  })

  it('keepsTheOutcomeLineAfterTheRunSettlesButDropsTheToolOverrides', () => {
    const settled = settleRun(run(initialStreamState(true), requested(), decided('approved'), ev(RUN_EVENT.finished, { status: 'Completed' })))

    expect(settled.approval?.outcome).toBe('approved')
    expect(settled.approvals).toHaveLength(1)
    expect(settled.toolOverrides).toEqual({})
  })

  it('marksTheApplyToolRejectedWhenTheApprovalWasRejectedInsteadOfOk', () => {
    const waiting = run(
      initialStreamState(false),
      ev(RUN_EVENT.toolStarted, { id: 'call-1', name: 'squid_apply_plan' }),
      ev(RUN_EVENT.turnCompleted, { turn: 1 }),
      requested(),
    )
    const resumed = run(
      waiting,
      ev(RUN_EVENT.resumed, { attempt: 2 }),
      decided('rejected'),
      ev(RUN_EVENT.toolFinished, { id: 'call-1', name: 'squid_apply_plan', isError: false, preview: 'The person rejected this plan, so nothing was applied.' }),
    )

    expect(resumed.toolOverrides['call-1']).toEqual({ status: 'rejected', preview: 'The person rejected this plan, so nothing was applied.' })
  })

  it('marksAnInPendingApplyToolExpiredWhenTheApprovalExpired', () => {
    const state = run(
      initialStreamState(true),
      ev(RUN_EVENT.toolStarted, { id: 'call-1', name: 'squid_apply_plan' }),
      requested(),
      decided('expired'),
      ev(RUN_EVENT.toolFinished, { id: 'call-1', name: 'squid_apply_plan', isError: false, preview: 'The approval expired' }),
    )

    expect(liveItems(state)[0]).toMatchObject({ id: 'call-1', status: 'expired' })
  })

  it('keepsEveryApprovalInTheRunRatherThanOverwritingEarlierOnes', () => {
    const secondConfirmation = { ...confirmation, planId: 'p2' }
    const state = run(
      initialStreamState(true),
      requested(),
      decided('rejected'),
      ev(RUN_EVENT.approvalRequested, { planId: 'p2', toolCallId: 'call-2', expiresAt: '2026-12-20T10:15:00Z', confirmation: secondConfirmation }),
      ev(RUN_EVENT.approvalDecided, { planId: 'p2', outcome: 'approved' }),
    )

    expect(state.approvals.map((item) => [item.planId, item.outcome])).toEqual([
      ['p1', 'rejected'],
      ['p2', 'approved'],
    ])
    expect(state.approval?.planId).toBe('p2')
  })

  it('recordsToolAndRunTimingsFromEventTimestamps', () => {
    const state = run(
      initialStreamState(true),
      { seq: 100, kind: RUN_EVENT.started, payload: {}, createdDate: '2026-12-15T10:00:00.000Z' },
      { seq: 101, kind: RUN_EVENT.toolStarted, payload: { id: 't1', name: 'squid_list_projects' }, createdDate: '2026-12-15T10:00:01.000Z' },
      { seq: 102, kind: RUN_EVENT.toolFinished, payload: { id: 't1', name: 'squid_list_projects', isError: false, preview: '[]' }, createdDate: '2026-12-15T10:00:03.500Z' },
    )

    expect(state.runStartedAt).toBe(Date.parse('2026-12-15T10:00:00.000Z'))
    expect(state.toolTimings.t1).toEqual({
      startedAt: Date.parse('2026-12-15T10:00:01.000Z'),
      finishedAt: Date.parse('2026-12-15T10:00:03.500Z'),
    })
  })
})

describe('model.retrying', () => {
  const retrying = () => ev(RUN_EVENT.modelRetrying, { attempt: 1, waitSeconds: 1, reason: 'server_error' })

  it('isKeptWhileItWaits_AndAnUnknownReasonIsKeptAsItCame', () => {
    const state = run(initialStreamState(true), ev(RUN_EVENT.started), ev(RUN_EVENT.modelRetrying, { attempt: 3, waitSeconds: 7, reason: 'brand_new' }))

    expect(state.retry).toMatchObject({ attempt: 3, waitSeconds: 7, reason: 'brand_new' })
    expect(typeof state.retry?.at).toBe('number')
  })

  it.each([
    ['text', () => delta('x')],
    ['a tool event', () => ev(RUN_EVENT.toolStarted, { id: 't', name: 'n' })],
    ['a completed turn', () => ev(RUN_EVENT.turnCompleted, { turn: 1 })],
    ['another retry with new numbers', () => ev(RUN_EVENT.modelRetrying, { attempt: 2, waitSeconds: 2, reason: 'server_error' })],
    ['the end of the run', () => ev(RUN_EVENT.finished, { status: 'Completed' })],
    ['an event of a kind this version does not know', () => ev('future.thing')],
  ])('goesAwayWith %s', (_name, next) => {
    const state = run(initialStreamState(true), retrying(), next())

    if (_name === 'another retry with new numbers') expect(state.retry?.attempt).toBe(2)
    else expect(state.retry).toBeNull()
  })

  it('staysWhenTheResumeThatComesAtOnceArrives_AndTheTextAlreadyShownIsDropped', () => {
    const state = run(initialStreamState(true), delta('half'), retrying(), ev(RUN_EVENT.resumed))

    expect(state.retry).not.toBeNull()
    expect(liveItems(state)).toEqual([])
  })

  it('keepsTheMaximumOfAttemptsWhenTheEventHasOneAndNoneWhenItDoesNot', () => {
    const withMax = run(initialStreamState(true), ev(RUN_EVENT.modelRetrying, { attempt: 2, maxAttempts: 5, waitSeconds: 4, reason: 'server_error' }))
    const without = run(initialStreamState(true), retrying())

    expect(withMax.retry?.maxAttempts).toBe(5)
    expect(without.retry && 'maxAttempts' in without.retry).toBe(false)
  })

  it('startsNull', () => {
    expect(initialStreamState(true).retry).toBeNull()
  })
})
