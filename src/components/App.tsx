import { Suspense, lazy, useState, useRef, useEffect } from "react";
import routes, { prefetchRoute, type RouteConfig } from "../routes";
import { prefetchDeployWorkspaceRoutes } from "../routes/prefetch";
import { Link, Route, Routes, useLocation, Navigate, useNavigate, Outlet, matchPath } from "react-router-dom";
import DeploySidebar from "./DeploySidebar";
import { useHoverIntent, type HoverIntentHandlers } from "./useHoverIntent";
import "./deployFlyout.css";
import TopProgressBar from "./TopProgressBar";
import SpaceSwitcherDropdown from "./SpaceSwitcherDropdown";
import ProjectSearchPalette from "./ProjectSearchPalette";
import AssistantPanel from "./assistant/AssistantPanel";
import squidLogo from "assets/squid-logo.webp";
import { PageErrorBoundary } from "./ui/PageErrorBoundary";
import { PageFallback } from "./ui/PageFallback";
import { SpaceContext, SpaceInfo } from "../contexts/SpaceContext";
import { PermissionProvider, usePermissions } from "../contexts/PermissionContext";
import { useUnsavedChanges } from "../contexts/UnsavedChangesContext";
import { useTheme, type ThemePreference } from "../contexts/ThemeContext";
import { getSpaces, SpaceDto } from "pages/apis/space";
import {
  clearAuthSession,
  clearPendingSignInReason,
  getAuthUser,
  getMustChangePassword,
  isAuthenticated as hasAuthSession,
  peekPendingSignInReason,
} from "utils/auth";
import { clearAllReadCaches } from "utils/readCache";
import { rememberHomeSide } from "utils/homeSide";
import { canOpenApps, onlyPublishesApps } from "pages/apps/access";

const SignInPage = lazy(() => import("pages/signin"));
const ChangePasswordPage = lazy(() => import("pages/account/ChangePasswordPage"));
const SecretSlotPage = lazy(() => import("pages/secrets"));
const PackageUploadPage = lazy(() => import("pages/uploads"));
const AddSpaceModal = lazy(() => import("./spaces/AddSpaceModal").then((m) => ({ default: m.AddSpaceModal })));

function renderRoutes(routes: RouteConfig[]): React.ReactNode {
  return routes.map((route) => {
    const element = route.redirect ? (
      <Navigate to={route.redirect} replace />
    ) : route.component ? (
      <route.component />
    ) : route.children ? (
      <Outlet />
    ) : undefined;

    return (
      <Route key={route.path} path={route.path} element={element}>
        {route.children && renderRoutes(route.children)}
      </Route>
    );
  });
}

// ── Minimalist SVG icons ─────────────────────────────────────────────────────

const DeployIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      fill="currentColor"
      d="M7.5 10.2C7.5 8.43269 8.89911 7 10.625 7C12.3509 7 13.75 8.43269 13.75 10.2C13.75 11.9673 12.3509 13.4 10.625 13.4C8.89911 13.4 7.5 11.9673 7.5 10.2ZM24.6875 9.2C22.9616 9.2 21.5625 10.6327 21.5625 12.4V27.6C21.5625 31.1346 18.7643 34 15.3125 34C11.8607 34 9.0625 31.1346 9.0625 27.6V18.2C9.0625 17.3163 9.76206 16.6 10.625 16.6C11.4879 16.6 12.1875 17.3163 12.1875 18.2V27.6C12.1875 29.3673 13.5866 30.8 15.3125 30.8C17.0384 30.8 18.4375 29.3673 18.4375 27.6V12.4C18.4375 8.86538 21.2357 6 24.6875 6C28.1393 6 30.9375 8.86538 30.9375 12.4V21.8C30.9375 22.6837 30.2379 23.4 29.375 23.4C28.5121 23.4 27.8125 22.6837 27.8125 21.8V12.4C27.8125 10.6327 26.4134 9.2 24.6875 9.2ZM26.25 29.8C26.25 28.0327 27.6491 26.6 29.375 26.6C31.1009 26.6 32.5 28.0327 32.5 29.8C32.5 31.5673 31.1009 33 29.375 33C27.6491 33 26.25 31.5673 26.25 29.8Z"
    />
  </svg>
);

const AppsIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="1.7" xmlns="http://www.w3.org/2000/svg" className={className}>
    <rect x="3" y="3" width="6.5" height="6.5" rx="1.8" />
    <rect x="12.5" y="3" width="6.5" height="6.5" rx="1.8" />
    <rect x="3" y="12.5" width="6.5" height="6.5" rx="1.8" />
    <rect x="12.5" y="12.5" width="6.5" height="6.5" rx="1.8" />
  </svg>
);

const TasksIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg" className={className}>
    <path
      fill="currentColor"
      d="M5 13C5 11.625 6.0625 10.5 7.5 10.5H10.5C11.875 10.5 13 11.625 13 13V16C13 17.4375 11.875 18.5 10.5 18.5H7.5C6.0625 18.5 5 17.4375 5 16V13ZM5 24C5 22.625 6.0625 21.5 7.5 21.5H10.5C11.875 21.5 13 22.625 13 24V27C13 28.4375 11.875 29.5 10.5 29.5H7.5C6.0625 29.5 5 28.4375 5 27V24ZM18.5 10.5H21.5C22.875 10.5 24 11.625 24 13V16C24 17.4375 22.875 18.5 21.5 18.5H18.5C17.0625 18.5 16 17.4375 16 16V13C16 11.625 17.0625 10.5 18.5 10.5ZM16 24C16 22.625 17.0625 21.5 18.5 21.5H21.5C22.875 21.5 24 22.625 24 24V27C24 28.4375 22.875 29.5 21.5 29.5H18.5C17.0625 29.5 16 28.4375 16 27V24ZM32.5 13H29.5V16H32.5V13ZM29.5 10.5H32.5C33.875 10.5 35 11.625 35 13V16C35 17.4375 33.875 18.5 32.5 18.5H29.5C28.0625 18.5 27 17.4375 27 16V13C27 11.625 28.0625 10.5 29.5 10.5ZM29.5 24V27H32.5V24H29.5ZM27 24C27 22.625 28.0625 21.5 29.5 21.5H32.5C33.875 21.5 35 22.625 35 24V27C35 28.4375 33.875 29.5 32.5 29.5H29.5C28.0625 29.5 27 28.4375 27 27V24Z"
    />
  </svg>
);

const ConfigIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg" className={className}>
    <path
      fill="currentColor"
      d="M20.0078 4C21.0654 4 22.0608 4.125 23.0562 4.3125C23.5539 4.4375 24.4249 4.6875 24.9226 5.5625C25.047 5.8125 25.1093 6.0625 25.1715 6.3125L25.7936 8.75C25.8558 9.0625 26.4779 9.4375 26.8512 9.3125L29.2153 8.625C29.4642 8.5625 29.713 8.5 29.9619 8.5C30.9573 8.5 31.6416 9.125 31.9527 9.5C33.3214 11.0625 34.379 12.875 35.0634 14.875C35.25 15.375 35.4366 16.25 34.8767 17.0625C34.7523 17.3125 34.5657 17.5 34.379 17.6875L32.637 19.4375C32.326 19.6875 32.326 20.375 32.637 20.625L34.379 22.375C34.5657 22.5625 34.7523 22.75 34.8767 23C35.3744 23.8125 35.1878 24.6875 35.0634 25.1875C34.379 27.1875 33.3214 29 31.9527 30.5625C31.6416 30.9375 30.9573 31.5625 29.9619 31.5625C29.713 31.5625 29.4642 31.5 29.2153 31.4375L26.8512 30.6875C26.4779 30.625 25.8558 30.9375 25.7936 31.3125L25.1715 33.75C25.1093 34 25.047 34.25 24.9226 34.5C24.4249 35.375 23.5539 35.625 23.0562 35.75C22.0608 35.9375 21.0654 36 20.0078 36C18.9502 36 17.8925 35.9375 16.8971 35.75C16.3994 35.625 15.5284 35.375 15.0307 34.5C14.9063 34.25 14.8441 34 14.7819 33.75L14.1597 31.3125C14.0975 30.9375 13.4754 30.625 13.1643 30.6875L10.8002 31.4375C10.5514 31.5 10.2403 31.5 9.99146 31.5625C8.99605 31.5625 8.3117 30.9375 8.00064 30.5625C6.63195 29 5.57432 27.1875 4.88998 25.1875C4.76555 24.6875 4.57891 23.8125 5.07662 22.9375C5.20105 22.75 5.38768 22.5 5.57432 22.3125L7.37851 20.625C7.62736 20.375 7.62736 19.6875 7.37851 19.4375L5.57432 17.6875C5.38768 17.5 5.20105 17.3125 5.07662 17.0625C4.57891 16.25 4.76555 15.375 4.88998 14.875C5.57432 12.875 6.63195 11.0625 8.00064 9.5C8.3117 9.125 8.99605 8.5 9.99146 8.5C10.2403 8.5 10.5514 8.5625 10.8002 8.625L13.1643 9.3125C13.4754 9.4375 14.0975 9.0625 14.1597 8.75L14.7819 6.3125C14.8441 6.0625 14.9063 5.8125 15.0307 5.5625C15.5284 4.6875 16.3994 4.4375 16.8971 4.3125C17.8925 4.125 18.9502 4 20.0078 4ZM17.6437 7.25L17.0838 9.4375C16.5861 11.4375 14.2842 12.8125 12.2933 12.25L10.1159 11.5625C9.12047 12.8125 8.3117 14.1875 7.75178 15.6875L9.43154 17.25C10.9247 18.6875 10.9247 21.375 9.43154 22.8125L7.75178 24.375C8.3117 25.875 9.12047 27.25 10.1159 28.5L12.2933 27.8125C14.2842 27.25 16.5861 28.625 17.0838 30.625L17.6437 32.8125C19.1368 33.125 20.8165 33.125 22.3719 32.8125L22.8696 30.625C23.3673 28.625 25.6692 27.25 27.66 27.8125L29.8375 28.5C30.8329 27.25 31.6416 25.875 32.2016 24.375L30.584 22.8125C29.0909 21.375 29.0909 18.6875 30.584 17.25L32.2016 15.6875C31.6416 14.1875 30.8329 12.8125 29.8375 11.5625L27.66 12.25C25.7314 12.8125 23.3673 11.4375 22.8696 9.4375L22.3719 7.25C20.8165 6.9375 19.1368 6.9375 17.6437 7.25ZM17.0215 20C17.0215 21.125 17.5815 22.0625 18.5147 22.625C19.3856 23.1875 20.5677 23.1875 21.5009 22.625C22.3719 22.0625 22.994 21.125 22.994 20C22.994 18.9375 22.3719 18 21.5009 17.4375C20.5677 16.875 19.3856 16.875 18.5147 17.4375C17.5815 18 17.0215 18.9375 17.0215 20ZM20.0078 26C17.8303 26 15.9017 24.875 14.7819 23C13.7242 21.1875 13.7242 18.875 14.7819 17C15.9017 15.1875 17.8303 14 20.0078 14C22.123 14 24.0516 15.1875 25.1715 17C26.2291 18.875 26.2291 21.1875 25.1715 23C24.0516 24.875 22.123 26 20.0078 26Z"
    />
  </svg>
);

const ChevronDownIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg" className={className}>
    <path fill="currentColor" d="M18.5625 29.4375C19.3125 30.25 20.625 30.25 21.375 29.4375L33.375 17.4375C34.1875 16.6875 34.1875 15.375 33.375 14.625C32.625 13.8125 31.3125 13.8125 30.5625 14.625L20 25.1875L9.375 14.625C8.625 13.8125 7.3125 13.8125 6.5625 14.625C5.75 15.375 5.75 16.6875 6.5625 17.4375L18.5625 29.4375Z" />
  </svg>
);

const ChevronRightSmall = () => (
  <svg viewBox="0 0 16 16" fill="currentColor" className="w-3.5 h-3.5 opacity-60" aria-hidden="true">
    <path d="M6.2 3.8 10.4 8l-4.2 4.2V3.8Z" />
  </svg>
);

const SunIcon = () => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4 flex-shrink-0" aria-hidden="true">
    <circle cx="10" cy="10" r="3.4" />
    <path d="M10 2.5v1.6M10 15.9v1.6M2.5 10h1.6M15.9 10h1.6M4.7 4.7l1.1 1.1M14.2 14.2l1.1 1.1M15.3 4.7l-1.1 1.1M5.8 14.2l-1.1 1.1" />
  </svg>
);

const MoonIcon = () => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4 flex-shrink-0" aria-hidden="true">
    <path d="M16.2 11.7A6.5 6.5 0 0 1 8.3 3.8a6.5 6.5 0 1 0 7.9 7.9Z" />
  </svg>
);

const SystemIcon = () => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4 flex-shrink-0" aria-hidden="true">
    <rect x="2.75" y="3.75" width="14.5" height="10" rx="1.8" />
    <path d="M7.5 16.5h5M10 13.75v2.75" />
  </svg>
);

