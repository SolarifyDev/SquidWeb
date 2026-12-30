import { useEffect, useMemo, useState } from 'react'
import { askForPackageAdvice, cancelPackageAdvice, getPackageAdvice, packageAdviceEventsPath, type PackageAdvice } from 'pages/apis/builtInPackages'
import { askForFailureAdvice, cancelFailureAdvice, failureAdviceEventsPath, getFailureAdvice, type FailureAdvice } from 'pages/apis/apps'
import { apiErrorMessage } from 'pages/packages/packageUi'
import { apiErrorCode } from 'utils/apiErrors'
import { pause } from 'utils/followLive'
import { ASK_MS, followWork, isRefusal, whileInSight } from 'utils/followWork'
import { canAsk, isOpenAdvice } from './suggestions'

/** One thing the AI can be asked about. */
interface AdviceCalls<Advice> {
  eventsPath: string
  read: () => Promise<Advice>
  /** `shown`: what the person saw when they pressed. */
  ask: (shown: Advice) => Promise<Advice>
  cancel: () => Promise<Advice>
}

/** The stream only tells how far it is, so the answer is read once it is over. */
async function followAdvice<Advice extends PackageAdvice>({ eventsPath, read }: AdviceCalls<Advice>, signal: AbortSignal, onOver: (advice: Advice) => void) {
  const round = new AbortController()
  const endRound = () => round.abort()
  signal.addEventListener('abort', endRound)
  const keep = (advice: Advice) => {
    if (round.signal.aborted || isOpenAdvice(advice)) return
    onOver(advice)
    endRound()
  }

  try {
    await followWork({ path: eventsPath, after: () => 0, signal: round.signal, ask: read, onAnswer: keep, onEvent: () => {}, onConnection: () => {} })

    while (!round.signal.aborted) {
      try {
        keep(await read())
      } catch (error) {
        if (isRefusal(error)) throw error
      }
      await pause(ASK_MS, round.signal)
    }
  } finally {
    signal.removeEventListener('abort', endRound)
  }
}

/** What is not as it was on the screen when somebody pressed, for a refusal; '' when that is not why. It is shown before anybody asks again. */
function changeSince(shown: FailureAdvice, now: FailureAdvice | null) {
  if (!now || !canAsk(now)) return ''

  return [
    now.provider !== shown.provider || now.model !== shown.model ? 'The AI model was changed in the meantime, so nothing was sent. The new one is named here.' : '',
    now.textSha256 !== shown.textSha256 ? 'The text is another one by now, so nothing was sent. Read the new one here before you send it.' : '',
  ].filter(Boolean).join(' ')
}

/** What the AI said about one thing, and asking it. `advice` is null until it is known; `unread` says why it stays so. */
function useAdvice<Advice extends PackageAdvice>(calls: AdviceCalls<Advice>) {
  const [advice, setAdvice] = useState<Advice | null>(null)
  const [unread, setUnread] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const openId = advice && isOpenAdvice(advice) ? advice.id : null

  useEffect(() => {
    let stopped = false
    calls.read().then((found) => { if (!stopped) setAdvice(found) }, (failure) => { if (!stopped) setUnread(apiErrorMessage(failure, 'It could not be read.')) })

    return () => { stopped = true }
  }, [calls])

  useEffect(() => {
    if (!openId) return
    const leaving = new AbortController()

    whileInSight(leaving.signal, (signal) => followAdvice(calls, signal, setAdvice)).catch((failure) => {
      if (leaving.signal.aborted) return
      setAdvice(null)
      setError(apiErrorMessage(failure, 'The answer of the AI could not be read.'))
    })

    return () => leaving.abort()
  }, [openId, calls])

  const run = async (work: () => Promise<Advice>, onFailed: (failure: unknown) => Promise<void> | void) => {
    setBusy(true)
    setError(null)
    try {
      setAdvice(await work())
    } catch (failure) {
      await onFailed(failure)
    } finally {
      setBusy(false)
    }
  }

  const ask = async () => {
    if (!advice) return

    await run(() => calls.ask(advice), async (failure) => {
      const now = await calls.read().catch(() => null)

      if (now) setAdvice(now)
      // Only a refusal says that nothing was sent.
      setError((apiErrorCode(failure) === 409 && changeSince(advice, now)) || apiErrorMessage(failure, 'The AI could not be asked.'))
    })
  }

  const cancel = () => run(calls.cancel, (failure) => setError(apiErrorMessage(failure, 'It could not be stopped.')))

  return { advice, unread, error, busy, ask, cancel }
}

/** What the AI suggests for a stored version. A server that has no advice leaves it null. */
export function usePackageAdvice(spaceId: number, packageId: string, version: string, packageSha256: string) {
  return useAdvice(useMemo((): AdviceCalls<PackageAdvice> => ({
    eventsPath: packageAdviceEventsPath(packageId, version),
    read: () => getPackageAdvice(packageId, version),
    ask: ({ provider, model }) => askForPackageAdvice(packageId, version, { spaceId, packageSha256, provider: provider ?? '', model: model ?? '' }),
    cancel: () => cancelPackageAdvice(packageId, version, spaceId),
  }), [spaceId, packageId, version, packageSha256]))
}

/** What the AI says about a failed publish. */
export function useFailureAdvice(projectId: number, taskId: number) {
  return useAdvice(useMemo((): AdviceCalls<FailureAdvice> => {
    const read = () => getFailureAdvice(projectId, taskId)
    // Only the read has the text, which is shown before anybody sends it again.
    const withText = (answer: FailureAdvice) => (answer.status === 'Failed' ? read().catch(() => answer) : answer)

    return {
      eventsPath: failureAdviceEventsPath(projectId, taskId),
      read,
      ask: async ({ provider, model, textSha256 }) => withText(await askForFailureAdvice(projectId, taskId, { provider: provider ?? '', model: model ?? '', textSha256: textSha256 ?? '' })),
      cancel: async () => withText(await cancelFailureAdvice(projectId, taskId)),
    }
  }, [projectId, taskId]))
}
