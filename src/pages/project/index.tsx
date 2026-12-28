import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ImportOutlined, LeftOutlined, PlusOutlined, ProjectOutlined, RightOutlined } from '@ant-design/icons';
import PageContainer from 'components/PageContainer';
import { EmptyState, ListHeader, ListSearch, NoMatches } from 'components/listPage/ListPage';
import { rangeLabel } from 'components/listPage/listModel';
import { lazyDialog } from 'components/ui/lazyDialog';
import { useGradualCount } from 'components/ui/useGradualRows';
import { useSpace, type SpaceInfo } from 'contexts/SpaceContext';
import { getProjectSummaries, type GetProjectSummariesResponseData, type ProjectDto } from 'pages/apis/project';
import type { ProjectGroupDto } from 'pages/apis/projectGroup';
import { peekViewCache, writeViewCache } from 'utils/readCache';
import { ProjectFilters } from './ProjectFilters';
import { ProjectsGrid, ProjectsSkeleton } from './ProjectsGrid';
import { PROJECTS_PAGE_SIZE, buildProjectGroups, hasDeploymentsInFlight, pageGroups, projectCount, type ProjectsFilter } from './projectsModel';

const loadAddProjectModal = () => import('./AddProjectModal').then((m) => m.AddProjectModal);
const loadAddProjectGroupModal = () => import('./AddProjectGroupModal').then((m) => m.AddProjectGroupModal);
const AddProjectModal = lazyDialog(loadAddProjectModal);
const AddProjectGroupModal = lazyDialog(loadAddProjectGroupModal);

const EMPTY_DATA: GetProjectSummariesResponseData = { groups: [], environments: [], items: [] };
const LIVE_POLL_MS = 5000;
const IDLE_POLL_MS = 30000;

// ── Data ─────────────────────────────────────────────────────────────────────

// Loads once with a delayed calm skeleton, hydrates instantly from SWR cache on revisit,
// then refreshes quietly: every 5 s while something deploys, every 30 s otherwise, never in a hidden tab.
function useProjectSummaries(spaceId: number) {
  const cacheKey = `projects:${spaceId}`;
  const cached = peekViewCache<GetProjectSummariesResponseData>(cacheKey);
  const [data, setData] = useState<GetProjectSummariesResponseData>(() => cached ?? EMPTY_DATA);
  const [loading, setLoading] = useState(() => !cached);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async (silent = false) => {
    try {
      const fresh = await getProjectSummaries(
        { spaceId },
        silent ? { silentLoading: true } : undefined,
      );
      writeViewCache(cacheKey, fresh);
      setData(fresh);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [spaceId, cacheKey]);

  useEffect(() => {
    const warm = peekViewCache<GetProjectSummariesResponseData>(cacheKey);
    if (warm) {
      setData(warm);
      setLoading(false);
      void load(true);
    } else {
      setLoading(true);
      void load(false);
    }
  }, [load, cacheKey]);

  const poll = useCallback(() => load(true), [load]);
  const live = hasDeploymentsInFlight(data.items ?? []);
  useQuietPolling(poll, live ? LIVE_POLL_MS : IDLE_POLL_MS);

  return { data, loading, failed, live, reload: () => load(false) };
}

function useQuietPolling(refresh: () => Promise<void>, intervalMs: number) {
  useEffect(() => {
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, intervalMs);
    const onVisible = () => { if (!document.hidden) void refresh(); };

    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [refresh, intervalMs]);
}

// ── Per-browser view preferences ─────────────────────────────────────────────

function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}

function useStoredState<T>(key: string, fallback: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => readStored(key, fallback));

  useEffect(() => { setValue(readStored(key, fallback)); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (next: T) => {
    setValue(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* private mode */ }
  };

  return [value, update];
}

function useCollapsedGroups(spaceSlug: string): [Set<number>, (groupId: number) => void] {
  const [stored, setStored] = useStoredState<{ ids: number[] }>(`squid:projectsCollapsed:${spaceSlug}`, { ids: [] });
  const collapsed = useMemo(() => new Set(stored.ids), [stored.ids]);

  const toggle = (groupId: number) => setStored({ ids: collapsed.has(groupId) ? stored.ids.filter((id) => id !== groupId) : [...stored.ids, groupId] });

  return [collapsed, toggle];
}

// Query and page live in the URL, so Back from a project returns to the same view.
function useQueryAndPage() {
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);

  const set = (next: { q?: string; page?: number }) => {
    const updated = new URLSearchParams(params);
    const q = next.q ?? query;
    const p = next.page ?? (next.q !== undefined ? 1 : page);

    if (q) updated.set('q', q); else updated.delete('q');
    if (p > 1) updated.set('page', String(p)); else updated.delete('page');
    setParams(updated, { replace: true });
  };

  return { query, page, setQuery: (q: string) => set({ q }), setPage: (p: number) => set({ page: p }) };
}

