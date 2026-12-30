import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useUnsavedChanges } from 'contexts/UnsavedChangesContext';
import { useNavigate } from 'react-router-dom';
import { CloseOutlined, SearchOutlined } from '@ant-design/icons';
import { useSpace } from 'contexts/SpaceContext';
import { getProjects, type ProjectDto } from 'pages/apis/project';
import { getProjectGroups } from 'pages/apis/projectGroup';
import { addRecentProject, getRecentProjects, type RecentProject } from 'utils/recentProjects';
import { fuzzyMatch, pageEntries, rankEntries, type MatchRange, type SearchEntry } from './search/searchModel';
import { SearchRow, SectionTitle } from './search/SearchRows';
import './search/search.css';

type SearchTab = 'everything' | 'projects';

const PROJECT_PAGE_SIZE = 50;
const SEARCH_DEBOUNCE_MS = 160;

interface Row {
  key: string;
  entry: SearchEntry;
  ranges: MatchRange[];
}

// ── Data ─────────────────────────────────────────────────────────────────────

// Server-side project search (scales to hundreds of projects), debounced while typing.
function useProjectResults(open: boolean, query: string, spaceId: number) {
  const [projects, setProjects] = useState<ProjectDto[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    const handle = window.setTimeout(() => {
      setLoading(true);
      getProjects({ keyword: query || undefined, spaceId, pageSize: PROJECT_PAGE_SIZE }, { silentLoading: true })
        .then((res) => { if (!cancelled) { setProjects(res.projects ?? []); setTotal(res.count ?? 0); } })
        .catch(() => { if (!cancelled) { setProjects([]); setTotal(0); } })
        .finally(() => { if (!cancelled) setLoading(false); });
    }, query ? SEARCH_DEBOUNCE_MS : 0);

    return () => { cancelled = true; window.clearTimeout(handle); };
  }, [open, query, spaceId]);

  return { projects, total, loading };
}

// Group names and every searchable resource, refreshed quietly each time the search opens.
function useSearchContext(open: boolean, spaceId: number, spaceSlug: string) {
  const [groupNames, setGroupNames] = useState<Record<number, string>>({});
  const [resources, setResources] = useState<SearchEntry[]>([]);
  const [recent, setRecent] = useState<RecentProject[]>([]);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    setRecent(getRecentProjects(spaceSlug));
    getProjectGroups({ spaceId, pageSize: 1000 }, { silentLoading: true }).then((res) => { if (!cancelled) setGroupNames(Object.fromEntries((res.projectGroups ?? []).map((group) => [group.id, group.name]))); }).catch(() => {});
    import('./search/searchSources').then((sources) => sources.loadResourceEntries(spaceId, spaceSlug)).then((entries) => { if (!cancelled) setResources(entries); }).catch(() => {});

    return () => { cancelled = true; };
  }, [open, spaceId, spaceSlug]);

  return { groupNames, resources, recent };
}

function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent);
}

function useSearchShortcut(focus: () => void) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;

      const isCmdOrCtrlK = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k';
      if (isCmdOrCtrlK) {
        event.preventDefault();
        focus();
        return;
      }

      const target = event.target as HTMLElement | null;
      const isEditing = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable === true;
      if (!event.ctrlKey || event.code !== 'Space' || isEditing) return;

      event.preventDefault();
      focus();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [focus]);
}

function useCloseOnOutsideClick(ref: React.RefObject<HTMLElement>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: MouseEvent) => { if (ref.current && !ref.current.contains(event.target as Node)) close(); };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [ref, open, close]);
}

// ── Rows ─────────────────────────────────────────────────────────────────────

function projectEntry(spaceSlug: string, name: string, slug: string | undefined, group: string | undefined, keyPrefix: string): SearchEntry {
  return { key: `${keyPrefix}:${slug || name}`, kind: 'project', title: name, subtitle: group ?? '', path: `/${spaceSlug}/projects/${encodeURIComponent(slug || name)}` };
}

// Once every project is loaded, drop recents that were renamed, deleted or belong to another server.
function existingRecent(recent: RecentProject[], projects: ProjectDto[], total: number): RecentProject[] {
  if (projects.length === 0 || projects.length < total) return recent;

  const names = new Set(projects.map((project) => project.name));
  return recent.filter((item) => names.has(item.name));
}

function rowsFor(entries: SearchEntry[], query: string): Row[] {
  return entries.map((entry) => ({ key: entry.key, entry, ranges: fuzzyMatch(query, entry.title)?.ranges ?? [] }));
}

