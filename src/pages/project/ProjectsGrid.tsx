import React from 'react';
import { Link } from 'react-router-dom';
import { Tooltip } from 'antd';
import { EditOutlined, PlusOutlined, RightOutlined } from '@ant-design/icons';
import type { ProjectDashboardEnvironment, ProjectDashboardItem } from 'pages/apis/project';
import { DeploymentStatusIcon, deploymentStatusLabel, deploymentStatusTone } from 'components/deployments/DeploymentStatusIcon';
import { useDelayedLoading } from 'components/ui/SmoothLoading';
import { formatRelativeTime } from 'pages/project-detail/releaseDetailModel';
import { cellTimeLabel, type ProjectGroupView, type ProjectRowView } from './projectsModel';
import './projects.css';

const PROJECT_COL = 276;
const ENV_COL = 'minmax(204px, 256px)';

interface GridContext {
  spaceSlug: string;
  collapsed: Set<number>;
  onToggleGroup: (groupId: number) => void;
  onFilterGroup: (groupName: string) => void;
  onAddProject: (groupId: number) => void;
}

export function ProjectsGrid({ groups, ...context }: { groups: ProjectGroupView[] } & GridContext) {
  return (
    <div className="space-y-4">
      {groups.map((group, index) => <GroupCard key={group.id} group={group} index={index} context={context} />)}
    </div>
  );
}

// ── Group card ───────────────────────────────────────────────────────────────

function GroupCard({ group, index, context }: { group: ProjectGroupView; index: number; context: GridContext }) {
  const open = !context.collapsed.has(group.id);

  return (
    <section className="sq-list-card sq-projects-group" style={{ animationDelay: `${Math.min(index, 6) * 35}ms` }}>
      <GroupHeader group={group} open={open} context={context} />
      {open ? <GroupBody group={group} context={context} /> : null}
    </section>
  );
}

function GroupHeader({ group, open, context }: { group: ProjectGroupView; open: boolean; context: GridContext }) {
  return (
    <header className="sq-projects-group-head group">
      <button
        type="button"
        className="sq-projects-chevron"
        aria-expanded={open}
        aria-label={`${open ? 'Collapse' : 'Expand'} ${group.name}`}
        onClick={() => context.onToggleGroup(group.id)}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" style={{ transform: open ? 'none' : 'rotate(-90deg)' }} aria-hidden>
          <path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6z" />
        </svg>
      </button>
      <Tooltip title={group.description || `Filter to ${group.name}`} mouseEnterDelay={0.4}>
        <button type="button" className="sq-projects-group-name" onClick={() => context.onFilterGroup(group.name)}>
          {group.name}
        </button>
      </Tooltip>
      <span className="sq-projects-count">{group.rows.length}</span>
      {group.description ? (
        <span className="hidden md:inline-block min-w-0 truncate text-[12.5px] text-[#8a8a93]">
          {group.description}
        </span>
      ) : null}
      <div className="ml-auto flex items-center gap-1">
        <button
          type="button"
          className="sq-btn sq-btn-quiet sq-btn-sm sq-projects-edit"
          onClick={() => context.onAddProject(group.id)}
        >
          <PlusOutlined style={{ fontSize: 11 }} />
          <span>Add project</span>
        </button>
        <Link
          to={`/${context.spaceSlug}/projects/project-groups/${group.id}`}
          className="sq-btn sq-btn-icon sq-projects-edit"
          aria-label={`Edit ${group.name}`}
        >
          <EditOutlined />
        </Link>
      </div>
    </header>
  );
}

