import React, { useState, useEffect, useMemo } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { Select, Tooltip } from "antd";
import { PlusOutlined } from "@ant-design/icons";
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
  deploymentDisplayDate,
} from "pages/apis/projectProgression";
import { ReleaseWindowFooter } from "./ReleaseWindowFooter";
import { ProjectPageHeader } from "./ProjectPageHeader";
import "./dashboard.css";
import { DeploymentStatusIcon, deploymentStatusTone } from "components/deployments/DeploymentStatusIcon";
import { CalmLoadingPlaceholder } from "components/ui/SmoothLoading";
import { peekViewCache, writeViewCache } from "utils/readCache";
import { resolveActiveProject, useProjectContext } from "./ProjectContext";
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

function environmentHeaderTone(deployment: ProgressionDeployment | undefined): "success" | "failed" | "warning" | "active" | "idle" {
  if (!deployment) return "idle";
  const tone = deploymentStatusTone(deployment.state, { hasWarnings: deployment.hasWarningsOrErrors });
  if (tone === "success") return "success";
  if (tone === "failed") return "failed";
  if (tone === "warning" || tone === "paused") return "warning";
  if (tone === "running" || tone === "queued") return "active";
  return "idle";
}

function ChannelBranchIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5 text-[var(--sq-text-quaternary)]" aria-hidden="true">
      <circle cx="5.5" cy="5" r="2" />
      <circle cx="14.5" cy="5" r="2" />
      <circle cx="10" cy="15" r="2" />
      <path d="M5.5 7v1.5A2.5 2.5 0 0 0 8 11h4a2.5 2.5 0 0 0 2.5-2.5V7M10 11v2" />
    </svg>
  );
}

// ── Deployment status cell ────────────────────────────────────────────────────

const ROLE_OPACITY: Record<DeploymentRole, number | string> = { current: 1, previous: 1, history: 'var(--sq-history-opacity)' };

function DeploymentCell({
  deployment,
  role,
  date,
  hint,
}: {
  deployment: ProgressionDeployment;
  role: DeploymentRole;
  date: string;
  hint: string;
}) {
  return (
    <Tooltip title={hint} placement="top" mouseEnterDelay={0.35}>
      <div className="sq-dash-cell" style={{ opacity: ROLE_OPACITY[role] }} data-role={role}>
        <DeploymentStatusIcon
          tone={deploymentStatusTone(deployment.state, { hasWarnings: deployment.hasWarningsOrErrors })}
          size={25}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <span
            className="sq-dash-version truncate text-[13.5px] font-semibold leading-snug tabular-nums"
            title={deployment.releaseVersion}
          >
            {deployment.releaseVersion}
          </span>
          <span className="mt-0.5 truncate text-[11.5px] text-[var(--sq-text-tertiary)]">{date}</span>
        </div>
      </div>
    </Tooltip>
  );
}

// ── Channel grid ──────────────────────────────────────────────────────────────

interface DashboardContext {
  roles: Map<number, DeploymentRole>;
  currentByEnvironment: Map<number, ProgressionDeployment>;
  releaseDeployability: Record<number, number[]>;
  basePath: string;
}

function EnvironmentCell({
  ctx,
  item,
  env,
}: {
  ctx: DashboardContext;
  item: ReleaseProgression;
  env: ProgressionEnvironment;
}) {
  const latest = (item.deployments[env.id] ?? [])[0];
  const releasePath = `${ctx.basePath}/releases/${encodeURIComponent(item.release.version)}`;

  if (latest) {
    const role = ctx.roles.get(latest.deploymentId) ?? "history";
    return (
      <Link
        to={`${releasePath}/deployments/${latest.deploymentId}`}
        state={{ environmentId: env.id }}
        className="inline-flex w-full max-w-[224px] text-inherit no-underline hover:no-underline"
        aria-label={`View deployment for ${item.release.version} in ${env.name}`}
      >
        <DeploymentCell
          deployment={latest}
          role={role}
          date={formatDate(deploymentDisplayDate(latest))}
          hint={describeDeployment(role, latest, env.name, ctx.currentByEnvironment.get(env.id))}
        />
      </Link>
    );
  }

  const canDeploy = (ctx.releaseDeployability[item.release.id] ?? []).includes(env.id);
  if (!canDeploy) {
    return (
      <div className="flex items-center px-2.5 text-[12.5px] text-[var(--sq-text-quaternary)] opacity-40 select-none" aria-hidden="true">
        —
      </div>
    );
  }

  return (
    <div className="flex items-center px-1.5">
      <Link
        to={`${releasePath}/deployments/create?environmentIds=Environments-${env.id}`}
        className="sq-btn sq-btn-secondary sq-btn-sm no-underline hover:no-underline"
      >
        Deploy…
      </Link>
    </div>
  );
}

