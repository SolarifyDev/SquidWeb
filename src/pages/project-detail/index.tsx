import React, { Suspense, useEffect, useMemo, useState } from "react";
import { ProjectAvatar } from 'pages/project/ProjectAvatar';
import { Outlet, useLocation, useParams, Link } from "react-router-dom";
import { PageFallback } from "components/ui/PageFallback";
import { subscribeProjectUpdated, ProjectDto } from "pages/apis/project";
import { getProjectGroups, ProjectGroupDto } from "pages/apis/projectGroup";
import { addRecentProject } from "utils/recentProjects";
import { isProjectFavorited, subscribeFavoriteProjects, toggleFavoriteProject } from "utils/favoriteProjects";
import { SidebarDivider, SidebarNavLink } from "components/ui/SidebarNav";
import { prefetchProjectSiblingRoutes } from "routes/prefetch";
import { peekViewCache, writeViewCache } from "utils/readCache";
import { useSpace } from "contexts/SpaceContext";
import { decidesOf } from "pages/project-access/accessModel";
import { useMyProjectPermissions } from "pages/project-access/useMyProjectPermissions";
import { AppPageLink } from "./AppPageLink";
import { ProjectContext, findProject } from "./ProjectContext";

// ── Monochrome Minimalist Nav Icons (15px, crisp Apple/Octopus line weight) ──

const NavSvg: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="w-[15px] h-[15px]" aria-hidden="true">
    {children}
  </svg>
);

const ArrowLeftIcon = () => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5 flex-shrink-0">
    <path d="M12.5 5L7.5 10l5 5" />
  </svg>
);

const StarIcon = ({ filled }: { filled: boolean }) => (
  <svg viewBox="0 0 24 24" className="w-4 h-4" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <polygon points="12 2.8 14.9 8.7 21.4 9.6 16.7 14.2 17.8 20.6 12 17.6 6.2 20.6 7.3 14.2 2.6 9.6 9.1 8.7 12 2.8" />
  </svg>
);

const OverviewIcon = () => (
  <NavSvg>
    <rect x="3" y="3" width="6" height="6" rx="1.5" />
    <rect x="11" y="3" width="6" height="6" rx="1.5" />
    <rect x="3" y="11" width="6" height="6" rx="1.5" />
    <rect x="11" y="11" width="6" height="6" rx="1.5" />
  </NavSvg>
);

const ProcessIcon = () => (
  <NavSvg>
    <circle cx="5" cy="5.5" r="2" />
    <circle cx="15" cy="10" r="2" />
    <circle cx="5" cy="14.5" r="2" />
    <path d="M7 5.5h2.5a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H7M11.5 10H13" />
  </NavSvg>
);

const RunbooksIcon = () => (
  <NavSvg>
    <path d="M4.5 3.8A1.8 1.8 0 0 1 6.3 2h9.2v14.2H6.3a1.8 1.8 0 0 0-1.8 1.8V3.8Z" />
    <path d="M4.5 16.2A1.8 1.8 0 0 1 6.3 14.4h9.2M8.8 6.8l3.2 2.2-3.2 2.2V6.8Z" />
  </NavSvg>
);

const ChannelsIcon = () => (
  <NavSvg>
    <circle cx="5.5" cy="5" r="2" />
    <circle cx="14.5" cy="5" r="2" />
    <circle cx="10" cy="15" r="2" />
    <path d="M5.5 7v1.5A2.5 2.5 0 0 0 8 11h4a2.5 2.5 0 0 0 2.5-2.5V7M10 11v2" />
  </NavSvg>
);

const ReleasesIcon = () => (
  <NavSvg>
    <path d="M10.4 3.4H5.2A1.8 1.8 0 0 0 3.4 5.2v5.2c0 .48.19.94.53 1.27l5.4 5.4a1.8 1.8 0 0 0 2.54 0l4.9-4.9a1.8 1.8 0 0 0 0-2.54l-5.4-5.4a1.8 1.8 0 0 0-1.27-.53Z" />
    <circle cx="7" cy="7" r="1" fill="currentColor" stroke="none" />
  </NavSvg>
);