function GroupBody({ group, context }: { group: ProjectGroupView; context: GridContext }) {
  if (group.rows.length === 0) return <EmptyGroup group={group} onAdd={() => context.onAddProject(group.id)} />;

  const columns = `${PROJECT_COL}px ${group.environments.map(() => ENV_COL).join(' ')}`;

  return (
    <div className="overflow-x-auto">
      <div className="sq-projects-head grid" style={{ gridTemplateColumns: columns }}>
        <div className="sq-projects-sticky-head px-5">Project</div>
        {group.environments.map((environment) => (
          <div key={environment.id} className="flex items-center gap-1.5 truncate px-3.5" title={environment.name}>
            <span className="h-1.5 w-1.5 flex-shrink-0 rounded-full bg-slate-300" aria-hidden="true" />
            <span className="truncate">{environment.name}</span>
          </div>
        ))}
      </div>
      {group.environments.length === 0 ? <NoEnvironments /> : null}
      {group.rows.map((row) => (
        <ProjectRow
          key={row.id}
          row={row}
          environments={group.environments}
          columns={columns}
          spaceSlug={context.spaceSlug}
        />
      ))}
    </div>
  );
}

function EmptyGroup({ group, onAdd }: { group: ProjectGroupView; onAdd: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3 px-5 py-5 text-[13px] text-[#71717a]">
      <span>No projects in {group.name} yet.</span>
      <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={onAdd}>
        <PlusOutlined />Add Project
      </button>
    </div>
  );
}

function NoEnvironments() {
  return <div className="px-5 pb-2 pt-3 text-[12.5px] text-slate-400">This group&apos;s projects use a lifecycle with no environments yet.</div>;
}

// ── Project row & unified monochrome architectural emblem ────────────────────

function ProjectRow({ row, environments, columns, spaceSlug }: { row: ProjectRowView; environments: ProjectDashboardEnvironment[]; columns: string; spaceSlug: string }) {
  const projectPath = `/${spaceSlug}/projects/${encodeURIComponent(row.slug || row.name)}`;

  return (
    <div className="sq-projects-row group/row grid items-center" style={{ gridTemplateColumns: columns }} data-disabled={row.isDisabled || undefined}>
      <Link to={projectPath} className="sq-projects-name sq-projects-sticky-col flex min-w-0 items-center gap-3.5 px-5 py-3.5">
        <ProjectAvatar name={row.name} size={34} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            <span className="sq-projects-title truncate" title={row.name}>{row.name}</span>
            {row.isDisabled ? (
              <span className="sq-chip flex-shrink-0" style={{ background: '#f3f4f6', color: '#6b7280' }}>
                Disabled
              </span>
            ) : null}
          </div>
        </div>
        <RightOutlined className="sq-projects-row-arrow flex-shrink-0 text-[10px]" aria-hidden="true" />
      </Link>
      {environments.map((environment) => (
        <DeploymentsCell
          key={environment.id}
          items={row.cells[environment.id] ?? []}
          environment={environment}
          projectPath={projectPath}
        />
      ))}
    </div>
  );
}

/**
 * Unified, restrained monochrome Project Emblem (Octopus-inspired calm slate mark):
 * Avoids noisy rainbow letter avatars across multi-project dashboards while elevating
 * cleanly into Squid Ocean Blue on row hover.
 */
export function ProjectAvatar({ name: _name, size = 34 }: { name: string; size?: number }) {
  const iconSize = Math.round(size * 0.52);

  return (
    <span
      className="sq-projects-avatar"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 20 20"
        width={iconSize}
        height={iconSize}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="2.75" y="3.25" width="14.5" height="13.5" rx="3" />
        <path d="M2.75 7.25h14.5" />
        <circle cx="5.4" cy="5.25" r="0.6" fill="currentColor" stroke="none" />
        <circle cx="7.7" cy="5.25" r="0.6" fill="currentColor" stroke="none" />
        <path d="M6.25 11.25h4.25" />
        <path d="M6.25 13.75h7.5" />
      </svg>
    </span>
  );
}

// ── Deployment cell ──────────────────────────────────────────────────────────

function DeploymentsCell({ items, environment, projectPath }: { items: ProjectDashboardItem[]; environment: ProjectDashboardEnvironment; projectPath: string }) {
  if (items.length === 0) {
    return (
      <div className="flex items-center gap-2 px-3.5 py-3 text-[12.5px] text-slate-300 select-none">
        <span className="inline-block h-[1px] w-3.5 rounded-full bg-slate-200/90" aria-hidden="true" />
        <span className="sr-only">Not deployed</span>
      </div>
    );
  }

  const showChannel = items.length > 1;

  return (
    <div className="flex flex-col gap-0.5 px-2 py-2">
      {items.map((item, index) => (
        <DeploymentEntry
          key={`${item.deploymentId ?? 'x'}-${item.channelId ?? 'x'}-${index}`}
          item={item}
          environment={environment}
          projectPath={projectPath}
          showChannel={showChannel}
        />
      ))}
    </div>
  );
}

function deploymentHint(item: ProjectDashboardItem, environment: ProjectDashboardEnvironment): string {
  const label = deploymentStatusLabel(deploymentStatusTone(item.state, { hasWarnings: item.hasWarningsOrErrors }));
  const when = item.completedTime ? ` · ${new Date(item.completedTime).toLocaleString()}` : '';
  return `${item.releaseVersion} to ${environment.name}: ${label}${when}`;
}

function DeploymentEntry({ item, environment, projectPath, showChannel }: { item: ProjectDashboardItem; environment: ProjectDashboardEnvironment; projectPath: string; showChannel: boolean }) {
  const content = <DeploymentEntryContent item={item} showChannel={showChannel} />;
  const canOpen = typeof item.deploymentId === 'number' && item.deploymentId > 0;
  const href = `${projectPath}/releases/${encodeURIComponent(item.releaseVersion)}/deployments/${item.deploymentId}`;

  return (
    <Tooltip title={deploymentHint(item, environment)} placement="top" mouseEnterDelay={0.35}>
      {canOpen ? <Link to={href} className="sq-projects-cell">{content}</Link> : <div className="sq-projects-cell">{content}</div>}
    </Tooltip>
  );
}

function DeploymentEntryContent({ item, showChannel }: { item: ProjectDashboardItem; showChannel: boolean }) {
  return (
    <>
      <DeploymentStatusIcon tone={deploymentStatusTone(item.state, { hasWarnings: item.hasWarningsOrErrors })} size={25} />
      <span className="flex min-w-0 flex-col">
        {showChannel && item.channelName ? (
          <span className="truncate text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-400">
            {item.channelName}
          </span>
        ) : null}
        <span className="sq-projects-version truncate tabular-nums">{item.releaseVersion}</span>
        <span className="truncate text-[11.5px] text-[#8a8a93]">{cellTimeLabel(item, (iso) => formatRelativeTime(iso))}</span>
      </span>
    </>
  );
}

// ── Loading ──────────────────────────────────────────────────────────────────

export function ProjectsSkeleton() {
  const revealed = useDelayedLoading(true, 150);

  return (
    <div
      className="relative min-h-[220px] overflow-hidden rounded-[14px] transition-opacity duration-300 ease-out"
      style={{
        opacity: revealed ? 1 : 0,
        background: revealed ? 'var(--sq-bg-surface, #ffffff)' : 'transparent',
        border: revealed ? '1px solid var(--sq-border-hairline, rgba(15, 23, 42, 0.065))' : '1px solid transparent',
        boxShadow: revealed ? 'var(--sq-shadow-card)' : 'none',
      }}
      aria-busy="true"
      aria-label="Loading projects"
    >
      <div className="sq-loading-sheen" style={{ opacity: revealed ? 1 : 0 }} aria-hidden="true" />
      <div className="sq-projects-group-head"><span className="sq-skeleton h-3.5 w-32" /></div>
      {[0, 1, 2].map((row) => (
        <div key={row} className="sq-projects-row grid items-center" style={{ gridTemplateColumns: `${PROJECT_COL}px repeat(2, 220px)` }}>
          <div className="flex items-center gap-3.5 px-5 py-3.5"><span className="sq-skeleton h-8 w-8 rounded-[10px]" /><span className="sq-skeleton h-3" style={{ width: 96 + ((row * 23) % 60) }} /></div>
          {[0, 1].map((col) => <div key={col} className="flex items-center gap-2.5 px-3.5 py-3.5"><span className="sq-skeleton h-6 w-6 rounded-md" /><span className="sq-skeleton h-3 w-24" /></div>)}
        </div>
      ))}
    </div>
  );
}
