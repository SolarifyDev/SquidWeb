import type { AppRunRetentionMode, AppRunRetentionPolicy } from 'pages/apis/space'

/** What the server does for a space where nobody chose. */
const DEFAULT_DAYS = 30

export const APP_RUN_RETENTION_INTRO =
  'Deployments, their logs and releases are not touched here: the lifecycle of a project decides how long they are kept. This is only about the progress page of a publish, with the steps Squid took to get the app ready and why it stopped, if it did.'

export const APP_RUN_RETENTION_WARNING =
  'After you save, the next clean-up (once a day) deletes the progress of finished publishes that is over this limit. It cannot be brought back. Your apps, their versions and deployments stay.'

/** The number a mode starts with; none for the modes that take no number. */
const STARTING_QUANTITY: Record<AppRunRetentionMode, number | null> = { Default: null, Forever: null, Runs: 10, Days: DEFAULT_DAYS }

export function chooseMode(mode: AppRunRetentionMode, saved: AppRunRetentionPolicy): AppRunRetentionPolicy {
  return mode === saved.mode ? saved : { mode, quantity: STARTING_QUANTITY[mode] }
}

export function takesQuantity({ mode }: AppRunRetentionPolicy) {
  return mode === 'Runs' || mode === 'Days'
}

export function isValidPolicy(policy: AppRunRetentionPolicy) {
  return !takesQuantity(policy) || (Number.isInteger(policy.quantity) && policy.quantity! > 0)
}

export function isSamePolicy(left: AppRunRetentionPolicy, right: AppRunRetentionPolicy) {
  return left.mode === right.mode && left.quantity === right.quantity
}

export function describePolicy(policy: AppRunRetentionPolicy) {
  if (policy.mode === 'Forever') return 'Kept forever'
  if (policy.mode === 'Runs') return policy.quantity === 1 ? 'The last publish of each app is kept' : `The last ${policy.quantity ?? '…'} publishes of each app are kept`
  if (policy.mode === 'Days') return `Kept for ${policy.quantity ?? '…'} ${policy.quantity === 1 ? 'day' : 'days'}`

  return `Kept for ${DEFAULT_DAYS} days (default)`
}

/** Whether going from one to the other can delete something that would have stayed. Days and a number of publishes cannot be compared, so either way counts. */
export function mayDeleteMore(from: AppRunRetentionPolicy, to: AppRunRetentionPolicy) {
  const before = limitOf(from)
  const after = limitOf(to)

  if (after == null) return false

  return before == null || before.mode !== after.mode || after.quantity < before.quantity
}

function limitOf({ mode, quantity }: AppRunRetentionPolicy) {
  if (mode === 'Forever') return null

  return mode === 'Default' ? { mode: 'Days', quantity: DEFAULT_DAYS } : { mode, quantity: quantity ?? 0 }
}
