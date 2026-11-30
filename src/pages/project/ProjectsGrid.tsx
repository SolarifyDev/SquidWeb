import React from 'react';
import { Link } from 'react-router-dom';
import { Tooltip } from 'antd';
import { EditOutlined, PlusOutlined } from '@ant-design/icons';
import type { ProjectDashboardEnvironment, ProjectDashboardItem } from 'pages/apis/project';
import { DeploymentStatusIcon, deploymentStatusLabel, deploymentStatusTone } from 'components/deployments/DeploymentStatusIcon';
import { formatRelativeTime } from 'pages/project-detail/releaseDetailModel';
import { cellTimeLabel, projectInitials, projectTone, type ProjectGroupView, type ProjectRowView } from './projectsModel';
import './projects.css';

const PROJECT_COL = 240;
const ENV_COL = 'minmax(180px, 240px)';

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
    <section className="sq-list-card sq-projects-group" style={{ animationDelay: `${Math.min(index, 6) * 30}ms` }}>
      <GroupHeader group={group} open={open} context={context} />
      {open ? <GroupBody group={group} context={context} /> : null}
    </section>
  );
}

function GroupHeader({ group, open, context }: { group: ProjectGroupView; open: boolean; context: GridContext }) {
  return (
    <header className="sq-projects-group-head group">
      <button type="button" className="sq-projects-chevron" aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${group.name}`} onClick={() => context.onToggleGroup(group.id)}>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" style={{ transform: open ? 'none' : 'rotate(-90deg)' }} aria-hidden><path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6z" /></svg>
      </button>
      <Tooltip title={group.description || `Show only ${group.name}`} mouseEnterDelay={0.4}>
        <button type="button" className="sq-projects-group-name" onClick={() => context.onFilterGroup(group.name)}>{group.name}</button>
      </Tooltip>
      <span className="sq-projects-count">{group.rows.length}</span>
      <Link to={`/${context.spaceSlug}/projects/project-groups/${group.id}`} className="sq-btn sq-btn-icon sq-projects-edit" aria-label={`Edit ${group.name}`}><EditOutlined /></Link>
    </header>
  );
}

function GroupBody({ group, context }: { group: ProjectGroupView; context: GridContext }) {
  if (group.rows.length === 0) return <EmptyGroup group={group} onAdd={() => context.onAddProject(group.id)} />;

  const columns = `${PROJECT_COL}px ${group.environments.map(() => ENV_COL).join(' ')}`;

  return (
    <div className="overflow-x-auto">
      <div className="sq-projects-head grid" style={{ gridTemplateColumns: columns }}>
        <div className="px-4">Project</div>
        {group.environments.map((environment) => <div key={environment.id} className="truncate px-3" title={environment.name}>{environment.name}</div>)}
      </div>
      {group.environments.length === 0 ? <NoEnvironments /> : null}
      {group.rows.map((row) => <ProjectRow key={row.id} row={row} environments={group.environments} columns={columns} spaceSlug={context.spaceSlug} />)}
    </div>
  );
}

function EmptyGroup({ group, onAdd }: { group: ProjectGroupView; onAdd: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-4 text-[13px] text-slate-500">
      <span>No projects in {group.name} yet.</span>
      <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={onAdd}><PlusOutlined />Add Project</button>
    </div>
  );
}

function NoEnvironments() {
  return <div className="px-4 pb-1 pt-2 text-[12.5px] text-slate-400">This group's projects use a lifecycle with no environments yet.</div>;
}

// ── Project row ──────────────────────────────────────────────────────────────

function ProjectRow({ row, environments, columns, spaceSlug }: { row: ProjectRowView; environments: ProjectDashboardEnvironment[]; columns: string; spaceSlug: string }) {
  const projectPath = `/${spaceSlug}/projects/${encodeURIComponent(row.slug || row.name)}`;

  return (
    <div className="sq-projects-row grid items-center" style={{ gridTemplateColumns: columns }} data-disabled={row.isDisabled || undefined}>
      <Link to={projectPath} className="sq-projects-name flex min-w-0 items-center gap-3 px-4 py-3">
        <ProjectAvatar name={row.name} />
        <span className="truncate" title={row.name}>{row.name}</span>
        {row.isDisabled ? <span className="sq-chip flex-shrink-0" style={{ background: '#f1f5f9', color: '#64748b' }}>Disabled</span> : null}
      </Link>
      {environments.map((environment) => <DeploymentsCell key={environment.id} items={row.cells[environment.id] ?? []} environment={environment} projectPath={projectPath} />)}
    </div>
  );
}

export function ProjectAvatar({ name, size = 32 }: { name: string; size?: number }) {
  const tone = projectTone(name);
  return <span className="sq-projects-avatar" style={{ width: size, height: size, color: tone, background: `${tone}14`, boxShadow: `inset 0 0 0 1px ${tone}26` }} aria-hidden>{projectInitials(name)}</span>;
}

// ── Deployment cell ──────────────────────────────────────────────────────────

function DeploymentsCell({ items, environment, projectPath }: { items: ProjectDashboardItem[]; environment: ProjectDashboardEnvironment; projectPath: string }) {
  if (items.length === 0) return <div className="px-3 py-3 text-[12.5px] text-slate-300">Not deployed</div>;

  const showChannel = items.length > 1;

  return (
    <div className="flex flex-col gap-0.5 px-1.5 py-1.5">
      {items.map((item, index) => <DeploymentEntry key={`${item.deploymentId ?? 'x'}-${item.channelId ?? 'x'}-${index}`} item={item} environment={environment} projectPath={projectPath} showChannel={showChannel} />)}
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
      <DeploymentStatusIcon tone={deploymentStatusTone(item.state, { hasWarnings: item.hasWarningsOrErrors })} size={24} />
      <span className="flex min-w-0 flex-col">
        {showChannel && item.channelName ? <span className="truncate text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-400">{item.channelName}</span> : null}
        <span className="sq-projects-version truncate">{item.releaseVersion}</span>
        <span className="truncate text-xs text-slate-400">{cellTimeLabel(item, (iso) => formatRelativeTime(iso))}</span>
      </span>
    </>
  );
}

// ── Loading ──────────────────────────────────────────────────────────────────

export function ProjectsSkeleton() {
  return (
    <div className="sq-list-card" aria-busy="true" aria-label="Loading projects">
      <div className="sq-projects-group-head"><span className="sq-skeleton h-3.5 w-32" /></div>
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="sq-projects-row grid items-center" style={{ gridTemplateColumns: `${PROJECT_COL}px repeat(2, 220px)` }}>
          <div className="flex items-center gap-3 px-4 py-3"><span className="sq-skeleton h-8 w-8 rounded-lg" /><span className="sq-skeleton h-3" style={{ width: 90 + ((row * 23) % 60) }} /></div>
          {[0, 1].map((col) => <div key={col} className="flex items-center gap-2.5 px-3 py-3"><span className="sq-skeleton h-6 w-6" /><span className="sq-skeleton h-3 w-24" /></div>)}
        </div>
      ))}
    </div>
  );
}
