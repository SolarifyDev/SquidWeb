const CONTEXT_PREFIX = /^\[Context:[^\]]*\]\s*/

/**
 * A title as it is shown. The server titles a conversation with its first message, and a message sent with page context starts with
 * `[Context: …]`, which would fill a narrow row: only the display drops it. When nothing is left the title is shown as it is.
 */
export function displayTitle(title: string | null | undefined): string {
  const whole = title?.trim() ?? ''
  const stripped = whole.replace(CONTEXT_PREFIX, '').trim()

  return stripped || whole
}