const TriggersIcon = () => (
  <NavSvg>
    <path d="M11.5 2.5 4 11h5.5l-1 6.5L16 9h-5.5l1-6.5Z" />
  </NavSvg>
);

const SlidersIcon = () => (
  <NavSvg>
    <path d="M3.5 6h13M3.5 10h13M3.5 14h13" />
    <circle cx="7.5" cy="6" r="1.5" fill="var(--sq-bg-canvas)" />
    <circle cx="13" cy="10" r="1.5" fill="var(--sq-bg-canvas)" />
    <circle cx="8.5" cy="14" r="1.5" fill="var(--sq-bg-canvas)" />
  </NavSvg>
);

const BracesIcon = () => (
  <NavSvg>
    <path d="M7 4c-1.4 0-2 .8-2 2v2c0 1.2-.6 2-1.5 2 .9 0 1.5.8 1.5 2v2c0 1.2.6 2 2 2M13 4c1.4 0 2 .8 2 2v2c0 1.2.6 2 1.5 2-.9 0-1.5.8-1.5 2v2c0 1.2-.6 2-2 2" />
  </NavSvg>
);

const LayersIcon = () => (
  <NavSvg>
    <path d="M10 3.5 3.5 7 10 10.5 16.5 7 10 3.5Z" />
    <path d="M3.5 10.5 10 14l6.5-3.5M3.5 13.8 10 17.3l6.5-3.5" />
  </NavSvg>
);

const ListIcon = () => (
  <NavSvg>
    <path d="M7 5.5h9.5M7 10h9.5M7 14.5h9.5" />
    <circle cx="4" cy="5.5" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="4" cy="10" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="4" cy="14.5" r="0.9" fill="currentColor" stroke="none" />
  </NavSvg>
);

const EyeIcon = () => (
  <NavSvg>
    <path d="M2.5 10s2.8-4.5 7.5-4.5S17.5 10 17.5 10s-2.8 4.5-7.5 4.5S2.5 10 2.5 10Z" />
    <circle cx="10" cy="10" r="2.1" />
  </NavSvg>
);

const TasksIcon = () => (
  <NavSvg>
    <rect x="3.5" y="3.5" width="13" height="13" rx="2.2" />
    <path d="m7 10.2 2 2 4-4.2" />
  </NavSvg>
);

const GearIcon = () => (
  <NavSvg>
    <circle cx="10" cy="10" r="2.6" />
    <path d="M10 3.3v1.5M10 15.2v1.5M3.3 10h1.5M15.2 10h1.5M5.3 5.3l1.1 1.1M13.6 13.6l1.1 1.1M14.7 5.3l-1.1 1.1M6.4 13.6l-1.1 1.1" />
  </NavSvg>
);

const PeopleIcon = () => (
  <NavSvg>
    <circle cx="7.5" cy="7" r="2.6" />
    <path d="M2.8 16c.3-2.6 2.2-4.2 4.7-4.2s4.4 1.6 4.7 4.2M13 4.6a2.6 2.6 0 0 1 0 4.8M14.6 12.2c1.6.6 2.5 1.9 2.7 3.8" />
  </NavSvg>
);

const GitBranchIcon = () => (
  <NavSvg>
    <circle cx="6" cy="5" r="2" />
    <circle cx="6" cy="15" r="2" />
    <circle cx="14.5" cy="8" r="2" />
    <path d="M6 7v6M14.5 10a4 4 0 0 1-4 4H8" />
  </NavSvg>
);

// ── Classic Octopus × Squid Layered Nav (crisp dividers, calm open rail) ─────

interface NavSectionDef {
  id: string;
  items: Array<{ label: string; path: string; icon: React.ReactNode }>;
}

