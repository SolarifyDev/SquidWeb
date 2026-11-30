import type { ApiKeyItem } from 'pages/apis/apiKey'
import { absoluteTime, expiryStatus, type ExpiryTone } from './apiKeyModel'

const TONE_CLASSES: Record<ExpiryTone, string> = {
  valid: 'border-emerald-600 bg-white text-emerald-700',
  never: 'border-rose-500 bg-white text-rose-700',
  expired: 'border-rose-600 bg-rose-600 text-white',
}

interface ApiKeyExpiryPillProps {
  apiKey: Pick<ApiKeyItem, 'expiresAt' | 'isExpired'>
  now?: number
}

/** Green outline while the key will expire later, red outline when it never expires, solid red once expired. */
export function ApiKeyExpiryPill({ apiKey, now }: ApiKeyExpiryPillProps) {
  const status = expiryStatus(apiKey, now)

  return (
    <span
      data-tone={status.tone}
      title={apiKey.expiresAt ? absoluteTime(apiKey.expiresAt) : undefined}
      className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${TONE_CLASSES[status.tone]}`}
    >
      {status.text}
    </span>
  )
}
