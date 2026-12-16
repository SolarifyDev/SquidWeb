/** The tools Squid knows by name, for the empty state and the connect dialog. Others work too: the computer reports whatever it finds. */
export const SUPPORTED_TOOLS: ReadonlyArray<{ id: string; name: string }> = [
  { id: 'claude-code', name: 'Claude Code' },
  { id: 'codex', name: 'Codex' },
  { id: 'gemini-cli', name: 'Gemini CLI' },
  { id: 'antigravity', name: 'Antigravity' },
  { id: 'copilot', name: 'GitHub Copilot' },
]

interface Look {
  letters: string
  hue: number | null
}

// A hue per known tool, picked here: no brand image is copied or loaded. An id that is not known gets a neutral mark.
const KNOWN: ReadonlyArray<[string, Look]> = [
  ['claude', { letters: 'Cc', hue: 20 }],
  ['codex', { letters: 'Cx', hue: 160 }],
  ['gemini', { letters: 'Ge', hue: 215 }],
  ['antigravity', { letters: 'Ag', hue: 265 }],
  ['copilot', { letters: 'Co', hue: 290 }],
]

function lookOf(id: string, name: string): Look {
  const lower = id.toLowerCase()
  const known = KNOWN.find(([key]) => lower.includes(key))

  return known ? known[1] : { letters: (name.trim().charAt(0) || id.charAt(0) || '?').toUpperCase(), hue: null }
}

/** A small monogram for a tool: two letters on a tint for a known tool, one letter on a neutral square for any other. */
export default function ToolMark({ id, name, size = 20 }: { id: string; name: string; size?: number }) {
  const { letters, hue } = lookOf(id, name)

  return (
    <span
      aria-hidden
      data-testid={`tool-mark-${id}`}
      data-known={hue == null ? 'false' : 'true'}
      className="inline-flex flex-shrink-0 select-none items-center justify-center rounded-md font-semibold leading-none text-[var(--sq-text-secondary)]"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.42),
        ...(hue == null ? { background: 'var(--sq-bg-subtle)' } : { background: `hsl(${hue} 70% 50% / 0.16)`, color: `hsl(${hue} 65% 46%)` }),
      }}
    >
      {letters}
    </span>
  )
}
