import { CheckOutlined, CloseOutlined, LoadingOutlined } from '@ant-design/icons'
import type { PublishStep } from './appsModel'

const MARK = { done: <CheckOutlined />, now: <LoadingOutlined />, failed: <CloseOutlined />, wait: null }

export function StepRow({ title, detail, state }: PublishStep) {
  return (
    <div className="apps-step" data-state={state}>
      <span className="apps-step-mark" aria-hidden>{MARK[state]}</span>
      <div className="min-w-0">
        <div className="font-medium">{title}{state === 'now' ? <span className="sr-only"> (in progress)</span> : null}</div>
        {detail && state === 'now' ? <div className="apps-muted">{detail}</div> : null}
      </div>
    </div>
  )
}
