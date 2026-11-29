import React, { useState, useEffect, useMemo } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { Select, Tooltip } from "antd";
import { MoreOutlined } from "@ant-design/icons";
import { getProjects } from "pages/apis/project";
import {
  getReleaseLifecycleProgression,
  type ReleaseLifecycleProgressionDto,
} from "pages/apis/release";
import {
  getProjectProgression,
  ProjectProgression,
  ProgressionEnvironment,
  ProgressionChannel,
  ReleaseProgression,
  DeploymentState,
  deploymentDisplayDate,
} from "pages/apis/projectProgression";
import { ReleaseWindowFooter } from "./ReleaseWindowFooter";
import "./dashboard.css";
import { DeploymentRole, currentDeploymentByEnvironment, describeDeployment, resolveDeploymentRoles } from "./dashboardModel";
import type { ProgressionDeployment } from "pages/apis/projectProgression";

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getDeployableEnvironmentIds(
  phases: ReleaseLifecycleProgressionDto["phases"] | null | undefined
): number[] {
  const deployableEnvIds: number[] = [];
  if (!phases?.length) return deployableEnvIds;

  const sortedPhases = [...phases].sort((a, b) => a.sortOrder - b.sortOrder);
  for (const phase of sortedPhases) {
    for (const environment of phase.environments ?? []) {
      if (!environment.canDeploy) continue;
      if (!deployableEnvIds.includes(environment.environmentId)) {
        deployableEnvIds.push(environment.environmentId);
      }
    }
  }

  return deployableEnvIds;
}

// ── Status icon ───────────────────────────────────────────────────────────────

function StateIcon({ state, hasWarnings }: { state: DeploymentState; hasWarnings: boolean }) {
  // Success with warnings → yellow
  if (state === "Success" && hasWarnings) {
    return (
      <svg viewBox="0 0 16 16" width="12" height="12" fill="white">
        <path d="M8 2L1 14h14L8 2zm0 3.2l4.2 7.8H3.8L8 5.2zm-.6 2.8v3h1.2V8H7.4zm0 4v1.2h1.2V12H7.4z" />
      </svg>
    );
  }
  switch (state) {
    case "Success":
      return (
        <svg viewBox="0 0 16 16" width="12" height="12" fill="white">
          <path d="M6.5 11.5L2.5 7.5l1-1 3 3 6-6 1 1z" />
        </svg>
      );
    case "Failed":
    case "TimedOut":
      return (
        <svg viewBox="0 0 16 16" width="12" height="12" fill="white">
          <path d="M12 4.7L11.3 4 8 7.3 4.7 4 4 4.7 7.3 8 4 11.3l.7.7L8 8.7l3.3 3.3.7-.7L8.7 8z" />
        </svg>
      );
    case "Executing":
      return (
        <svg viewBox="0 0 16 16" width="12" height="12" fill="white" className="animate-spin">
          <path d="M8 2a6 6 0 00-6 6h1.5A4.5 4.5 0 018 3.5V2z" />
        </svg>
      );
    case "Pending":
      return (
        <svg viewBox="0 0 16 16" width="12" height="12" fill="white">
          <path d="M8 1a7 7 0 100 14A7 7 0 008 1zm.5 7.7V4.5H7.5v4.8l3 3 .7-.7L8.5 8.7z" />
        </svg>
      );
    case "Cancelling":
      return (
        <svg viewBox="0 0 16 16" width="12" height="12" fill="white">
          <path d="M8 1a7 7 0 100 14A7 7 0 008 1zm3 9.3-.7.7L8 8.7l-2.3 2.3-.7-.7L7.3 8 5 5.7l.7-.7L8 7.3l2.3-2.3.7.7L8.7 8z" />
        </svg>
      );
    case "Cancelled":
      return (
        <svg viewBox="0 0 16 16" width="12" height="12" fill="white">
          <path d="M11.3 4.7l-6.6 6.6-.7-.7 6.6-6.6.7.7z" />
        </svg>
      );
    default:
      return null;
  }
}

function stateBg(state: DeploymentState, hasWarnings: boolean): string {
  if (state === "Success" && hasWarnings) return "#d97706";
  switch (state) {
    case "Success":   return "#00874d";
    case "Failed":
    case "TimedOut":  return "#d63d3d";
    case "Executing": return "#0d80d8";
    case "Pending":   return "#94a3b8";
    case "Cancelling":return "#ea580c";
    case "Cancelled": return "#64748b";
    default:          return "#94a3b8";
  }
}

// ── Deployment status cell ────────────────────────────────────────────────────

const ROLE_OPACITY: Record<DeploymentRole, number> = { current: 1, previous: 1, history: 0.42 };

