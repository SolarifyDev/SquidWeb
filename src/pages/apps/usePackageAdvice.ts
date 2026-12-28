import { useEffect, useState } from 'react'
import { askForPackageAdvice, cancelPackageAdvice, getPackageAdvice, packageAdviceEventsPath, type PackageAdvice } from 'pages/apis/builtInPackages'
import { apiErrorMessage } from 'pages/packages/packageUi'
import { pause } from 'utils/followLive'
import { ASK_MS, followWork, isRefusal, whileInSight } from 'utils/followWork'
import { isOpenAdvice } from './suggestions'

/** The stream only tells how far it is, so the answer is read once it is over. */
async function followAdvice(packageId: string, version: string, signal: AbortSignal, onOver: (advice: PackageAdvice) => void) {
  const round = new AbortController()
  const endRound = () => round.abort()
  signal.addEventListener('abort', endRound)
  const read = () => getPackageAdvice(packageId, version)
  const keep = (advice: PackageAdvice) => {
    if (round.signal.aborted || isOpenAdvice(advice)) return
    onOver(advice)
    endRound()
  }

  try {
    await followWork({ path: packageAdviceEventsPath(packageId, version), after: () => 0, signal: round.signal, ask: read, onAnswer: keep, onEvent: () => {}, onConnection: () => {} })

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

/** What the AI suggests for a stored version, and asking it. Null until it is known, and from a server that has none. */
export function usePackageAdvice(spaceId: number, packageId: string, version: string, packageSha256: string) {
  const [advice, setAdvice] = useState<PackageAdvice | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const openId = advice && isOpenAdvice(advice) ? advice.id : null

  useEffect(() => {
    let stopped = false
    getPackageAdvice(packageId, version).then((found) => { if (!stopped) setAdvice(found) }, () => {})

    return () => { stopped = true }
  }, [packageId, version])

  useEffect(() => {
    if (!openId) return
    const leaving = new AbortController()

    whileInSight(leaving.signal, (signal) => followAdvice(packageId, version, signal, setAdvice)).catch((failure) => {
      if (leaving.signal.aborted) return
      setAdvice(null)
      setError(apiErrorMessage(failure, 'The answer of the AI could not be read.'))
    })

    return () => leaving.abort()
  }, [openId, packageId, version])

  const run = async (work: () => Promise<PackageAdvice>, onFailed: (failure: unknown) => Promise<void> | void) => {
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

  const ask = () => run(
    () => askForPackageAdvice(packageId, version, { spaceId, packageSha256, provider: advice?.provider ?? '', model: advice?.model ?? '' }),
    async (failure) => {
      // It may go somewhere else by now. That is shown before anybody asks again.
      const now = await getPackageAdvice(packageId, version).catch(() => null)
      const isElsewhere = now?.available && (now.provider !== advice?.provider || now.model !== advice?.model)

      if (now) setAdvice(now)
      setError(isElsewhere ? 'The AI model was changed in the meantime, so nothing was sent. The new one is named here.' : apiErrorMessage(failure, 'The AI could not be asked.'))
    },
  )

  const cancel = () => run(() => cancelPackageAdvice(packageId, version, spaceId), (failure) => setError(apiErrorMessage(failure, 'It could not be stopped.')))

  return { advice, error, busy, ask, cancel }
}