const CheckIcon = () => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true">
    <path d="m3.5 8.3 3 3 6-6.3" />
  </svg>
);

const THEME_OPTIONS: Array<{ value: ThemePreference; label: string; icon: React.ReactNode }> = [
  { value: 'light', label: 'Light', icon: <SunIcon /> },
  { value: 'dark', label: 'Dark', icon: <MoonIcon /> },
  { value: 'system', label: 'System', icon: <SystemIcon /> },
];

// ── Nav item helper ──────────────────────────────────────────────────────────

function NavItem({ to, label, active, hover, children }: { to: string; label: string; active: boolean; hover?: HoverIntentHandlers; children: React.ReactNode }) {
  const handleMouseEnter = () => {
    prefetchRoute(to);
    hover?.onMouseEnter();
  };

  return (
    <Link
      to={to}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={hover?.onMouseLeave}
      onFocus={() => prefetchRoute(to)}
      className={[
        "mx-2 my-1 flex flex-col items-center justify-center h-[52px] rounded-xl font-medium transition-all duration-150 select-none no-underline",
        active
          ? "bg-[var(--sq-bg-surface)] text-[var(--sq-accent-text)] shadow-[var(--sq-shadow-xs)] ring-1 ring-[var(--sq-border-hairline)]"
          : "text-[var(--sq-text-tertiary)] hover:bg-[var(--sq-bg-hover)] hover:text-[var(--sq-text-primary)]",
      ].join(" ")}
    >
      {children}
      <span className="text-[10px] mt-1 leading-none tracking-[0.01em]">{label}</span>
    </Link>
  );
}

// On a project page the Deploy menu floats over the left nav on hover intent.
function useDeployFlyout(enabled: boolean, pathname: string) {
  const { open, close, handlers } = useHoverIntent();

  useEffect(() => { close(); }, [pathname, close]);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, close]);

  return { open: enabled && open, handlers: enabled ? handlers : undefined };
}

type RailSide = "apps" | "deploy" | "tasks";

// The rail follows the person's permissions; the server still decides what each page may show.
function RailEntries({ spaceSlug, deployHomePath, active, deployHover }: { spaceSlug: string; deployHomePath: string; active: RailSide | null; deployHover?: HoverIntentHandlers }) {
  const access = usePermissions();
  const appsOnly = onlyPublishesApps(access);

  return (
    <>
      {canOpenApps(access) ? (
        <NavItem to={`/${spaceSlug}/apps`} label="Apps" active={active === "apps"}>
          <AppsIcon className="w-[22px] h-[22px]" />
        </NavItem>
      ) : null}
      {appsOnly ? null : (
        <>
          <NavItem to={deployHomePath} label="Deploy" active={active === "deploy"} hover={deployHover}>
            <DeployIcon className="w-[22px] h-[22px]" />
          </NavItem>
          <NavItem to="/tasks" label="Tasks" active={active === "tasks"}>
            <TasksIcon className="w-[22px] h-[22px]" />
          </NavItem>
        </>
      )}
    </>
  );
}

function SettingsEntry({ to, active }: { to: string; active: boolean }) {
  if (onlyPublishesApps(usePermissions())) return null;

  return (
    <Link
      to={to}
      title="Settings"
      aria-label="Settings"
      onMouseEnter={() => prefetchRoute(to)}
      onFocus={() => prefetchRoute(to)}
      className={[
        "flex items-center justify-center w-10 h-10 rounded-xl transition-all duration-150",
        active
          ? "bg-[var(--sq-bg-surface)] text-[var(--sq-accent-text)] shadow-[var(--sq-shadow-xs)] ring-1 ring-[var(--sq-border-hairline)]"
          : "text-[var(--sq-text-tertiary)] hover:bg-[var(--sq-bg-hover)] hover:text-[var(--sq-text-primary)]",
      ].join(" ")}
    >
      <ConfigIcon className="w-[21px] h-[21px]" />
    </Link>
  );
}

// ── App ──────────────────────────────────────────────────────────────────────