function DeploymentCell({ deployment, role, date, hint }: { deployment: ProgressionDeployment; role: DeploymentRole; date: string; hint: string }) {
  return (
    <Tooltip title={hint} placement="top" mouseEnterDelay={0.35}>
      <div className="sq-dash-cell flex h-full w-full items-center gap-2.5 rounded-md px-2 py-2.5" style={{ opacity: ROLE_OPACITY[role] }} data-role={role}>
        <span className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded" style={{ backgroundColor: stateBg(deployment.state, deployment.hasWarningsOrErrors) }}>
          <StateIcon state={deployment.state} hasWarnings={deployment.hasWarningsOrErrors} />
        </span>
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-[13px] font-semibold leading-snug text-slate-800" title={deployment.releaseVersion}>{deployment.releaseVersion}</span>
          <span className="mt-0.5 truncate text-xs text-slate-400">{date}</span>
        </div>
      </div>
    </Tooltip>
  );
}

// ── Channel grid ──────────────────────────────────────────────────────────────

const RELEASE_COL = 220;
const ENV_COL = 240;

interface DashboardContext {
  roles: Map<number, DeploymentRole>;
  currentByEnvironment: Map<number, ProgressionDeployment>;
  releaseDeployability: Record<number, number[]>;
  basePath: string;
}

function EnvironmentCell({ ctx, item, env }: { ctx: DashboardContext; item: ReleaseProgression; env: ProgressionEnvironment }) {
  const latest = (item.deployments[env.id] ?? [])[0];
  const releasePath = `${ctx.basePath}/releases/${encodeURIComponent(item.release.version)}`;

  if (latest) {
    const role = ctx.roles.get(latest.deploymentId) ?? "history";
    return (
      <Link to={`${releasePath}/deployments/${latest.deploymentId}`} state={{ environmentId: env.id }} className="block h-full w-full text-inherit no-underline hover:no-underline" aria-label={`View deployment for ${item.release.version} in ${env.name}`}>
        <DeploymentCell deployment={latest} role={role} date={formatDate(deploymentDisplayDate(latest))} hint={describeDeployment(role, latest, env.name, ctx.currentByEnvironment.get(env.id))} />
      </Link>
    );
  }

  const canDeploy = (ctx.releaseDeployability[item.release.id] ?? []).includes(env.id);
  if (!canDeploy) return null;

  return (
    <div className="flex h-full items-center px-2">
      <Link to={`${releasePath}/deployments/create?environmentIds=Environments-${env.id}`} className="sq-btn sq-btn-secondary sq-btn-sm sq-dash-deploy no-underline hover:no-underline">Deploy…</Link>
    </div>
  );
}

function ChannelGrid({ ctx, channel, releases, environments, totalReleases, showChannelName }: { ctx: DashboardContext; channel: ProgressionChannel; releases: ReleaseProgression[]; environments: ProgressionEnvironment[]; totalReleases: number | undefined; showChannelName: boolean }) {
  if (releases.length === 0) return null;

  const columns = `${RELEASE_COL}px repeat(${environments.length}, ${ENV_COL}px)`;

  return (
    <section className="mb-8 last:mb-0">
      {showChannelName && <div className="mb-2 text-[13px] font-semibold text-slate-700">Channel: {channel.name}</div>}

      <div className="overflow-x-auto">
        <div className="min-w-max">
          <div className="sq-dash-head grid" style={{ gridTemplateColumns: columns }}>
            <div className="px-2">Release</div>
            {environments.map((env) => <div key={env.id} className="truncate px-2">{env.name}</div>)}
          </div>

          {releases.map((item, index) => (
            <div key={item.release.id} className="sq-dash-row grid animate-step-enter" style={{ gridTemplateColumns: columns, animationDelay: `${index * 25}ms` }}>
              <div className="flex items-center px-2">
                <Link to={`${ctx.basePath}/releases/${encodeURIComponent(item.release.version)}?releaseId=${item.release.id}`} className="break-all text-[14px] font-semibold leading-snug text-slate-800 no-underline transition-colors hover:text-squid-blue hover:no-underline">
                  {item.release.version}
                </Link>
              </div>
              {environments.map((env) => <div key={env.id} className="min-h-[58px] py-1"><EnvironmentCell ctx={ctx} item={item} env={env} /></div>)}
            </div>
          ))}
        </div>
      </div>

      <ReleaseWindowFooter shown={releases.length} total={totalReleases} releasesPath={`${ctx.basePath}/releases`} />
    </section>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-1">
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="sq-dash-row grid" style={{ gridTemplateColumns: `${RELEASE_COL}px repeat(2, ${ENV_COL}px)` }}>
          {[0, 1, 2].map((col) => <div key={col} className="flex h-[58px] items-center px-2"><div className="sq-dash-skeleton" style={{ width: col === 0 ? 72 : 120 }} /></div>)}
        </div>
      ))}
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

