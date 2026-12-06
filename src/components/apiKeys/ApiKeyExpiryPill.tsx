import type { ApiKeyItem } from 'pages/apis/apiKey'
import { absoluteTime, expiryStatus, type ExpiryTone } from './apiKeyModel'

const TONE_CLASSES: Record<ExpiryTone, string> = {
  valid: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  never: 'border-rose-200 bg-rose-50 text-rose-700',
  expired: 'border-rose-600 bg-rose-600 text-white',
}

interface ApiKeyExpiryPillProps {
  apiKey: Pick<ApiKeyItem, 'expiresAt' | 'isExpired'>
  now?: number
  /** Short units ("Expires in 10 mo.") for a narrow table column; the full wording stays in the tooltip. */
  compact?: boolean
}

/** Green pill while the key will expire later, rose tint when it never expires, solid rose once expired. */
export function ApiKeyExpiryPill({ apiKey, now, compact = false }: ApiKeyExpiryPillProps) {
  const status = expiryStatus(apiKey, now, compact ? 'short' : 'long')
  const fullText = compact ? expiryStatus(apiKey, now).text : status.text
  const when = apiKey.expiresAt ? absoluteTime(apiKey.expiresAt) : null

  return (
    <span
      data-tone={status.tone}
      title={compact ? [fullText, when].filter(Boolean).join(' · ') : when ?? undefined}
      className={`sq-expiry-pill inline-flex items-center whitespace-nowrap rounded-full border py-0.5 text-[11.5px] font-medium leading-[18px] ${compact ? 'px-2' : 'px-2.5'} ${TONE_CLASSES[status.tone]}`}
    >
      {status.text}
    </span>
  )
}
