import React from 'react'
import { Link, useLocation, useNavigate, useResolvedPath } from 'react-router-dom'
import { prefetchRoute } from 'routes'
import { useUnsavedChanges } from 'contexts/UnsavedChangesContext'

export const SIDEBAR_LINK_BASE =
  'relative my-0.5 flex items-center gap-2.5 truncate rounded-[9px] px-3 py-1.5 text-[13px] leading-[20px] no-underline transition-all duration-150 select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-squid-blue/25'

export const SIDEBAR_LINK_ACTIVE =
  'sq-sidebar-link-active bg-[var(--sq-bg-active)] text-squid-blue font-medium hover:text-squid-blue before:content-[""] before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[2.5px] before:rounded-r-full before:bg-[var(--sq-accent)]'

export const SIDEBAR_LINK_IDLE =
  'text-[var(--sq-text-secondary)] hover:bg-[var(--sq-bg-hover)] hover:text-[var(--sq-text-primary)]'

export function SidebarShell({
  label,
  header,
  children,
  className = '',
}: {
  label: string
  header?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <aside
      aria-label={label}
      className={`h-full w-full bg-[var(--sq-bg-sidebar)] border-r border-[var(--sq-border-hairline)] flex flex-col overflow-y-auto ${className}`}
    >
      {header}
      <nav aria-label={label} className="px-2.5 py-3 flex-1">
        {children}
      </nav>
    </aside>
  )
}

export function SidebarGroupLabel({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`px-3 pt-1 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.085em] text-[var(--sq-text-quaternary)] ${className}`}>
      {children}
    </div>
  )
}

export function SidebarDivider({ className = '' }: { className?: string }) {
  return <div role="separator" className={`mx-2 my-3 h-px bg-[var(--sq-border-hairline)] ${className}`} />
}

export function SidebarNavLink({
  to,
  active,
  icon,
  children,
}: {
  to: string
  active: boolean
  icon?: React.ReactNode
  children: React.ReactNode
}) {
  const warm = () => prefetchRoute(to)
  const navigate = useNavigate()
  const location = useLocation()
  const target = useResolvedPath(to)
  const { confirmNavigation } = useUnsavedChanges()

  const handleClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return
    }
    event.preventDefault()
    if (
      target.pathname === location.pathname
      && target.search === location.search
      && target.hash === location.hash
    ) {
      return
    }
    confirmNavigation(() => navigate(to))
  }

  return (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      onMouseEnter={warm}
      onFocus={warm}
      onClick={handleClick}
      className={`${SIDEBAR_LINK_BASE} ${active ? SIDEBAR_LINK_ACTIVE : SIDEBAR_LINK_IDLE}`}
    >
      {icon ? (
        <>
          <span className={`inline-flex flex-shrink-0 items-center justify-center transition-colors ${active ? 'text-[var(--sq-accent-text)]' : 'text-[var(--sq-text-quaternary)]'}`}>
            {icon}
          </span>
          <span className="truncate">{children}</span>
        </>
      ) : (
        children
      )}
    </Link>
  )
}

export function SidebarNavButton({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`w-full text-left border-0 cursor-pointer ${SIDEBAR_LINK_BASE} ${active ? SIDEBAR_LINK_ACTIVE : `bg-transparent ${SIDEBAR_LINK_IDLE}`}`}
    >
      {children}
    </button>
  )
}