function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const { confirmNavigation } = useUnsavedChanges();
  const { preference: themePreference, setPreference: setThemePreference } = useTheme();
  const isAuthenticated = hasAuthSession();
  const mustChangePassword = getMustChangePassword();
  const isSignInRoute = location.pathname.startsWith("/users/sign-in");
  const isChangePasswordRoute = location.pathname.startsWith("/users/change-password");
  const isPersonalSettingsRoute = location.pathname.startsWith("/users/me");
  const isSecretSlotRoute = Boolean(matchPath("/secrets/:slotId", location.pathname));
  const isPackageUploadRoute = Boolean(matchPath("/uploads/:ticket", location.pathname));
  const isImportProjectsPage = Boolean(
    matchPath("/:spaceId/projects/import", location.pathname),
  );
  const isProjectGroupDetailPage = Boolean(
    matchPath("/:spaceId/projects/project-groups/:projectGroupId", location.pathname),
  );

  const [showSpaceSwitcher, setShowSpaceSwitcher] = useState(false);
  const [showAddSpace, setShowAddSpace] = useState(false);
  const spaceSwitcherRef = useRef<HTMLDivElement>(null);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showThemeSubmenu, setShowThemeSubmenu] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const [spaces, setSpaces] = useState<SpaceDto[]>([]);
  const authUser = getAuthUser();
  const userDisplayName = authUser?.displayName || authUser?.userName || "User";
  const userInitial = userDisplayName.trim().charAt(0).toUpperCase() || "U";

  // Canonical space routes always use /Spaces-{id}/...
  const rawSegment = location.pathname.split('/')[1] ?? '';
  const routeSpaceMatch = rawSegment.match(/^Spaces-(\d+)$/i);
  const routeSpaceId = routeSpaceMatch ? parseInt(routeSpaceMatch[1], 10) || 1 : null;
  const matchedSpaceByLegacySlug = spaces.find((space) => space.slug === rawSegment);
  const currentSpaceId = routeSpaceId ?? matchedSpaceByLegacySlug?.id ?? 1;
  const spaceSlug = `Spaces-${currentSpaceId}`;
  const matchedSpace = spaces.find((space) => space.id === currentSpaceId) ?? matchedSpaceByLegacySlug;
  const currentSpace: SpaceInfo = matchedSpace
    ? {
      id: matchedSpace.id,
      slug: `Spaces-${matchedSpace.id}`,
      name: matchedSpace.name,
    }
    : {
      id: currentSpaceId,
      slug: spaceSlug,
      name: spaces.length === 0 ? 'Default' : `Space ${currentSpaceId}`,
    };

  useEffect(() => {
    if (!isAuthenticated) return;
    getSpaces().then(setSpaces).catch(() => {});
    return prefetchDeployWorkspaceRoutes();
  }, [isAuthenticated]);

  useEffect(() => {
    if (!matchedSpaceByLegacySlug) return;
    if (rawSegment === spaceSlug) return;
    const suffix = location.pathname.slice(`/${rawSegment}`.length);
    navigate(`/${spaceSlug}${suffix}${location.search}${location.hash}`, { replace: true });
  }, [location.hash, location.pathname, location.search, matchedSpaceByLegacySlug, navigate, rawSegment, spaceSlug]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowUserMenu(false);
        setShowThemeSubmenu(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const isInsideModalOrDropdown = Boolean(target?.closest('.ant-modal-root') || target?.closest('.ant-select-dropdown'));
      if (isInsideModalOrDropdown) return;
      if (spaceSwitcherRef.current && !spaceSwitcherRef.current.contains(e.target as Node)) {
        setShowSpaceSwitcher(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setShowUserMenu(false);
        setShowThemeSubmenu(false);
      }
    };
    if (showSpaceSwitcher || showUserMenu) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showSpaceSwitcher, showUserMenu]);

  const handleSelectSpace = (space: SpaceDto) => {
    setShowSpaceSwitcher(false);
    confirmNavigation(() => navigate(`/Spaces-${space.id}`));
  };

  const handleCreateSpaceFromSwitcher = (space: SpaceDto) => {
    setSpaces((previous) => {
      const nextMap = new Map<number, SpaceDto>();
      for (const item of previous) nextMap.set(item.id, item);
      nextMap.set(space.id, space);
      return Array.from(nextMap.values()).sort((left, right) => left.name.localeCompare(right.name));
    });
    handleSelectSpace(space);
  };

  const handleLogout = () => {
    clearAllReadCaches();
    clearPendingSignInReason();
    clearAuthSession();
    setShowUserMenu(false);
    setShowThemeSubmenu(false);
    navigate("/users/sign-in", { replace: true });
  };

  const settingsBasePath = `/${spaceSlug}/settings`;
  const deployHomePath = `/${spaceSlug}/projects`;
  const isSettingsActive = location.pathname.startsWith(settingsBasePath) || location.pathname.startsWith("/configuration");
  const isTasksActive = location.pathname.startsWith("/tasks");
  const isAppsActive = Boolean(matchPath("/:spaceId/apps/*", location.pathname));
  const isHome = /^\/(Spaces-\d+\/?)?$/i.test(location.pathname);
  const isDeployActive =
    !isHome &&
    !isPersonalSettingsRoute &&
    !isSettingsActive &&
    !isTasksActive &&
    !isAppsActive;

  const usedSide = isAppsActive ? "apps" : isDeployActive ? "deploy" : null;
  useEffect(() => {
    if (isAuthenticated && routeSpaceId && usedSide) rememberHomeSide(routeSpaceId, usedSide);
  }, [isAuthenticated, routeSpaceId, usedSide]);

  const isDeploySection = isDeployActive;
  const isProjectDetailPage =
    Boolean(matchPath("/:spaceId/projects/:projectName/*", location.pathname)) &&
    !isImportProjectsPage &&
    !isProjectGroupDetailPage;
  const showSidebarInline = isDeploySection && !isProjectDetailPage;
  const enableFlyout = isDeploySection && isProjectDetailPage;
  const deployFlyout = useDeployFlyout(enableFlyout, location.pathname);
  const currentPath = `${location.pathname}${location.search}${location.hash}`;

  // The package upload page stands alone, for a link an AI tool handed the person. A link that names its file needs no sign-in (the ticket is
  // the credential); one that names none (page mode) sends the person to sign in itself and comes back here.
  if (isPackageUploadRoute) {
    return (
      <Suspense fallback={null}>
        <Routes>
          <Route path="/uploads/:ticket" element={<PackageUploadPage />} />
        </Routes>
      </Suspense>
    );
  }

  if (!isAuthenticated) {
    const pendingReason = peekPendingSignInReason();
    const reasonParam = pendingReason ? `&reason=${encodeURIComponent(pendingReason)}` : "";
    const to = `/users/sign-in?redirect=${encodeURIComponent(currentPath)}${reasonParam}`;

    return (
      <Suspense fallback={null}>
        <Routes>
          <Route path="/users/sign-in" element={<SignInPage />} />
          <Route path="*" element={<Navigate to={to} replace />} />
        </Routes>
      </Suspense>
    );
  }

  if (mustChangePassword && !isChangePasswordRoute) {
    return <Navigate to={`/users/change-password?redirect=${encodeURIComponent(currentPath)}`} replace />;
  }

  if (isSignInRoute) {
    return <Navigate to={mustChangePassword ? "/users/change-password" : "/"} replace />;
  }

  if (isChangePasswordRoute) {
    if (!mustChangePassword) return <Navigate to="/users/me" replace />;
    return (
      <Suspense fallback={null}>
        <ChangePasswordPage />
      </Suspense>
    );
  }

  // A secret slot's page stands alone, without the space shell: it does one thing, for a link an AI tool handed the person.
  if (isSecretSlotRoute) {
    return (
      <Suspense fallback={null}>
        <Routes>
          <Route path="/secrets/:slotId" element={<SecretSlotPage />} />
        </Routes>
      </Suspense>
    );
  }

  return (
    <SpaceContext.Provider value={{ space: currentSpace }}>
    <PermissionProvider>
    <div className="page flex h-screen w-full flex-col bg-[var(--sq-bg-shell)]">
      {/* ── Sleek 56px Top Bar (Octopus-style Space Switcher + Left-Aligned Search) ── */}
      <header
        className="page-top-bar flex-shrink-0 flex items-center px-3.5 gap-3 bg-[var(--sq-bg-shell)]"
        style={{ height: "56px" }}
      >
        <div className="flex items-center gap-2 flex-shrink-0">
          <div className="relative" ref={spaceSwitcherRef}>
            <button
              type="button"
              aria-label="Space switcher"
              aria-haspopup="dialog"
              aria-expanded={showSpaceSwitcher}
              onClick={() => setShowSpaceSwitcher((p) => !p)}
              className="sq-space-trigger"
            >
              <span className="sq-space-trigger-logo"><img src={squidLogo} alt="" width="18" height="18" /></span>
              <span className="sq-space-trigger-name">{currentSpace.name}</span>
              <span className="sq-space-trigger-chevron"><ChevronDownIcon className="w-3.5 h-3.5" /></span>
            </button>
            {showSpaceSwitcher && (
              <SpaceSwitcherDropdown
                spaces={spaces}
                currentSpaceId={currentSpace.id}
                onSelectSpace={handleSelectSpace}
                onAddSpace={() => { setShowSpaceSwitcher(false); setShowAddSpace(true); }}
                onClose={() => setShowSpaceSwitcher(false)}
              />
            )}
            {showAddSpace ? (
              <PageErrorBoundary part>
                <Suspense fallback={null}>
                  <AddSpaceModal
                    open={showAddSpace}
                    existingNames={spaces.map((space) => space.name)}
                    onClose={() => setShowAddSpace(false)}
                    onCreated={(space) => { setShowAddSpace(false); handleCreateSpaceFromSwitcher(space); }}
                  />
                </Suspense>
              </PageErrorBoundary>
            ) : null}
          </div>
        </div>

        <div className="flex items-center min-w-0">
          <ProjectSearchPalette />
        </div>

        <div className="ml-auto flex items-center">
          <AssistantPanel />
        </div>
      </header>

      {/* ── Workspace Body ──────────────────────────────────────────────────── */}
      <div className="page-content relative flex flex-1 min-h-0 bg-[var(--sq-bg-shell)]">
        {/* Slim 64px Icon Rail */}
        <aside
          aria-label="Primary navigation"
          className="flex-shrink-0 flex flex-col bg-[var(--sq-bg-shell)]"
          style={{ width: "64px", height: "100%" }}
        >
          <nav className="flex flex-col pt-1.5">
            <RailEntries spaceSlug={spaceSlug} deployHomePath={deployHomePath} active={isAppsActive ? "apps" : isDeployActive ? "deploy" : isTasksActive ? "tasks" : null} deployHover={deployFlyout.handlers} />
          </nav>

          <div className="flex-1" />

          <div className="mx-3 mb-2 h-px bg-[var(--sq-border-hairline)]" />

          <div className="flex flex-col items-center pb-3 gap-1.5">
            <SettingsEntry to={settingsBasePath} active={isSettingsActive} />

            <div className="relative" ref={userMenuRef}>
              <button
                type="button"
                aria-label="User account"
                aria-haspopup="menu"
                aria-expanded={showUserMenu}
                onClick={() => {
                  setShowUserMenu((v) => !v);
                  setShowThemeSubmenu(false);
                }}
                className={[
                  "w-9 h-9 rounded-full bg-[var(--sq-bg-surface)] border flex items-center justify-center cursor-pointer transition-all shadow-[var(--sq-shadow-xs)]",
                  showUserMenu
                    ? "border-[var(--sq-accent)] ring-2 ring-[var(--sq-accent-ring)]"
                    : "border-[var(--sq-border-subtle)] hover:border-[var(--sq-border-control-hover)]",
                ].join(" ")}
                title={userDisplayName}
              >
                <span className="text-xs font-semibold text-[var(--sq-text-primary)] select-none">{userInitial}</span>
              </button>

              {showUserMenu && (
                <div
                  role="menu"
                  aria-label="User account"
                  className="absolute left-full bottom-0 ml-3 w-60 rounded-[14px] border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] shadow-[var(--sq-shadow-popover)] z-40 animate-fade-in"
                >
                  <div className="px-3.5 py-3 flex items-center gap-3">
                    <div className="h-9 w-9 rounded-full bg-[var(--sq-accent-soft)] text-[var(--sq-accent-text)] flex items-center justify-center text-sm font-semibold flex-shrink-0">
                      {userInitial}
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-semibold text-[var(--sq-text-primary)] truncate">{userDisplayName}</div>
                      {authUser?.userName && authUser.userName !== userDisplayName && (
                        <div className="text-xs text-[var(--sq-text-tertiary)] truncate">{authUser.userName}</div>
                      )}
                    </div>
                  </div>

                  <div className="h-px bg-[var(--sq-border-hairline)]" />

                  {/* Octopus-style cascading Theme switcher (Light / Dark / System) */}
                  <div
                    className="relative p-1.5"
                    onMouseEnter={() => setShowThemeSubmenu(true)}
                    onMouseLeave={() => setShowThemeSubmenu(false)}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      aria-haspopup="menu"
                      aria-expanded={showThemeSubmenu}
                      onClick={() => setShowThemeSubmenu((prev) => !prev)}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13.5px] text-[var(--sq-text-primary)] hover:bg-[var(--sq-bg-hover)] transition-colors border-0 bg-transparent cursor-pointer"
                    >
                      <span>Theme</span>
                      <ChevronRightSmall />
                    </button>

                    {showThemeSubmenu && (
                      <div
                        role="menu"
                        aria-label="Theme"
                        className="absolute left-full bottom-0 ml-1.5 w-44 rounded-[12px] border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] p-1.5 shadow-[var(--sq-shadow-popover)] z-50 animate-fade-in"
                      >
                        {THEME_OPTIONS.map((option) => {
                          const active = themePreference === option.value;
                          return (
                            <button
                              key={option.value}
                              type="button"
                              role="menuitemradio"
                              aria-checked={active}
                              onClick={() => {
                                setThemePreference(option.value);
                                setShowThemeSubmenu(false);
                                setShowUserMenu(false);
                              }}
                              className={[
                                "w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13.5px] transition-colors border-0 cursor-pointer text-left",
                                active
                                  ? "bg-[var(--sq-bg-active)] text-[var(--sq-accent-text)] font-medium"
                                  : "bg-transparent text-[var(--sq-text-primary)] hover:bg-[var(--sq-bg-hover)]",
                              ].join(" ")}
                            >
                              <span className="w-3.5 inline-flex items-center justify-center flex-shrink-0">
                                {active ? <CheckIcon /> : null}
                              </span>
                              <span className="inline-flex items-center justify-center opacity-85">
                                {option.icon}
                              </span>
                              <span>{option.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="h-px bg-[var(--sq-border-hairline)]" />

                  <div className="p-1.5">
                    <button
                      role="menuitem"
                      onClick={() => {
                        setShowUserMenu(false);
                        setShowThemeSubmenu(false);
                        navigate("/users/me");
                      }}
                      className="w-full text-left px-3 py-2 rounded-lg text-[13.5px] text-[var(--sq-text-primary)] hover:bg-[var(--sq-bg-hover)] transition-colors border-0 bg-transparent cursor-pointer"
                    >
                      My Profile & API Keys
                    </button>

                    <button
                      role="menuitem"
                      onClick={handleLogout}
                      className="w-full text-left px-3 py-2 rounded-lg text-[13.5px] text-rose-500 hover:bg-rose-500/10 transition-colors border-0 bg-transparent cursor-pointer"
                    >
                      Sign out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </aside>

        {/* Inline Deploy Sidebar */}
        {showSidebarInline && (
          <div className="page-content-deploy-sidebar w-[224px] flex-shrink-0 overflow-hidden rounded-tl-2xl border-t border-l border-[var(--sq-border-hairline)]">
            <DeploySidebar />
          </div>
        )}

        {/* Hover-intent Flyout Deploy Sidebar (pixel-aligned flush over the 224px sidebar edge) */}
        {enableFlyout && (
          <div
            className="sq-deploy-flyout absolute left-[64px] top-0 z-20 h-full w-[224px] overflow-hidden rounded-tl-2xl border-t border-l border-[var(--sq-border-hairline)]"
            data-open={deployFlyout.open}
            aria-hidden={!deployFlyout.open}
            {...deployFlyout.handlers}
          >
            <DeploySidebar />
          </div>
        )}

        {/* Calm Workspace Canvas Plane */}
        <div
          className={[
            "page-content-right relative z-0 flex flex-1 flex-col min-h-0 bg-[var(--sq-bg-canvas)] overflow-hidden border-t border-[var(--sq-border-hairline)]",
            showSidebarInline ? "rounded-tl-none border-l-0" : "rounded-tl-2xl border-l",
          ].join(" ")}
        >
          <div className="flex-1 min-h-0 overflow-y-auto [scrollbar-gutter:stable]">
            <PageErrorBoundary path={location.pathname}>
              <Suspense fallback={<PageFallback />}>
                <Routes>
                  {renderRoutes(routes)}
                </Routes>
              </Suspense>
            </PageErrorBoundary>
          </div>
        </div>

        <div className="pointer-events-none absolute left-[64px] right-0 top-0 z-50 h-[14px] overflow-hidden rounded-tl-2xl">
          <TopProgressBar />
        </div>
      </div>
    </div>
    </PermissionProvider>
    </SpaceContext.Provider>
  );
}

export default App;
