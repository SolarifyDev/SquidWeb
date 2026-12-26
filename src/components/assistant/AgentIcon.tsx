/** Minimalist sparkle glyph matching Squid's top-bar and rail SVG icon geometry. */
export default function AgentIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M9.5 2.4c.22 0 .42.14.48.35l1.24 4.18a2.5 2.5 0 0 0 1.69 1.69l4.18 1.24a.5.5 0 0 1 0 .96l-4.18 1.24a2.5 2.5 0 0 0-1.69 1.69l-1.24 4.18a.5.5 0 0 1-.96 0l-1.24-4.18a2.5 2.5 0 0 0-1.69-1.69L1.91 10.82a.5.5 0 0 1 0-.96l4.18-1.24a2.5 2.5 0 0 0 1.69-1.69l1.24-4.18a.5.5 0 0 1 .48-.35Z"
        fill="currentColor"
      />
      <path
        d="M15.75 2.5a.35.35 0 0 1 .33.24l.42 1.28a.8.8 0 0 0 .51.51l1.28.42a.35.35 0 0 1 0 .66l-1.28.42a.8.8 0 0 0-.51.51l-.42 1.28a.35.35 0 0 1-.66 0l-.42-1.28a.8.8 0 0 0-.51-.51l-1.28-.42a.35.35 0 0 1 0-.66l1.28-.42a.8.8 0 0 0 .51-.51l.42-1.28a.35.35 0 0 1 .33-.24Z"
        fill="currentColor"
        opacity="0.72"
      />
    </svg>
  )
}
