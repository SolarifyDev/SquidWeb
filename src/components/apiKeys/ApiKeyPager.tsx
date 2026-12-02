import { Button } from 'antd'
import { LeftOutlined, RightOutlined } from '@ant-design/icons'
import { pagerText } from './apiKeyModel'

interface ApiKeyPagerProps {
  skip: number
  take: number
  shown: number
  totalCount: number
  onChange: (skip: number) => void
}

/** "1 - 30 of 134 API Keys" with previous/next; the page is `skip`/`take` on the server. */
export function ApiKeyPager({ skip, take, shown, totalCount, onChange }: ApiKeyPagerProps) {
  const hasPrevious = skip > 0
  const hasNext = skip + take < totalCount

  return (
    <div className="flex items-center justify-end gap-2 text-sm text-slate-500">
      <span className="tabular-nums" data-testid="api-key-pager-text">{pagerText(skip, shown, totalCount)}</span>
      <Button size="small" icon={<LeftOutlined />} aria-label="Previous page" disabled={!hasPrevious} onClick={() => onChange(Math.max(0, skip - take))} />
      <Button size="small" icon={<RightOutlined />} aria-label="Next page" disabled={!hasNext} onClick={() => onChange(skip + take)} />
    </div>
  )
}