// ── Page ─────────────────────────────────────────────────────────────────────

const Projects: React.FC = () => {
  const { space } = useSpace();
  return <ProjectsInSpace key={space.id} space={space} />;
};

function ProjectsInSpace({ space }: { space: SpaceInfo }) {
  const navigate = useNavigate();
  const { data, loading, failed, live, reload } = useProjectSummaries(space.id);
  const { query, page, setQuery, setPage } = useQueryAndPage();
  const [savedFilter, setSavedFilter] = useStoredState<Omit<ProjectsFilter, 'query'>>(`squid:projectsFilter:${space.slug}`, { groupIds: [], environmentIds: [] });
  const [collapsed, toggleGroup] = useCollapsedGroups(space.slug);
  const [addProjectGroupId, setAddProjectGroupId] = useState<number | null>(null);
  const [showAddGroup, setShowAddGroup] = useState(false);
  const [createdGroups, setCreatedGroups] = useState<ProjectGroupDto[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  // A typed letter shows at once; the grid follows.
  const appliedQuery = useDeferredValue(query);
  const allGroups = useMemo(() => buildProjectGroups(data, { query: appliedQuery, ...savedFilter }), [data, appliedQuery, savedFilter]);
  const total = projectCount(allGroups);
  const visibleGroups = useMemo(() => pageGroups(allGroups, page, PROJECTS_PAGE_SIZE), [allGroups, page]);
  const shownProjects = useGradualCount(projectCount(visibleGroups));
  const groupOptions = useMemo<ProjectGroupDto[]>(() => {
    const summaryGroups = (data.groups ?? []).map((group) => ({ id: group.id, name: group.name, description: group.description, slug: group.slug, spaceId: space.id }));
    return [...summaryGroups, ...createdGroups.filter((group) => group.spaceId === space.id && !summaryGroups.some((item) => item.id === group.id))];
  }, [data.groups, createdGroups, space.id]);
  const projectNames = useMemo(() => (data.groups ?? []).flatMap((group) => (group.projects ?? []).map((project) => project.name)), [data.groups]);
  const hasAnyProject = projectNames.length > 0 || (data.groups ?? []).length > 0;

  // getProjectSummaries may skip empty groups, so an omitted group proves nothing about deletion. Only a summary that
  // now lists a group makes the optimistic entry redundant; deletions are pruned by the authoritative group read or a
  // space change instead.
  useEffect(() => {
    setCreatedGroups((current) => {
      if (current.length === 0) return current;
      const listed = new Set((data.groups ?? []).map((group) => group.id));
      const next = current.filter((group) => !listed.has(group.id));

      return next.length === current.length ? current : next;
    });
  }, [data.groups]);

  // Groups belong to one space; never carry an entry from the space the user just left.
  useEffect(() => {
    setCreatedGroups((current) => {
      if (current.length === 0) return current;
      const next = current.filter((group) => group.spaceId === space.id);

      return next.length === current.length ? current : next;
    });
  }, [space.id]);

  const changePage = (next: number) => { setPage(next); scrollRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
  const openAddProject = (groupId?: number) => setAddProjectGroupId(groupId ?? groupOptions[0]?.id ?? 0);
  const onProjectCreated = (project: ProjectDto) => navigate(`/${space.slug}/projects/${encodeURIComponent(project.slug || project.name)}`);
  const onGroupCreated = (group: ProjectGroupDto) => {
    setCreatedGroups((current) => [...current.filter((item) => item.id !== group.id), group]);
    setShowAddGroup(false);
    void reload();
  };

  // The Add Project modal reads the groups uncached, so it can prove a locally shown group is gone.
  const onGroupsLoaded = (groups: ProjectGroupDto[]) => {
    const listed = new Set(groups.map((group) => group.id));
    setCreatedGroups((current) => {
      if (current.length === 0) return current;
      const next = current.filter((group) => group.spaceId !== space.id || listed.has(group.id));

      return next.length === current.length ? current : next;
    });
  };

  const actions = (
    <>
      <Link to={`/${space.slug}/projects/import`} className="sq-btn sq-btn-neutral no-underline hover:no-underline"><ImportOutlined />Import</Link>
      <button type="button" className="sq-btn sq-btn-secondary" onClick={() => setShowAddGroup(true)}>Add Project Group</button>
      <button type="button" className="sq-btn sq-btn-primary" onClick={() => openAddProject()}><PlusOutlined />Add Project</button>
    </>
  );

  const renderBody = () => {
    if (loading) return <ProjectsSkeleton />;
    if (failed && !hasAnyProject) return <div className="sq-list-card"><EmptyState icon={<ProjectOutlined />} title="Projects couldn't be loaded" description="The server didn't answer. Check that it's running, then try again." action={<button type="button" className="sq-btn sq-btn-secondary" onClick={() => void reload()}>Try Again</button>} /></div>;
    if (!hasAnyProject) return <div className="sq-list-card"><EmptyState icon={<ProjectOutlined />} title="No projects yet" description="A project is one thing you deploy — a service, a website, a database. Create one, or import projects from Octopus Deploy." action={<div className="flex gap-2"><button type="button" className="sq-btn sq-btn-primary" onClick={() => openAddProject()}><PlusOutlined />Add Project</button><Link to={`/${space.slug}/projects/import`} className="sq-btn sq-btn-neutral no-underline hover:no-underline">Import</Link></div>} /></div>;
    if (visibleGroups.length === 0) return <div className="sq-list-card"><NoMatches query={query || 'these filters'} onClear={() => { setQuery(''); setSavedFilter({ groupIds: [], environmentIds: [] }); }} /></div>;

    return <ProjectsGrid groups={pageGroups(visibleGroups, 1, shownProjects)} spaceSlug={space.slug} collapsed={collapsed} onToggleGroup={toggleGroup} onFilterGroup={setQuery} onAddProject={openAddProject} />;
  };

  return (
    <PageContainer>
      <div ref={scrollRef} className="scroll-mt-6" />
      <ListHeader title="Projects" description="Everything you deploy, grouped by team or product, with the latest release in each environment." actions={actions} />

      <div className="mb-4 flex flex-wrap items-center gap-2.5 rounded-[13px] border border-black/[0.075] bg-white px-3.5 py-2.5 shadow-card">
        <ListSearch value={query} onChange={setQuery} placeholder="Search projects or project groups…" />
        <ProjectFilters filter={{ query, ...savedFilter }} groups={groupOptions} environments={data.environments ?? []} onChange={({ groupIds, environmentIds }) => { setSavedFilter({ groupIds, environmentIds }); setPage(1); }} />
        {live ? <span className="sq-projects-live" title="Refreshing every few seconds while deployments run"><span className="sq-projects-live-dot" />Live</span> : null}
        <Pager page={page} total={total} onChange={changePage} />
      </div>

      {renderBody()}

      <AddProjectModal open={addProjectGroupId !== null} spaceId={space.id} spaceSlug={space.slug} groups={groupOptions} defaultGroupId={addProjectGroupId ?? undefined} existingNames={projectNames} onClose={() => setAddProjectGroupId(null)} onCreated={onProjectCreated} onGroupsLoaded={onGroupsLoaded} />
      <AddProjectGroupModal open={showAddGroup} spaceId={space.id} existingNames={groupOptions.map((group) => group.name)} onClose={() => setShowAddGroup(false)} onCreated={onGroupCreated} />
    </PageContainer>
  );
};

// "1–50 of 459 projects ‹ ›" at the toolbar's right, like Octopus.
function Pager({ page, total, onChange }: { page: number; total: number; onChange: (page: number) => void }) {
  const last = Math.max(1, Math.ceil(total / PROJECTS_PAGE_SIZE));

  if (total === 0) return null;

  return (
    <nav className="ml-auto flex items-center gap-2 text-[12.5px] text-slate-500" aria-label="Pagination">
      <span className="tabular-nums">{total <= PROJECTS_PAGE_SIZE ? `${total} ${total === 1 ? 'project' : 'projects'}` : `${rangeLabel(page, PROJECTS_PAGE_SIZE, total)} projects`}</span>
      {total > PROJECTS_PAGE_SIZE ? (
        <>
          <button type="button" className="sq-btn sq-btn-square" aria-label="Previous page" disabled={page <= 1} onClick={() => onChange(page - 1)}><LeftOutlined style={{ fontSize: 11 }} /></button>
          <button type="button" className="sq-btn sq-btn-square" aria-label="Next page" disabled={page >= last} onClick={() => onChange(page + 1)}><RightOutlined style={{ fontSize: 11 }} /></button>
        </>
      ) : null}
    </nav>
  );
}

export default Projects;
