import React from 'react'

// Building blocks for CollapsibleSection `summary`: values in bold, defaults muted — the Octopus collapsed-row voice.

export function Val({ children }: { children: React.ReactNode }) {
  return <strong>{children}</strong>
}

export function Default() {
  return <span className="text-slate-400"> (default)</span>
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <span className="text-slate-400">{children}</span>
}
