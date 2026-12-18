import React from 'react'

interface ProjectPageHeaderProps {
  title: React.ReactNode
  badge?: React.ReactNode
  description?: React.ReactNode
  actions?: React.ReactNode
  breadcrumb?: React.ReactNode
}

/**
 * Unified Settings-style top bar shared across every Project Detail tab
 * (Overview, Channels, Releases, Settings, Variables, Variable Sets, Tasks, Version Control)
 * so every tab feels seamlessly cut from the exact same surface sheet.
 */
export function ProjectPageHeader({
  title,
  badge,
  description,
  actions,
  breadcrumb,
}: ProjectPageHeaderProps) {
  return (
    <header className="border-b border-[var(--sq-border-hairline)] px-6 py-4">
      {breadcrumb ? <div className="mb-1.5">{breadcrumb}</div> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <h1 className="m-0 truncate text-[21px] font-semibold tracking-[-0.02em] text-[var(--sq-text-primary)] leading-tight">
              {title}
            </h1>
            {badge}
          </div>
          {description ? (
            <p className="m-0 mt-1 text-[13px] text-[var(--sq-text-tertiary)]">{description}</p>
          ) : null}
        </div>
        {actions ? <div className="flex max-w-full flex-shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </header>
  )
}
