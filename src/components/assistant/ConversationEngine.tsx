import { CloudServerOutlined, LaptopOutlined } from '@ant-design/icons'

interface ConversationEngineProps {
  /** `Antigravity · Mars's MacBook` or `Built-in`. */
  label: string
  local: boolean
  /** The computer is offline: said in words, never by colour alone. */
  offline?: boolean
  /** Starts a new conversation and asks which engine it should use. */
  onChange: () => void
}

/** The engine of a conversation that already exists. It never changes: another engine means a new conversation, one click away. */
export default function ConversationEngine({ label, local, offline = false, onChange }: ConversationEngineProps) {
  return (
    <div className="sq-asst-engine-fixed-root" data-testid="conversation-engine">
      <span className="sq-asst-engine-trigger sq-asst-engine-fixed" title={`${label} answers this conversation`}>
        {local ? (
          <LaptopOutlined className="flex-shrink-0 text-[11px] opacity-80" aria-hidden />
        ) : (
          <CloudServerOutlined className="flex-shrink-0 text-[11px] opacity-80" aria-hidden />
        )}
        <span className="sr-only">Engine: </span>
        <span className="truncate">{label}</span>
        {offline ? <span className="flex-shrink-0 text-[var(--sq-warning)]">· Offline</span> : null}
      </span>
      <button type="button" className="sq-asst-engine-change" onClick={onChange}>
        Use another engine
      </button>
    </div>
  )
}