const Deployments: React.FC = () => {
  const { spaceId, projectName } = useParams<{ spaceId: string; projectName: string }>();
  const navigate = useNavigate();
  const encodedProjectName = encodeURIComponent(projectName ?? '');
  const [loading, setLoading] = useState(false);
  const [progression, setProgression] = useState<ProjectProgression | null>(null);
  const [selectedChannelId, setSelectedChannelId] = useState<number | null>(null);
  const [releaseDeployability, setReleaseDeployability] = useState<Record<number, number[]>>({});

  useEffect(() => {
    if (!projectName) return;
    setLoading(true);
    setReleaseDeployability({});

    (async () => {
      try {
        const projRes = await getProjects({ pageSize: 500 });
        const project = projRes.projects.find(
          (p) => p.slug === projectName || p.name === projectName
        );
        if (!project) return;

        const data = await getProjectProgression(project.id);
        setProgression(data);
      } catch {
        // silently handle
      } finally {
        setLoading(false);
      }
    })();
  }, [projectName]);

  // Group releases by channel, preserving createdDate-desc order from server
  const channelGroups = useMemo(() => {
    if (!progression) return [];
    const map = new Map<number, { channel: ProgressionChannel; releases: ReleaseProgression[] }>();
    for (const item of progression.releases) {
      if (!item.channel) continue;
      const key = item.channel.id;
      if (!map.has(key)) map.set(key, { channel: item.channel, releases: [] });
      map.get(key)!.releases.push(item);
    }
    return Array.from(map.values());
  }, [progression]);

  const channelOptions = channelGroups.map(({ channel }) => ({
    label: channel.name,
    value: channel.id,
  }));

  const displayGroups =
    selectedChannelId === null
      ? channelGroups
      : channelGroups.filter(({ channel }) => channel.id === selectedChannelId);

  const deployabilityReleaseIds = useMemo(() => {
    const ids = new Set<number>();
    for (const group of displayGroups) {
      for (const item of group.releases) {
        if ((item.nextDeployments ?? []).length === 0) continue;
        if (item.release.id > 0) ids.add(item.release.id);
      }
    }
    return Array.from(ids);
  }, [displayGroups]);

  useEffect(() => {
    if (deployabilityReleaseIds.length === 0) return;

    const pendingIds = deployabilityReleaseIds.filter((id) => releaseDeployability[id] === undefined);
    if (pendingIds.length === 0) return;

    let cancelled = false;

    (async () => {
      const results = await Promise.all(
        pendingIds.map(async (releaseId) => {
          const progressionDetail = await getReleaseLifecycleProgression(releaseId).catch(() => null);
          return {
            releaseId,
            deployableEnvIds: getDeployableEnvironmentIds(progressionDetail?.phases),
          };
        }),
      );

      if (cancelled) return;

      setReleaseDeployability((prev) => {
        const next = { ...prev };
        for (const item of results) {
          next[item.releaseId] = item.deployableEnvIds;
        }
        return next;
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [deployabilityReleaseIds, releaseDeployability]);

  const roles = useMemo(() => (progression ? resolveDeploymentRoles(progression) : new Map<number, DeploymentRole>()), [progression]);
  const currentByEnvironment = useMemo(() => (progression ? currentDeploymentByEnvironment(progression) : new Map<number, ProgressionDeployment>()), [progression]);
  const ctx: DashboardContext = { roles, currentByEnvironment, releaseDeployability, basePath: `/${spaceId}/projects/${encodedProjectName}` };

  const environmentsFor = (channelId: number) => {
    const ids = new Set(progression?.channelEnvironments[channelId] ?? []);
    return (progression?.environments ?? []).filter((env) => ids.has(env.id));
  };

  const showSkeleton = loading && !progression;

  return (
    <div className="flex min-h-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex items-center justify-between px-6 pb-2 pt-6">
        <h1 className="m-0 text-2xl font-semibold text-slate-900">Deployments</h1>
        <div className="flex items-center gap-1">
          <button type="button" className="sq-btn sq-btn-primary" onClick={() => navigate(`/${spaceId}/projects/${encodedProjectName}/releases/create`)}>Create Release</button>
          <button type="button" className="sq-btn sq-btn-icon" aria-label="More actions"><MoreOutlined /></button>
        </div>
      </div>

      {channelOptions.length > 1 && (
        <div className="flex items-center gap-3 px-6 py-2">
          <Select style={{ width: 220 }} placeholder="All channels" allowClear value={selectedChannelId ?? undefined} onChange={(val) => setSelectedChannelId(val ?? null)} options={channelOptions} />
        </div>
      )}

      <div className="flex-1 px-6 pb-6 pt-4">
        {showSkeleton && <DashboardSkeleton />}

        {!showSkeleton && displayGroups.map(({ channel, releases }) => (
          <ChannelGrid key={channel.id} ctx={ctx} channel={channel} releases={releases} environments={environmentsFor(channel.id)} totalReleases={progression!.channelReleaseCounts?.[channel.id]} showChannelName={channelGroups.length > 1} />
        ))}

        {!loading && progression && displayGroups.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="text-sm font-medium text-slate-600">No releases yet</div>
            <div className="mt-1 text-xs text-slate-400">Create a release to start deploying this project.</div>
          </div>
        )}
      </div>
    </div>
  );
};

export default Deployments;
