/** A run has no time limit, so a model may stay silent for minutes: after this long with nothing received, the person is told. */
export const SILENCE_NOTICE_AFTER_MS = 60_000

/** What to tell the person when nothing has arrived from the run for a while; null before that. It only informs: nothing is stopped by it. */
export function silenceNotice(now: number, lastActivityAt: number | null): string | null {
  if (lastActivityAt == null) return null

  const silentMs = now - lastActivityAt

  if (silentMs < SILENCE_NOTICE_AFTER_MS) return null

  return `No response from the model for ${Math.floor(silentMs / 60_000)} min. It may still be working; you can keep waiting or stop.`
}
