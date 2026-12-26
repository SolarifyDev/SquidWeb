import type { ReactNode } from 'react'
import { Alert, Button, type MenuProps } from 'antd'
import { ArrowLeftOutlined } from '@ant-design/icons'
import { Link } from 'react-router-dom'
import { RowMenu, StatusChip } from 'components/listPage/ListPage'
import type { RunbookDto } from 'pages/apis/runbook'
import { ProjectPageHeader } from 'pages/project-detail/ProjectPageHeader'
import { buildRunbookPath, buildRunbooksPath, hasPublishedRunbookVersion } from './shared'

const tabs = [
  { key: 'overview', label: 'Overview', suffix: '' },
  { key: 'runs', label: 'Runs', suffix: '/runs' },
  { key: 'process', label: 'Process', suffix: '/process' },
  { key: 'settings', label: 'Settings', suffix: '/settings' },
] as const

export type RunbookTab = typeof tabs[number]['key']

export function RunbookPermissionsNotice({ loading, error, refreshPermissions }: {
  loading: boolean
  error?: string | null
  refreshPermissions: () => Promise<void>
}) {
  if (loading) return <Alert type="info" showIcon message="Checking Runbook permissions…" />
  if (!error) return null
  return <Alert type="warning" showIcon message="Unable to confirm Runbook permissions." description={error}
    action={<Button size="small" onClick={() => void refreshPermissions()}>Retry permission check</Button>} />
}

export function RunbookBackLink({ to, children = 'Runbooks' }: { to: string; children?: ReactNode }) {
  return (
    <Link to={to} className="inline-flex items-center gap-1.5 text-[13px] text-[var(--sq-accent-text)] hover:underline">
      <ArrowLeftOutlined aria-hidden="true" className="text-[11px]" />
      {children}
    </Link>
  )
}

interface RunbookPageShellProps {
  runbook: RunbookDto
  spaceId: string
  projectName: string
  activeTab: RunbookTab
  menuItems: MenuProps['items']
  actions: ReactNode
  notices: ReactNode
  children: ReactNode
}

export default function RunbookPageShell({ runbook, spaceId, projectName, activeTab, menuItems, actions, notices, children }: RunbookPageShellProps) {
  const basePath = buildRunbookPath(spaceId, projectName, runbook.id)
  const published = hasPublishedRunbookVersion(runbook)

  return (
    <div className="sq-page-enter flex h-full min-h-0 flex-col">
      <div className="shrink-0">
        <ProjectPageHeader
          breadcrumb={<RunbookBackLink to={buildRunbooksPath(spaceId, projectName)} />}
          title={<span title={runbook.name}>{runbook.name}</span>}
          badge={
            <p aria-live="polite" className={`m-0 inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium text-[var(--sq-text-secondary)] ${published ? 'bg-[var(--sq-success-soft)]' : 'bg-[var(--sq-bg-subtle)]'}`}>
              <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${published ? 'bg-[var(--sq-success)]' : 'bg-[var(--sq-text-quaternary)]'}`} />
              {runbook.publishedSnapshot ? `Published version ${runbook.publishedSnapshot.version}` : published ? 'Published' : 'Unpublished'}
            </p>
          }
          description={Boolean(runbook.tags?.length) && <span className="mt-1 flex max-h-16 flex-wrap gap-1.5 overflow-y-auto [&_.sq-chip]:max-w-full">
            {runbook.tags.map((tag) => <StatusChip key={tag} tone="neutral" dot={false}><span className="truncate" title={tag}>{tag}</span></StatusChip>)}
          </span>}
          actions={
            <>
              {actions}
              <RowMenu items={menuItems} label="Runbook actions" />
            </>
          }
        />
        <nav aria-label="Runbook tabs" className="flex overflow-x-auto border-b border-[var(--sq-border-hairline)] px-3 sm:px-4">
          {tabs.map(({ key, label, suffix }) => {
            const active = key === activeTab
            return (
              <Link key={key} to={`${basePath}${suffix}`} aria-current={active ? 'page' : undefined}
                className={`relative shrink-0 px-3.5 py-3 text-[13.5px] transition-colors ${active ? 'font-semibold text-[var(--sq-accent-text)]' : 'font-medium text-[var(--sq-text-tertiary)] hover:text-[var(--sq-text-primary)]'}`}>
                {label}
                {active && <span aria-hidden="true" className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-[var(--sq-accent)]" />}
              </Link>
            )
          })}
        </nav>
        {notices}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </div>
  )
}