function ChannelGrid({
  ctx,
  channel,
  releases,
  environments,
  totalReleases,
  showChannelName,
}: {
  ctx: DashboardContext;
  channel: ProgressionChannel;
  releases: ReleaseProgression[];
  environments: ProgressionEnvironment[];
  totalReleases: number | undefined;
  showChannelName: boolean;
}) {
  if (releases.length === 0) return null;

  const columns =
    environments.length > 0
      ? `minmax(220px, 260px) repeat(${environments.length}, minmax(208px, 240px)) minmax(0, 1fr)`
      : `minmax(220px, 1fr)`;

  return (
    <section className="mb-8 last:mb-0">
      {showChannelName ? (
        <div className="mb-3 flex items-center gap-2">
          <ChannelBranchIcon />
          <span className="truncate text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--sq-text-primary)]">
            {channel.name}
          </span>
          <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[var(--sq-bg-subtle)] px-1.5 text-[11px] font-semibold tabular-nums text-[var(--sq-text-tertiary)]">
            {totalReleases ?? releases.length}
          </span>
        </div>
      ) : null}

      <div className="overflow-x-auto">
        <div className="min-w-full">
          <div className="sq-dash-head grid" style={{ gridTemplateColumns: columns }}>
            <div className="sq-dash-sticky-col flex items-center py-2.5 pr-4">Release</div>
            {environments.map((env) => {
              const current = ctx.currentByEnvironment.get(env.id);
              const tone = environmentHeaderTone(current);
              return (
                <div key={env.id} className="flex items-center gap-1.5 truncate px-2.5 py-2.5" title={env.name}>
                  <span className="sq-dash-env-dot" data-tone={tone} aria-hidden="true" />
                  <span className="truncate">{env.name}</span>
                </div>
              );
            })}
            {environments.length > 0 ? <div aria-hidden="true" /> : null}
          </div>

          {releases.map((item, index) => (
            <div
              key={item.release.id}
              className="sq-dash-row grid animate-step-enter"
              style={{ gridTemplateColumns: columns, animationDelay: `${index * 22}ms` }}
            >
              <div className="sq-dash-sticky-col flex flex-col justify-center py-3.5 pr-4 min-w-0">
                <Link
                  to={`${ctx.basePath}/releases/${encodeURIComponent(item.release.version)}?releaseId=${item.release.id}`}
                  className="break-words text-[14px] font-semibold leading-snug tabular-nums text-[var(--sq-text-primary)] no-underline transition-colors hover:text-[var(--sq-accent-text)] hover:no-underline"
                >
                  {item.release.version}
                </Link>
              </div>

              {environments.map((env) => (
                <div key={env.id} className="flex min-h-[64px] items-center px-0 py-2">
                  <EnvironmentCell ctx={ctx} item={item} env={env} />
                </div>
              ))}
              {environments.length > 0 ? <div aria-hidden="true" /> : null}
            </div>
          ))}
        </div>
      </div>

      <ReleaseWindowFooter shown={releases.length} total={totalReleases} releasesPath={`${ctx.basePath}/releases`} />
    </section>
  );
}

function DashboardSkeleton() {
  return <CalmLoadingPlaceholder rows={3} minHeight={184} label="Loading deployments" variant="grid" />;
}

// ── Page ──────────────────────────────────────────────────────────────────────

async function loadDeployability(progression: ProjectProgression): Promise<Record<number, number[]>> {
  const candidates = progression.releases.filter((item) => item.release.id > 0 && (item.nextDeployments ?? []).length > 0);
  const results = await Promise.all(
    candidates.map(async (item) => [
      item.release.id,
      item.deployableEnvironments ?? getDeployableEnvironmentIds((await getReleaseLifecycleProgression(item.release.id).catch(() => null))?.phases),
    ] as const),
  );

  return Object.fromEntries(results);
}

// Progression and per-release deployability arrive together so every "Deploy…" button renders with the grid, never after it.
async function loadDashboard(
  projectName: string,
  contextProject: ReturnType<typeof useProjectContext>["project"],
  silent = false,
): Promise<{ progression: ProjectProgression; deployability: Record<number, number[]> } | null> {
  const project = await resolveActiveProject(projectName, contextProject, { silentLoading: silent });
  if (!project) return null;

  const progression = await getProjectProgression(project.id);
  return { progression, deployability: await loadDeployability(progression) };
}

