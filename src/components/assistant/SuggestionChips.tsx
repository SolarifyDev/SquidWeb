import { ArrowRightOutlined } from '@ant-design/icons'
import type { SuggestionChip } from './suggestions'

interface SuggestionChipsProps {
  items: SuggestionChip[]
  disabled?: boolean
  onSelect: (chip: SuggestionChip) => void
  label?: string
}

export default function SuggestionChips({ items, disabled = false, onSelect, label = 'Suggested next actions' }: SuggestionChipsProps) {
  if (items.length === 0) return null

  return (
    <div className="sq-asst-chips" role="group" aria-label={label} data-testid="suggestion-chips">
      {items.map((chip) => (
        <button
          key={chip.id}
          type="button"
          className="sq-asst-chip"
          disabled={disabled}
          title={chip.prompt}
          onClick={() => onSelect(chip)}
        >
          <span>{chip.label}</span>
          <ArrowRightOutlined className="text-[10px] opacity-60" aria-hidden />
        </button>
      ))}
    </div>
  )
}
