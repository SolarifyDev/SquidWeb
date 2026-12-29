/** Whether the browser can mask a textarea (`-webkit-text-security`); Firefox, for one, cannot, and would show the value as typed. */
export function canMaskMultilineText(): boolean {
  return typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('-webkit-text-security', 'disc')
}