const Deployments: React.FC = () => {
  const { spaceId, projectName } = useParams<{ spaceId: string; projectName: string }>();
  const navigate = useNavigate();
  const { project: contextProject } = useProjectContext();
  const encodedProjectName = encodeURIComponent(projectName ?? "");
  const cacheKey = projectName ? `deployments:${spaceId ?? "Spaces-1"}:${projectName}` : "";
  const initialCached = cacheKey
    ? peekViewCache<{ progression: ProjectProgression; deployability: Record<number, number[]> }>(cacheKey)
    : undefined;
  const [loading, setLoading] = useState(() => !initialCached);
  const [progression, setProgression] = useState<ProjectProgression | null>(() => initialCached?.progression ?? null);
  const [selectedChannelId, setSelectedChannelId] = useState<number | null>(null);
  const [releaseDeployability, setReleaseDeployability] = useState<Record<number, number[]>>(
    () => initialCached?.deployability ?? {},
  );

  useEffect(() => {
    if (!projectName) return;

    const warm = cacheKey
      ? peekViewCache<{ progression: ProjectProgression; deployability: Record<number, number[]> }>(cacheKey)
      : undefined;
    if (warm) {
      setProgression(warm.progression);
      setReleaseDeployability(warm.deployability);
      setLoading(false);
    } else {
      setLoading(true);
    }

    let cancelled = false;

    loadDashboard(projectName, contextProject, Boolean(warm))
      .then((result) => {
        if (cancelled || !result) return;
        if (cacheKey) writeViewCache(cacheKey, result);
        setProgression(result.progression);
        setReleaseDeployability(result.deployability);
      })
      .catch(() => undefined)
      .finally(() => !cancelled && setLoading(false));

    return () => {
      cancelled = true;
    };
  }, [projectName, cacheKey, contextProject?.id]);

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

  const roles = useMemo(
    () => (progression ? resolveDeploymentRoles(progression) : new Map<number, DeploymentRole>()),
    [progression],
  );
  const currentByEnvironment = useMemo(
    () => (progression ? currentDeploymentByEnvironment(progression) : new Map<number, ProgressionDeployment>()),
    [progression],
  );
  const ctx: DashboardContext = {
    roles,
    currentByEnvironment,
    releaseDeployability,
    basePath: `/${spaceId}/projects/${encodedProjectName}`,
  };

  const environmentsFor = (channelId: number) => {
    const ids = new Set(progression?.channelEnvironments[channelId] ?? []);
    return (progression?.environments ?? []).filter((env) => ids.has(env.id));
  };

  const showSkeleton = loading && !progression;

  return (
    <div className="flex min-h-full flex-col sq-page-enter">
      <ProjectPageHeader
        title="Deployments"
        actions={
          <>
            <button
              type="button"
              className="sq-btn sq-btn-secondary"
              onClick={() => navigate(`/${spaceId}/projects/${encodedProjectName}/deployments/process`)}
            >
              Process
            </button>
            <button
              type="button"
              className="sq-btn sq-btn-primary"
              onClick={() => navigate(`/${spaceId}/projects/${encodedProjectName}/releases/create`)}
            >
              <PlusOutlined className="text-[12px]" />
              <span>Create Release</span>
            </button>
          </>
        }
      />

      {channelOptions.length > 1 && (
        <div className="flex items-center gap-3 border-b border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)]/50 px-6 py-2.5">
          <Select
            style={{ width: 220 }}
            placeholder="All channels"
            allowClear
            value={selectedChannelId ?? undefined}
            onChange={(val) => setSelectedChannelId(val ?? null)}
            options={channelOptions}
          />
        </div>
      )}

      <div className="px-6 py-5">
        {showSkeleton && <DashboardSkeleton />}

        {!showSkeleton && displayGroups.length > 0 && (
          <div className="sq-data-enter">
            {displayGroups.map(({ channel, releases }) => (
              <ChannelGrid
                key={channel.id}
                ctx={ctx}
                channel={channel}
                releases={releases}
                environments={environmentsFor(channel.id)}
                totalReleases={progression!.channelReleaseCounts?.[channel.id]}
                showChannelName={channelGroups.length > 1}
              />
            ))}
          </div>
        )}

        {!loading && progression && displayGroups.length === 0 && (
          <div className="sq-data-enter flex flex-col items-center justify-center py-20 text-center">
            <div className="text-[15px] font-semibold text-[var(--sq-text-primary)]">No releases yet</div>
            <div className="mt-1.5 text-[13px] text-[var(--sq-text-tertiary)]">
              Create a release to start deploying this project across environments.
            </div>
            <div className="mt-5 flex items-center gap-2">
              <button
                type="button"
                className="sq-btn sq-btn-secondary"
                onClick={() => navigate(`/${spaceId}/projects/${encodedProjectName}/deployments/process`)}
              >
                Configure Process
              </button>
              <button
                type="button"
                className="sq-btn sq-btn-primary"
                onClick={() => navigate(`/${spaceId}/projects/${encodedProjectName}/releases/create`)}
              >
                Create Release
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default Deployments;