const ACCESS_PATH = "access";

const navSections: NavSectionDef[] = [
  {
    id: "deployments",
    items: [
      { label: "Deployments", path: "deployments", icon: <OverviewIcon /> },
      { label: "Process", path: "deployments/process", icon: <ProcessIcon /> },
      { label: "Channels", path: "deployments/channels", icon: <ChannelsIcon /> },
      { label: "Releases", path: "releases", icon: <ReleasesIcon /> },
      { label: "Triggers", path: "triggers", icon: <TriggersIcon /> },
      { label: "Settings", path: "deployments/settings", icon: <SlidersIcon /> },
    ],
  },
  {
    id: "runbooks",
    items: [
      { label: "Runbooks", path: "operations/runbooks", icon: <RunbooksIcon /> },
    ],
  },
  {
    id: "variables",
    items: [
      { label: "Project Variables", path: "variables", icon: <BracesIcon /> },
      { label: "Variable Sets", path: "variables/library", icon: <LayersIcon /> },
      { label: "All Variables", path: "variables/all", icon: <ListIcon /> },
      { label: "Variable Preview", path: "variables/preview", icon: <EyeIcon /> },
    ],
  },
  {
    id: "operations",
    items: [
      { label: "Tasks", path: "tasks", icon: <TasksIcon /> },
    ],
  },
  {
    id: "settings",
    items: [
      { label: "Project Settings", path: "settings", icon: <GearIcon /> },
      { label: "Access", path: ACCESS_PATH, icon: <PeopleIcon /> },
      { label: "Version Control", path: "settings/versioncontrol", icon: <GitBranchIcon /> },
    ],
  },
];

// ── Component ─────────────────────────────────────────────────────────────────

