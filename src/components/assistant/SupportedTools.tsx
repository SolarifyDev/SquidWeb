import ToolMark, { SUPPORTED_TOOLS } from './ToolMark'

/** The AI tools that can answer on a computer, in one compact line. */
export default function SupportedTools({ className = '' }: { className?: string }) {
  return (
    <div className={`flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-[12.5px] text-[var(--sq-text-secondary)] ${className}`} data-testid="supported-tools">
      <span className="text-[var(--sq-text-tertiary)]">Works with</span>
      {SUPPORTED_TOOLS.map((tool) => (
        <span key={tool.id} className="inline-flex items-center gap-1.5"><ToolMark id={tool.id} name={tool.name} size={18} />{tool.name}</span>
      ))}
      <span className="text-[var(--sq-text-tertiary)]">and other tools</span>
    </div>
  )
}
