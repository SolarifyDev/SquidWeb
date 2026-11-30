import type { GetProjectSummariesResponseData, ProjectDashboardEnvironment, ProjectDashboardItem, ProjectSummaryProject } from 'pages/apis/project';
import { matchesQuery } from 'components/listPage/listModel';

// Pure logic behind the Projects page: group × environment grid, filters, paging across groups, avatars.

export const PROJECTS_PAGE_SIZE = 50;

export interface ProjectsFilter {
  query: string;
  groupIds: number[];
  environmentIds: number[];
}

export interface ProjectRowView {
  id: number;
  name: string;
  slug: string;
  isDisabled: boolean;
  cells: Record<number, ProjectDashboardItem[]>;
}

export interface ProjectGroupView {
  id: number;
  name: string;
  description: string;
  environments: ProjectDashboardEnvironment[];
  rows: ProjectRowView[];
}

// Paused/Suspended wait on a person, who may answer from another page — keep refreshing for them too.
const IN_FLIGHT = new Set(['Pending', 'Executing', 'Cancelling', 'Paused', 'Suspended']);

function completedAt(item: ProjectDashboardItem): number {
  return item.completedTime ? Date.parse(item.completedTime) || 0 : Number.POSITIVE_INFINITY;
}

// Newest first; a deployment still running (no completion time) is the newest of all.
export function deploymentsByCell(items: ProjectDashboardItem[]): Map<string, ProjectDashboardItem[]> {
  const cells = new Map<string, ProjectDashboardItem[]>();

  for (const item of items) {
    const key = cellKey(item.projectId, item.environmentId);
    cells.set(key, [...(cells.get(key) ?? []), item]);
  }

  cells.forEach((list) => list.sort((a, b) => completedAt(b) - completedAt(a)));
  return cells;
}

export function cellKey(projectId: number, environmentId: number): string {
  return `${projectId}-${environmentId}`;
}

function groupColumns(environmentIds: number[], environments: ProjectDashboardEnvironment[], filter: ProjectsFilter): ProjectDashboardEnvironment[] {
  return environments.filter((environment) => environmentIds.includes(environment.id) && (filter.environmentIds.length === 0 || filter.environmentIds.includes(environment.id)));
}

function projectRow(project: ProjectSummaryProject, columns: ProjectDashboardEnvironment[], cells: Map<string, ProjectDashboardItem[]>): ProjectRowView {
  const rowCells = Object.fromEntries(columns.map((environment) => [environment.id, cells.get(cellKey(project.id, environment.id)) ?? []]));
  return { id: project.id, name: project.name, slug: project.slug, isDisabled: project.isDisabled, cells: rowCells };
}

// A query naming the group keeps every project in it; otherwise projects match by name.
export function buildProjectGroups(data: GetProjectSummariesResponseData, filter: ProjectsFilter): ProjectGroupView[] {
  const cells = deploymentsByCell(data.items ?? []);
  const hasQuery = filter.query.trim().length > 0;

  return (data.groups ?? [])
    .filter((group) => filter.groupIds.length === 0 || filter.groupIds.includes(group.id))
    .map((group) => {
      const columns = groupColumns(group.environmentIds ?? [], data.environments ?? [], filter);
      const groupMatches = hasQuery && matchesQuery(filter.query, group.name);
      const projects = (group.projects ?? []).filter((project) => groupMatches || matchesQuery(filter.query, project.name, project.slug));
      return { id: group.id, name: group.name, description: group.description ?? '', environments: columns, rows: projects.map((project) => projectRow(project, columns, cells)) };
    })
    .filter((group) => group.rows.length > 0 || !hasQuery);
}

export function projectCount(groups: ProjectGroupView[]): number {
  return groups.reduce((sum, group) => sum + group.rows.length, 0);
}

// Pages count projects, not groups: a group split across pages shows on both with its own slice.
export function pageGroups(groups: ProjectGroupView[], page: number, pageSize: number = PROJECTS_PAGE_SIZE): ProjectGroupView[] {
  const total = projectCount(groups);
  const start = (page - 1) * pageSize;
  const end = start + pageSize;
  const isLastPage = end >= total;
  let cursor = 0;

  return groups.flatMap((group) => {
    const first = cursor;
    cursor += group.rows.length;

    if (group.rows.length === 0) return first >= start && (first < end || isLastPage) ? [group] : [];

    const rows = group.rows.slice(Math.max(0, start - first), Math.max(0, end - first));
    return rows.length > 0 ? [{ ...group, rows }] : [];
  });
}

export function hasDeploymentsInFlight(items: ProjectDashboardItem[]): boolean {
  return items.some((item) => IN_FLIGHT.has(item.state));
}

export function projectInitials(name: string): string {
  const words = name.trim().split(/[\s_\-.]+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

const AVATAR_TONES = ['#0d80d8', '#00874d', '#7c3aed', '#d97706', '#0891b2', '#db2777', '#4f46e5', '#0f766e'];

// Stable per name, so a project keeps its colour everywhere.
export function projectTone(name: string): string {
  const hash = Array.from(name).reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 7);
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

export function activeFilterCount(filter: ProjectsFilter): number {
  return (filter.groupIds.length > 0 ? 1 : 0) + (filter.environmentIds.length > 0 ? 1 : 0);
}

// "Deploying…" while it runs; otherwise when it finished.
export function cellTimeLabel(item: ProjectDashboardItem, formatRelative: (iso: string) => string): string {
  if (item.state === 'Pending') return 'Queued';
  if (item.state === 'Cancelling') return 'Cancelling…';
  if (item.state === 'Paused' || item.state === 'Suspended') return 'Waiting for response';
  if (item.state === 'Executing' || !item.completedTime) return 'Deploying…';
  return formatRelative(item.completedTime);
}

export function projectNameProblem(name: string, existingNames: string[]): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'Give the project a name.';
  if (trimmed.length > 200) return 'Keep the name under 200 characters.';
  if (existingNames.some((existing) => existing.toLowerCase() === trimmed.toLowerCase())) return `A project named “${trimmed}” already exists.`;
  return null;
}