const ProjectDetail: React.FC = () => {
  const location = useLocation();
  const { spaceId, projectName } = useParams<{ spaceId: string; projectName: string }>();
  const { space } = useSpace();
  const currentSpaceSlug = spaceId ?? "Spaces-1";
  const projectScope = `${space.id}:${projectName ?? ""}`;
  const projectCacheKey = projectName ? `project-shell:${currentSpaceSlug}:${projectName}` : "";
  const cachedShell = projectCacheKey
    ? peekViewCache<{ project: ProjectDto | null; projectGroup: ProjectGroupDto | null }>(projectCacheKey)
    : undefined;
  const [projectData, setProjectData] = useState<{ scope: string; project: ProjectDto | null; projectGroup: ProjectGroupDto | null } | null>(() =>
    cachedShell?.project != null && cachedShell.project.spaceId === space.id
      ? { scope: projectScope, project: cachedShell.project, projectGroup: cachedShell.projectGroup ?? null }
      : null,
  );
  const scopedProjectData = projectData?.scope === projectScope ? projectData : null;
  const project = scopedProjectData?.project ?? null;
  const projectGroup = scopedProjectData?.projectGroup ?? null;
  const missing = scopedProjectData?.project === null;
  const projectKey = project?.slug || projectName || "";

  const [isFavorite, setIsFavorite] = useState(() => isProjectFavorited(currentSpaceSlug, projectKey));

  useEffect(() => prefetchProjectSiblingRoutes(), []);

  useEffect(() => {
    const syncFavorite = () => setIsFavorite(isProjectFavorited(currentSpaceSlug, projectKey));
    syncFavorite();
    return subscribeFavoriteProjects(syncFavorite);
  }, [currentSpaceSlug, projectKey]);

  useEffect(() => {
    if (!projectName) return;
    const cached = projectCacheKey
      ? peekViewCache<{ project: ProjectDto | null; projectGroup: ProjectGroupDto | null }>(projectCacheKey)
      : undefined;
    const warm = cached?.project != null && cached.project.spaceId === space.id ? cached : undefined;
    if (warm?.project) {
      setProjectData({ scope: projectScope, project: warm.project, projectGroup: warm.projectGroup ?? null });
    }

    let cancelled = false;
    const config = warm ? { silentLoading: true } : undefined;
    const groupsRequest = getProjectGroups({ pageSize: 1000, spaceId: space.id }, config).catch(() => null);

    findProject(projectName, config, space.id)
      .then(async (found) => {
        if (cancelled) return;
        setProjectData({ scope: projectScope, project: found, projectGroup: null });
        if (!found) return;

        const groups = await groupsRequest;
        if (cancelled || !groups) return;

        const group = groups.projectGroups.find((g) => g.id === found.projectGroupId && g.spaceId === space.id) ?? null;
        setProjectData((current) => current?.scope === projectScope && current.project?.id === found.id
          ? { ...current, projectGroup: group }
          : current);
        if (projectCacheKey) writeViewCache(projectCacheKey, { project: found, projectGroup: group });
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [projectName, projectCacheKey, projectScope, space.id]);

  const { mine: held, reload: reloadMine } = useMyProjectPermissions(project?.id);
  const mine = missing ? null : held;
  const showsAccess = decidesOf(mine) !== "no";
  const projectContextValue = useMemo(
    () => ({ project, projectGroup, mine, reloadMine }),
    [project, projectGroup, mine, reloadMine],
  );

  useEffect(() => {
    if (!project || !spaceId) return;
    addRecentProject(spaceId, { name: project.name, group: projectGroup?.name });
  }, [project, projectGroup, spaceId]);

  useEffect(() => subscribeProjectUpdated((updatedProject) => {
    setProjectData((current) => current?.scope === projectScope && current.project?.id === updatedProject.id
      && updatedProject.spaceId === space.id
      ? { ...current, project: updatedProject }
      : current);
  }), [projectScope, space.id]);

  const encodedProjectName = encodeURIComponent(projectName ?? "");
  const base = `/${spaceId}/projects/${encodedProjectName}`;

  const currentSubPath = (() => {
    const segments = location.pathname.split("/").filter(Boolean);
    const projectsIndex = segments.indexOf("projects");

    if (projectsIndex < 0 || projectsIndex + 1 >= segments.length) return "";

    let rest = segments.slice(projectsIndex + 2);
    if (rest[0] === "project-detail") {
      rest = rest.slice(1);
    }

    return rest.join("/");
  })();

  const activeNavPath = navSections
    .flatMap((section) => section.items)
    .map((item) => item.path)
    .filter((path) => currentSubPath === path || currentSubPath.startsWith(`${path}/`))
    .sort((a, b) => b.length - a.length)[0];

  const isRunbookLayout = /^operations\/runbooks\/\d+(?:\/|$)/.test(currentSubPath);
  const isActive = (path: string) => activeNavPath === path;
  const displayName = project?.name || projectName || "";

  const handleToggleFavorite = () => {
    if (!displayName) return;
    const next = toggleFavoriteProject(currentSpaceSlug, {
      name: displayName,
      slug: project?.slug || projectName || displayName,
    });
    setIsFavorite(next);
  };

  return (
    <ProjectContext.Provider value={projectContextValue}>
      <div className="flex h-full min-h-0 flex-col bg-[var(--sq-bg-canvas)]">
        {/* ── Classic Octopus × Squid Full-Width Project Banner ─────────────── */}
        <div className="flex-shrink-0 px-5 pt-4 pb-3.5">
          <div className="mb-2 flex items-center justify-between gap-3">
          <nav aria-label="Breadcrumb" className="min-w-0">
            <ol className="m-0 p-0 list-none flex items-center gap-1.5 text-[12px] text-[var(--sq-text-tertiary)]">
              <li>
                <Link
                  to={`/${spaceId}/projects`}
                  className="inline-flex items-center gap-1 text-[var(--sq-accent-text)] hover:underline font-medium no-underline transition-colors"
                >
                  <ArrowLeftIcon />
                  <span>Projects</span>
                </Link>
              </li>
              {projectGroup && (
                <>
                  <li aria-hidden="true" className="text-[var(--sq-text-quaternary)]">/</li>
                  <li className="min-w-0 truncate text-[var(--sq-text-tertiary)]" title={projectGroup.name}>
                    {projectGroup.name}
                  </li>
                </>
              )}
            </ol>
          </nav>
            {project ? <AppPageLink key={project.id} spaceSlug={currentSpaceSlug} projectId={project.id} /> : null}
          </div>

          <div className="flex items-center gap-3">
            <Link
              to={`${base}/settings`}
              title="Project settings"
              className="flex-shrink-0 no-underline group"
            >
              <ProjectAvatar name={displayName} size={38} />
            </Link>

            <div className="min-w-0 flex items-center gap-2">
              <h2
                className="m-0 text-[19px] font-semibold tracking-[-0.02em] text-[var(--sq-text-primary)] truncate leading-snug"
                title={displayName}
              >
                {displayName}
              </h2>
              {project?.isDisabled === true ? (
                <span className="inline-flex items-center rounded-full bg-black/[0.06] px-2 py-0.5 text-[11px] font-medium text-[var(--sq-text-secondary)]">
                  Disabled
                </span>
              ) : null}
              <button
                type="button"
                aria-label={`${isFavorite ? "Remove" : "Add"} project ${displayName} ${isFavorite ? "from" : "to"} favorites`}
                aria-pressed={isFavorite}
                title={isFavorite ? "Remove from Favorites" : "Add to Favorites"}
                onClick={handleToggleFavorite}
                className={[
                  "flex-shrink-0 w-7 h-7 rounded-lg border-0 bg-transparent flex items-center justify-center transition-colors cursor-pointer",
                  isFavorite
                    ? "text-amber-400 hover:bg-amber-400/10 hover:text-amber-500"
                    : "text-[var(--sq-text-quaternary)] hover:bg-[var(--sq-bg-hover)] hover:text-[var(--sq-text-secondary)]",
                ].join(" ")}
              >
                <StarIcon filled={isFavorite} />
              </button>
            </div>
          </div>
        </div>

        {/* ── Open Layered Navigation + Unified Elevated Rounded Surface Sheet ── */}
        <div className="flex flex-1 min-h-0 max-md:flex-col">
          {/* 223px + parent 1px border-l = exact 224px alignment with floating DeploySidebar */}
          <aside
            aria-label="Project navigation"
            className="w-[223px] flex-shrink-0 h-full overflow-y-auto px-3 pb-6 pt-0.5 max-md:h-auto max-md:w-full max-md:overflow-x-auto max-md:pb-2"
          >
            <nav aria-label="Project navigation" className="max-md:flex max-md:w-max">
              {navSections.map((section, sectionIdx) => (
                <React.Fragment key={section.id}>
                  {sectionIdx > 0 && <SidebarDivider className="max-md:hidden" />}
                  <div className="max-md:flex">
                    {section.items.filter((item) => item.path !== ACCESS_PATH || showsAccess).map((item) => (
                      <SidebarNavLink
                        key={item.path}
                        to={`${base}/${item.path}`}
                        active={isActive(item.path)}
                        icon={item.icon}
                      >
                        {item.label}
                      </SidebarNavLink>
                    ))}
                  </div>
                </React.Fragment>
              ))}
            </nav>
          </aside>

          {/* Unified rounded-top-left surface sheet (exact Octopus × Squid pattern) */}
          <div className={`sq-project-sheet flex-1 min-w-0 min-h-0 [scrollbar-gutter:stable] rounded-tl-[16px] border-t border-l border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] ${isRunbookLayout ? 'overflow-hidden' : 'overflow-y-auto'}`}>
            <Suspense fallback={<PageFallback />}>
              <Outlet />
            </Suspense>
          </div>
        </div>
      </div>
    </ProjectContext.Provider>
  );
};

export default ProjectDetail;