// ── Component ────────────────────────────────────────────────────────────────

const ProjectSearchPalette: React.FC = () => {
  const navigate = useNavigate();
  const { confirmNavigation } = useUnsavedChanges();
  const { space } = useSpace();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeRowRef = useRef<HTMLButtonElement>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<SearchTab>('projects');
  const [activeIndex, setActiveIndex] = useState(-1);

  const trimmed = query.trim();
  const searching = trimmed.length > 0;
  const { projects, total, loading } = useProjectResults(open, trimmed, space.id);
  const { groupNames, resources, recent } = useSearchContext(open, space.id, space.slug);

  const projectRows = useMemo(() => rowsFor(projects.map((project) => projectEntry(space.slug, project.name, project.slug, groupNames[project.projectGroupId], 'project')), trimmed), [projects, groupNames, space.slug, trimmed]);
  const recentRows = useMemo(() => (searching ? [] : rowsFor(existingRecent(recent, projects, total).map((item) => projectEntry(space.slug, item.name, undefined, item.group, 'recent')), '')), [recent, searching, space.slug, projects, total]);

  const everything = useMemo(() => (searching ? rankEntries([...pageEntries(space.slug), ...resources, ...projectRows.map((row) => row.entry)], trimmed, Number.MAX_SAFE_INTEGER) : []), [searching, space.slug, resources, projectRows, trimmed]);
  const everythingRows = useMemo<Row[]>(() => everything.slice(0, PROJECT_PAGE_SIZE).map((entry) => ({ key: entry.key, entry, ranges: entry.match.ranges })), [everything]);

  const rows = tab === 'projects' ? [...recentRows, ...projectRows] : everythingRows;

  useEffect(() => { setActiveIndex(searching ? 0 : -1); }, [trimmed, tab]); // eslint-disable-line react-hooks/exhaustive-deps
  // Braces matter: scrollIntoView returns a Promise in newer browsers, and an effect may only return a cleanup function.
  useEffect(() => { activeRowRef.current?.scrollIntoView({ block: 'nearest' }); }, [activeIndex]);

  const close = useCallback(() => setOpen(false), []);
  const focusSearch = useCallback(() => { inputRef.current?.focus(); setOpen(true); }, []);
  const shortcutLabel = useMemo(() => (isMacPlatform() ? '⌘K' : 'Ctrl K'), []);
  useSearchShortcut(focusSearch);
  useCloseOnOutsideClick(containerRef, open, close);

  const select = (entry: SearchEntry) => {
    setOpen(false);
    setQuery('');
    inputRef.current?.blur();
    confirmNavigation(() => {
      if (entry.kind === 'project') addRecentProject(space.slug, { name: entry.title, group: entry.subtitle || undefined });
      navigate(entry.path);
    });
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') { setOpen(false); inputRef.current?.blur(); return; }
    if (event.key === 'Tab' && open) { event.preventDefault(); setTab((current) => (current === 'projects' ? 'everything' : 'projects')); return; }
    if (!open) setOpen(true);
    if (rows.length === 0) return;

    if (event.key === 'ArrowDown') { event.preventDefault(); setActiveIndex((index) => Math.min(index + 1, rows.length - 1)); }
    if (event.key === 'ArrowUp') { event.preventDefault(); setActiveIndex((index) => Math.max(index - 1, 0)); }
    if (event.key === 'Enter' && rows[Math.max(activeIndex, 0)]) select(rows[Math.max(activeIndex, 0)].entry);
  };

  const renderRows = (list: Row[], offset: number) => list.map((row, index) => (
    <SearchRow key={row.key} id={`sq-search-${offset + index}`} ref={offset + index === activeIndex ? activeRowRef : undefined} kind={row.entry.kind} title={row.entry.title} subtitle={row.entry.subtitle} ranges={row.ranges} active={offset + index === activeIndex} onHover={() => setActiveIndex(offset + index)} onSelect={() => select(row.entry)} />
  ));

  return (
    <div ref={containerRef} className="relative flex-shrink-0">
      {open ? <div className="sq-search-backdrop" onClick={close} aria-hidden /> : null}
      <div className="sq-search-box" data-open={open}>
        <SearchOutlined className="flex-shrink-0 text-slate-400" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls="sq-search-results"
          aria-activedescendant={activeIndex >= 0 ? `sq-search-${activeIndex}` : undefined}
          aria-label="Search"
          autoComplete="off"
          spellCheck={false}
          value={query}
          placeholder="Search projects, targets, settings…"
          onChange={(event) => { setQuery(event.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
        />
        {query ? <button type="button" className="sq-btn sq-btn-icon !h-7 !w-7" aria-label="Clear search" onClick={() => { setQuery(''); inputRef.current?.focus(); }}><CloseOutlined style={{ fontSize: 11 }} /></button> : open ? null : <kbd className="sq-search-hint">{shortcutLabel}</kbd>}
      </div>

      {open ? (
        <div className="sq-search-panel" role="dialog" aria-label="Search">
          <div className="sq-search-tabs" role="tablist">
            <TabButton label="Everything" count={everything.length} selected={tab === 'everything'} onClick={() => setTab('everything')} />
            <TabButton label="Projects" count={total} selected={tab === 'projects'} onClick={() => setTab('projects')} />
          </div>

          <div id="sq-search-results" role="listbox" className="max-h-[min(64vh,520px)] overflow-y-auto p-1.5">
            {tab === 'projects' ? <ProjectsTab searching={searching} query={trimmed} recentRows={recentRows} projectRows={projectRows} total={total} loading={loading} renderRows={renderRows} /> : <EverythingTab searching={searching} query={trimmed} rows={everythingRows} total={everything.length} renderRows={renderRows} />}
          </div>

          <div className="sq-search-footer" aria-hidden>
            <span><kbd>↑</kbd><kbd>↓</kbd>move</span>
            <span><kbd>↵</kbd>open</span>
            <span><kbd>Tab</kbd>switch tab</span>
            <span><kbd>Esc</kbd>close</span>
          </div>

          {loading ? <div className="absolute inset-x-0 top-0 h-[2px] overflow-hidden bg-blue-100/70"><div className="absolute inset-y-0 w-[45%] rounded-full bg-squid-blue animate-indeterminate" /></div> : null}
        </div>
      ) : null}
    </div>
  );
};

function TabButton({ label, count, selected, onClick }: { label: string; count: number; selected: boolean; onClick: () => void }) {
  return (
    <button type="button" role="tab" aria-selected={selected} className="sq-search-tab" onMouseDown={(event) => event.preventDefault()} onClick={onClick}>
      {label}
      <span className="sq-search-count">{count}</span>
    </button>
  );
}

interface ProjectsTabProps {
  searching: boolean;
  query: string;
  recentRows: Row[];
  projectRows: Row[];
  total: number;
  loading: boolean;
  renderRows: (rows: Row[], offset: number) => React.ReactNode;
}

function ProjectsTab({ searching, query, recentRows, projectRows, total, loading, renderRows }: ProjectsTabProps) {
  if (searching && projectRows.length === 0) return loading ? <div className="py-10" /> : <NoResults query={query} hint="Try the Everything tab to search environments, targets, accounts and pages." />;

  return (
    <>
      {recentRows.length > 0 ? <><SectionTitle title="Recently viewed" />{renderRows(recentRows, 0)}</> : null}
      <SectionTitle title={searching ? `${total} ${total === 1 ? 'result' : 'results'} for “${query}”` : 'All projects'} note={!searching && total > projectRows.length ? `Showing ${projectRows.length} of ${total}` : undefined} />
      {projectRows.length > 0 ? renderRows(projectRows, recentRows.length) : loading ? <div className="py-6" /> : <div className="px-3 py-6 text-[13px] text-slate-400">No projects yet.</div>}
    </>
  );
}

function EverythingTab({ searching, query, rows, total, renderRows }: { searching: boolean; query: string; rows: Row[]; total: number; renderRows: (rows: Row[], offset: number) => React.ReactNode }) {
  if (!searching) return <div className="px-4 py-8 text-center text-[13px] leading-5 text-slate-400">Type to search pages, projects, environments, deployment targets, accounts, certificates, feeds, lifecycles and variable sets.</div>;
  if (rows.length === 0) return <NoResults query={query} />;

  return (
    <>
      <SectionTitle title={`${total} ${total === 1 ? 'result' : 'results'} for “${query}”`} note={total > rows.length ? `Showing the best ${rows.length}` : undefined} />
      {renderRows(rows, 0)}
    </>
  );
}

function NoResults({ query, hint }: { query: string; hint?: string }) {
  return (
    <div className="px-4 py-8 text-center">
      <div className="text-[14px] font-medium text-slate-700">Nothing matches “{query}”</div>
      <div className="mt-1 text-[12.5px] text-slate-400">{hint ?? 'Check the spelling or try fewer letters.'}</div>
    </div>
  );
}

export default ProjectSearchPalette;
