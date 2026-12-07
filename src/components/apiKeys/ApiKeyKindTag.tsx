import { Tag } from 'antd'
import { keyKindBadge } from './apiKeyModel'

/** "Bootstrap" or "AI agent" next to a key; nothing for a standard key. */
export function ApiKeyKindTag({ kind, className }: { kind: number; className?: string }) {
  const badge = keyKindBadge(kind)

  if (!badge) return null

  return <Tag className={className} color={badge.color}>{badge.label}</Tag>
}
