import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { message } from 'antd';
import PageContainer from 'components/PageContainer';
import { ListHeader } from 'components/listPage/ListPage';
import {
  AppstoreOutlined,
  CheckCircleFilled,
  CloudServerOutlined,
  CloseCircleFilled,
  CloseOutlined,
  KeyOutlined,
  LinkOutlined,
  RightOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  TagOutlined,
} from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { useSpace } from 'contexts/SpaceContext';
import { useDelayedLoading } from 'components/ui/SmoothLoading';
import { peekViewCache, writeViewCache } from 'utils/readCache';
import { EnvironmentDto, getEnvironments } from 'pages/apis/environment';
import { CertificateDto, getCertificates } from 'pages/apis/certificate';
import { DeploymentAccountDto, getDeploymentAccounts } from 'pages/apis/deploymentAccount';
import { ExternalFeedDto, getExternalFeeds } from 'pages/apis/externalFeed';
import { getMachines, MachineDto } from 'pages/apis/machine';
import { getTargetTags, TargetTagDto } from 'pages/apis/targetTag';

interface OverviewDataset {
  environments: EnvironmentDto[];
  machines: MachineDto[];
  targetTags: TargetTagDto[];
  deploymentAccounts: DeploymentAccountDto[];
  externalFeeds: ExternalFeedDto[];
  certificates: CertificateDto[];
}

interface OverviewCardProps {
  title: string;
  icon: React.ReactNode;
  linkTo: string;
  count: number;
  footerText?: string;
  children: React.ReactNode;
}

const accountTypeLabel: Record<number, string> = {
  1: 'Username/Password',
  2: 'SSH Key Pair',
  3: 'Token',
  4: 'Azure Subscription',
  5: 'Azure Service Principal',
  6: 'AWS Account',
  7: 'AWS Role',
  8: 'Client Certificate',
  9: 'Azure OIDC',
  10: 'Google Cloud',
  11: 'AWS OIDC',
  12: 'OpenClaw Gateway',
};

const targetTypeLabel: Record<string, string> = {
  KubernetesApi: 'Kubernetes API',
  KubernetesAgent: 'Kubernetes Agent',
  OpenClaw: 'OpenClaw',
  TentacleActive: 'Polling Tentacle',
  TentaclePolling: 'Polling Tentacle',
  TentaclePassive: 'Listening Tentacle',
  TentacleListening: 'Listening Tentacle',
  Ssh: 'SSH Connection',
};

type MachineResolvedHealthState = 'Healthy' | 'Unhealthy' | 'Unavailable' | 'Unknown' | 'Disabled';
type TargetStatusRowName = 'Healthy' | 'Disabled';

function parseCommunicationStyle(endpoint: string): string {
  try {
    const parsed = JSON.parse(endpoint) as { CommunicationStyle?: string } | null;
    return parsed?.CommunicationStyle?.trim() || 'Unknown';
  } catch {
    return 'Unknown';
  }
}

function resolveMachineHealthState(machine: MachineDto): MachineResolvedHealthState {
  if (machine.isDisabled) return 'Disabled';

  const rawValue = machine.healthStatus ?? machine.HealthStatus ?? null;
  if (rawValue === null || rawValue === undefined) return 'Unknown';

  if (typeof rawValue === 'number') {
    if (rawValue === 1) return 'Healthy';
    if (rawValue === 2) return 'Unhealthy';
    if (rawValue === 3) return 'Unavailable';
    if (rawValue === 4) return 'Disabled';
    return 'Unknown';
  }

  if (typeof rawValue === 'boolean') return rawValue ? 'Healthy' : 'Unhealthy';

  const normalized = String(rawValue).trim().toLowerCase();
  if (!normalized) return 'Unknown';
  if (normalized.includes('disabled')) return 'Disabled';
  if (normalized.includes('unavailable')) return 'Unavailable';
  if (
    normalized.includes('unhealthy')
    || normalized.includes('warning')
    || normalized.includes('warn')
    || normalized.includes('fail')
    || normalized.includes('error')
  ) {
    return 'Unhealthy';
  }
  if (normalized.includes('healthy') || normalized.includes('success') || normalized.includes('ok')) return 'Healthy';
  return 'Unknown';
}

function normalizeTagName(roleRaw: string, byId: Map<string, string>, byName: Map<string, string>): string | null {
  const role = roleRaw.trim();
  if (!role) return null;

  const directIdMatch = byId.get(role);
  if (directIdMatch) return directIdMatch;

  const directNameMatch = byName.get(role.toLowerCase());
  if (directNameMatch) return directNameMatch;

  return null;
}

function MetricTile({
  label,
  value,
  sublabel,
  icon,
  to,
}: {
  label: string;
  value: number;
  sublabel?: string;
  icon: React.ReactNode;
  to: string;
}) {
  return (
    <Link
      to={to}
      className="group flex items-start justify-between rounded-[14px] border border-slate-900/[0.065] bg-white px-5 py-4 shadow-card no-underline transition-all duration-150 hover:border-slate-900/[0.14] hover:shadow-card-hover"
    >
      <div className="min-w-0">
        <div className="text-[12.5px] font-medium text-slate-500">{label}</div>
        <div className="mt-1.5 text-[28px] font-semibold tracking-[-0.03em] tabular-nums text-slate-900 leading-none">
          {value}
        </div>
        {sublabel ? (
          <div className="mt-2 text-[12px] text-slate-400 truncate">{sublabel}</div>
        ) : null}
      </div>
      <span className="inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-[10px] bg-[#f3f5f8] text-[16px] text-slate-500 transition-colors group-hover:bg-squid-blue/[0.09] group-hover:text-squid-blue">
        {icon}
      </span>
    </Link>
  );
}

function OverviewCard({ title, icon, linkTo, count, footerText, children }: OverviewCardProps) {
  return (
    <section className="rounded-[14px] border border-slate-900/[0.075] bg-white shadow-card overflow-hidden min-h-[300px] flex flex-col">
      <header className="flex items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-900/[0.06] bg-[#f8f9fb]/80">
        <Link to={linkTo} className="inline-flex items-center gap-2.5 min-w-0 no-underline group">
          <span className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg border border-slate-900/[0.06] bg-white text-[14px] text-slate-500 shadow-[0_1px_2px_rgba(15,23,42,0.04)] group-hover:text-squid-blue group-hover:border-squid-blue/20 transition-colors">
            {icon}
          </span>
          <span className="text-[14px] font-semibold tracking-[-0.01em] text-slate-900 group-hover:text-squid-blue transition-colors truncate">
            {title}
          </span>
        </Link>
        <span className="inline-flex min-w-[24px] h-5 items-center justify-center rounded-full bg-white border border-slate-900/[0.07] px-2 text-[11.5px] font-semibold tabular-nums text-slate-600">
          {count}
        </span>
      </header>
      <div className="px-5 py-3.5 flex-1 flex flex-col">{children}</div>
      {footerText ? (
        <footer className="border-t border-slate-900/[0.05] bg-[#f8f9fb]/60 px-5 py-2.5">
          <Link to={linkTo} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-squid-blue hover:text-blue-700 no-underline">
            <span>{footerText}</span>
            <RightOutlined style={{ fontSize: 10 }} />
          </Link>
        </footer>
      ) : null}
    </section>
  );
}

function CardFilter({ value, onChange, placeholder = 'Filter…' }: { value: string; onChange: (value: string) => void; placeholder?: string }) {
  return (
    <label className="mb-3 flex h-8 items-center gap-2 rounded-lg border border-slate-900/[0.1] bg-[#f8f9fb] px-2.5 transition-all focus-within:bg-white focus-within:border-squid-blue focus-within:ring-2 focus-within:ring-squid-blue/15">
      <SearchOutlined className="text-[12px] text-slate-400 flex-shrink-0" />
      <input
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="min-w-0 flex-1 border-0 bg-transparent text-[13px] text-slate-900 placeholder:text-slate-400 outline-none"
      />
      {value ? (
        <button
          type="button"
          aria-label="Clear filter"
          onClick={() => onChange('')}
          className="inline-flex h-4 w-4 items-center justify-center rounded-full border-0 bg-transparent text-slate-400 hover:bg-slate-200/70 hover:text-slate-600 cursor-pointer"
        >
          <CloseOutlined style={{ fontSize: 9 }} />
        </button>
      ) : null}
    </label>
  );
}

function SummaryRow({
  icon,
  label,
  to,
  rightText,
  labelClassName,
}: {
  icon: React.ReactNode;
  label: string;
  to: string;
  rightText: string;
  labelClassName?: string;
}) {
  return (
    <Link
      to={to}
      className="flex items-center gap-3 -mx-2 px-2 py-2 rounded-lg no-underline transition-colors hover:bg-slate-900/[0.03] group"
    >
      <span className="w-5 text-slate-400 flex items-center justify-center flex-shrink-0">{icon}</span>
      <span className={`flex-1 truncate text-[13.5px] font-medium transition-colors group-hover:text-squid-blue ${labelClassName ?? 'text-slate-800'}`}>
        {label}
      </span>
      <span className="text-[12.5px] tabular-nums text-slate-500 flex-shrink-0">{rightText}</span>
    </Link>
  );
}

function OverviewSkeleton() {
  const revealed = useDelayedLoading(true, 150);

  return (
    <div
      className="space-y-6 transition-opacity duration-300 ease-out"
      style={{ opacity: revealed ? 1 : 0 }}
      aria-busy="true"
      aria-label="Loading infrastructure overview"
    >
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
        {[0, 1, 2, 3, 4].map((index) => (
          <div key={index} className="rounded-[14px] border border-slate-900/[0.065] bg-white px-5 py-4 shadow-card space-y-3">
            <div className="sq-skeleton h-3 w-20" />
            <div className="sq-skeleton h-7 w-12" />
            <div className="sq-skeleton h-2.5 w-24" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-2 2xl:grid-cols-3 gap-5">
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <div key={index} className="rounded-[14px] border border-slate-900/[0.065] bg-white p-5 shadow-card min-h-[260px] space-y-3.5">
            <div className="sq-skeleton h-4 w-36" />
            <div className="sq-skeleton h-3 w-full" />
            <div className="sq-skeleton h-3 w-5/6" />
            <div className="sq-skeleton h-3 w-2/3" />
          </div>
        ))}
      </div>
    </div>
  );
}

const EMPTY_OVERVIEW: OverviewDataset = {
  environments: [],
  machines: [],
  targetTags: [],
  deploymentAccounts: [],
  externalFeeds: [],
  certificates: [],
};

const InfrastructureOverviewPage: React.FC = () => {
  const { space } = useSpace();
  const cacheKey = `infrastructure-overview:${space.id}`;
  const cached = peekViewCache<OverviewDataset>(cacheKey);
  const [loading, setLoading] = useState(() => !cached);
  const [dataset, setDataset] = useState<OverviewDataset>(() => cached ?? EMPTY_OVERVIEW);
  const [envFilter, setEnvFilter] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [accountFilter, setAccountFilter] = useState('');
  const [feedFilter, setFeedFilter] = useState('');
  const [certificateFilter, setCertificateFilter] = useState('');

  const paths = useMemo(() => {
    const base = `/${space.slug}`;
    return {
      environments: `${base}/environments`,
      deploymentTargets: `${base}/deployment/targets`,
      deploymentAccounts: `${base}/infrastructure/accounts`,
      externalFeeds: `${base}/external/feeds`,
      certificates: `${base}/library/certificates`,
    };
  }, [space.slug]);

  const loadOverviewData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const [envRes, machineRes, targetTagRes, accountRes, externalFeedRes, certificateRes] = await Promise.allSettled([
      getEnvironments({ pageSize: 1000, spaceId: space.id }, silent ? { silentLoading: true } : undefined),
      getMachines({ pageSize: 1000, spaceId: space.id }),
      getTargetTags(),
      getDeploymentAccounts({ pageSize: 1000, spaceId: space.id }),
      getExternalFeeds({ pageSize: 1000, spaceId: space.id }),
      getCertificates({ pageSize: 1000, spaceId: space.id }),
    ]);

    const hasFailed = [envRes, machineRes, targetTagRes, accountRes, externalFeedRes, certificateRes].some((result) => result.status === 'rejected');
    if (hasFailed && !silent) message.warning('Some overview data could not be loaded. Partial results are shown.');

    const nextDataset: OverviewDataset = {
      environments: envRes.status === 'fulfilled' ? envRes.value.environments : [],
      machines: machineRes.status === 'fulfilled' ? machineRes.value.machines : [],
      targetTags: targetTagRes.status === 'fulfilled' ? targetTagRes.value.targetTags : [],
      deploymentAccounts: accountRes.status === 'fulfilled' ? accountRes.value.deploymentAccounts : [],
      externalFeeds: externalFeedRes.status === 'fulfilled' ? externalFeedRes.value.externalFeeds : [],
      certificates: certificateRes.status === 'fulfilled' ? certificateRes.value.certificates : [],
    };
    writeViewCache(cacheKey, nextDataset);
    setDataset(nextDataset);
    setLoading(false);
  }, [space.id, cacheKey]);

  useEffect(() => {
    if (!space?.id) return;
    const warm = peekViewCache<OverviewDataset>(cacheKey);
    if (warm) {
      setDataset(warm);
      setLoading(false);
    }
    loadOverviewData(Boolean(warm)).catch((error) => {
      console.error('Failed to load infrastructure overview data', error);
      if (!warm) message.error('Failed to load infrastructure overview');
      setLoading(false);
    });
  }, [space?.id, cacheKey, loadOverviewData]);

  const environmentRows = useMemo(() => {
    const counts = new Map<number, number>();
    dataset.machines.forEach((machine) => {
      (machine.environmentIds ?? []).forEach((environmentId) => {
        counts.set(environmentId, (counts.get(environmentId) ?? 0) + 1);
      });
    });

    const normalizedFilter = envFilter.trim().toLowerCase();
    return dataset.environments
      .filter((environment) => !normalizedFilter || environment.name.toLowerCase().includes(normalizedFilter))
      .sort((left, right) => left.sortOrder - right.sortOrder)
      .map((environment) => ({
        id: environment.id,
        name: environment.name,
        count: counts.get(environment.id) ?? 0,
      }));
  }, [dataset.environments, dataset.machines, envFilter]);

  const deploymentTargetRows = useMemo(() => {
    const styleCount = new Map<string, number>();
    dataset.machines.forEach((machine) => {
      const style = parseCommunicationStyle(machine.endpoint);
      const label = targetTypeLabel[style] ?? style;
      styleCount.set(label, (styleCount.get(label) ?? 0) + 1);
    });

    return Array.from(styleCount.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((left, right) => right.count - left.count || left.name.localeCompare(right.name));
  }, [dataset.machines]);

  const targetStatusRows = useMemo(() => {
    let healthyCount = 0;
    let disabledCount = 0;
    dataset.machines.forEach((machine) => {
      if (machine.isDisabled) {
        disabledCount += 1;
        return;
      }
      if (resolveMachineHealthState(machine) === 'Healthy') healthyCount += 1;
    });

    return [
      { name: 'Healthy' as TargetStatusRowName, count: healthyCount },
      { name: 'Disabled' as TargetStatusRowName, count: disabledCount },
    ];
  }, [dataset.machines]);

  const healthyCount = targetStatusRows[0]?.count ?? 0;

  const targetTagRows = useMemo(() => {
    const byId = new Map<string, string>();
    const byName = new Map<string, string>();
    const tagCount = new Map<string, number>();

    dataset.targetTags.forEach((tag) => {
      byId.set(String(tag.id), tag.name);
      byName.set(tag.name.toLowerCase(), tag.name);
      tagCount.set(tag.name, 0);
    });

    dataset.machines.forEach((machine) => {
      const matchedTags = new Set<string>();
      (machine.roles ?? []).forEach((roleRaw) => {
        const normalized = normalizeTagName(roleRaw, byId, byName);
        if (normalized) matchedTags.add(normalized);
      });
      matchedTags.forEach((tagName) => tagCount.set(tagName, (tagCount.get(tagName) ?? 0) + 1));
    });

    const normalizedFilter = tagFilter.trim().toLowerCase();
    return dataset.targetTags
      .filter((tag) => !normalizedFilter || tag.name.toLowerCase().includes(normalizedFilter))
      .sort((left, right) => left.name.localeCompare(right.name))
      .map((tag) => ({ name: tag.name, count: tagCount.get(tag.name) ?? 0 }));
  }, [dataset.machines, dataset.targetTags, tagFilter]);

  const deploymentAccountRows = useMemo(() => {
    const normalizedFilter = accountFilter.trim().toLowerCase();
    return dataset.deploymentAccounts
      .filter((account) => !normalizedFilter || account.name.toLowerCase().includes(normalizedFilter))
      .sort((left, right) => left.name.localeCompare(right.name))
      .map((account) => ({
        id: account.id,
        name: account.name,
        typeLabel: accountTypeLabel[account.accountType] ?? `Type ${account.accountType}`,
      }));
  }, [dataset.deploymentAccounts, accountFilter]);

  const externalFeedRows = useMemo(() => {
    const normalizedFilter = feedFilter.trim().toLowerCase();
    return dataset.externalFeeds
      .filter((feed) => !normalizedFilter || feed.name.toLowerCase().includes(normalizedFilter))
      .sort((left, right) => left.name.localeCompare(right.name))
      .map((feed) => ({ id: feed.id, name: feed.name, type: feed.feedType }));
  }, [dataset.externalFeeds, feedFilter]);

  const certificateRows = useMemo(() => {
    const normalizedFilter = certificateFilter.trim().toLowerCase();
    return dataset.certificates
      .filter((certificate) => !normalizedFilter || certificate.name.toLowerCase().includes(normalizedFilter))
      .sort((left, right) => left.name.localeCompare(right.name))
      .map((certificate) => ({
        id: certificate.id,
        name: certificate.name,
        isExpired: certificate.isExpired,
        statusText: certificate.isExpired ? 'Expired' : 'Valid',
      }));
  }, [dataset.certificates, certificateFilter]);

  const expiredCertCount = useMemo(
    () => dataset.certificates.filter((cert) => cert.isExpired).length,
    [dataset.certificates],
  );

  const statusIcon = (status: TargetStatusRowName) => {
    if (status === 'Healthy') return <CheckCircleFilled className="text-emerald-600" />;
    return <CloseCircleFilled className="text-slate-400" />;
  };

  return (
    <PageContainer>
      <ListHeader
        title="Infrastructure Overview"
        description="A live summary of your environments, deployment targets, accounts, feeds and certificates."
      />

      {loading ? (
        <OverviewSkeleton />
      ) : (
        <div className="space-y-6">
          {/* Calm KPI Summary Strip */}
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
            <MetricTile
              label="Environments"
              value={dataset.environments.length}
              sublabel="Configured stages"
              icon={<AppstoreOutlined />}
              to={paths.environments}
            />
            <MetricTile
              label="Deployment Targets"
              value={dataset.machines.length}
              sublabel={dataset.machines.length > 0 ? `${healthyCount} healthy` : 'No targets yet'}
              icon={<CloudServerOutlined />}
              to={paths.deploymentTargets}
            />
            <MetricTile
              label="Accounts"
              value={dataset.deploymentAccounts.length}
              sublabel="Cloud & server credentials"
              icon={<KeyOutlined />}
              to={paths.deploymentAccounts}
            />
            <MetricTile
              label="External Feeds"
              value={dataset.externalFeeds.length}
              sublabel="Package registries"
              icon={<LinkOutlined />}
              to={paths.externalFeeds}
            />
            <MetricTile
              label="Certificates"
              value={dataset.certificates.length}
              sublabel={expiredCertCount > 0 ? `${expiredCertCount} expired` : 'All valid'}
              icon={<SafetyCertificateOutlined />}
              to={paths.certificates}
            />
          </div>

          {/* Detail cards grid */}
          <div className="grid grid-cols-1 xl:grid-cols-2 2xl:grid-cols-3 gap-5">
            <OverviewCard
              title="Environments"
              icon={<AppstoreOutlined />}
              linkTo={paths.environments}
              count={dataset.environments.length}
              footerText={`View all ${environmentRows.length} environments`}
            >
              <CardFilter value={envFilter} onChange={setEnvFilter} placeholder="Filter environments…" />
              <div className="overflow-y-auto overflow-x-hidden max-h-[340px] divide-y divide-slate-900/[0.045]">
                {environmentRows.map((row) => (
                  <SummaryRow
                    key={row.id}
                    icon={<AppstoreOutlined />}
                    label={row.name}
                    to={paths.environments}
                    rightText={`${row.count} ${row.count === 1 ? 'target' : 'targets'}`}
                  />
                ))}
                {environmentRows.length === 0 && <div className="text-[13px] text-slate-400 py-6 text-center">No environments</div>}
              </div>
            </OverviewCard>

            <OverviewCard
              title="Deployment Targets"
              icon={<CloudServerOutlined />}
              linkTo={paths.deploymentTargets}
              count={dataset.machines.length}
              footerText="Manage deployment targets"
            >
              <div className="overflow-y-auto overflow-x-hidden max-h-[340px] divide-y divide-slate-900/[0.045]">
                {deploymentTargetRows.map((row) => (
                  <SummaryRow
                    key={row.name}
                    icon={<CloudServerOutlined />}
                    label={row.name}
                    to={paths.deploymentTargets}
                    rightText={String(row.count)}
                  />
                ))}
                {deploymentTargetRows.length === 0 && <div className="text-[13px] text-slate-400 py-6 text-center">No deployment targets</div>}
              </div>
            </OverviewCard>

            <OverviewCard
              title="Target Health"
              icon={<CheckCircleFilled className="text-emerald-600" />}
              linkTo={paths.deploymentTargets}
              count={dataset.machines.length}
              footerText="Inspect target health"
            >
              <div className="overflow-y-auto overflow-x-hidden max-h-[340px] divide-y divide-slate-900/[0.045]">
                {targetStatusRows.map((row) => (
                  <SummaryRow
                    key={row.name}
                    icon={statusIcon(row.name)}
                    label={row.name}
                    to={paths.deploymentTargets}
                    rightText={String(row.count)}
                  />
                ))}
              </div>
            </OverviewCard>

            <OverviewCard
              title="Target Tags"
              icon={<TagOutlined />}
              linkTo={paths.deploymentTargets}
              count={dataset.targetTags.length}
              footerText={`${targetTagRows.length} tags`}
            >
              <CardFilter value={tagFilter} onChange={setTagFilter} placeholder="Filter tags…" />
              <div className="overflow-y-auto overflow-x-hidden max-h-[340px] divide-y divide-slate-900/[0.045]">
                {targetTagRows.map((row) => (
                  <SummaryRow
                    key={row.name}
                    icon={<TagOutlined />}
                    label={row.name}
                    to={paths.deploymentTargets}
                    rightText={String(row.count)}
                  />
                ))}
                {targetTagRows.length === 0 && <div className="text-[13px] text-slate-400 py-6 text-center">No target tags</div>}
              </div>
            </OverviewCard>

            <OverviewCard
              title="Deployment Accounts"
              icon={<KeyOutlined />}
              linkTo={paths.deploymentAccounts}
              count={dataset.deploymentAccounts.length}
              footerText={`View all ${deploymentAccountRows.length} accounts`}
            >
              <CardFilter value={accountFilter} onChange={setAccountFilter} placeholder="Filter accounts…" />
              <div className="overflow-y-auto overflow-x-hidden max-h-[340px] divide-y divide-slate-900/[0.045]">
                {deploymentAccountRows.map((row) => (
                  <SummaryRow
                    key={row.id}
                    icon={<KeyOutlined />}
                    label={row.name}
                    to={paths.deploymentAccounts}
                    rightText={row.typeLabel}
                  />
                ))}
                {deploymentAccountRows.length === 0 && <div className="text-[13px] text-slate-400 py-6 text-center">No deployment accounts</div>}
              </div>
            </OverviewCard>

            <OverviewCard
              title="External Feeds"
              icon={<LinkOutlined />}
              linkTo={paths.externalFeeds}
              count={dataset.externalFeeds.length}
              footerText={`View all ${externalFeedRows.length} feeds`}
            >
              <CardFilter value={feedFilter} onChange={setFeedFilter} placeholder="Filter feeds…" />
              <div className="overflow-y-auto overflow-x-hidden max-h-[340px] divide-y divide-slate-900/[0.045]">
                {externalFeedRows.map((row) => (
                  <SummaryRow
                    key={row.id}
                    icon={<LinkOutlined />}
                    label={row.name}
                    to={paths.externalFeeds}
                    rightText={row.type}
                  />
                ))}
                {externalFeedRows.length === 0 && <div className="text-[13px] text-slate-400 py-6 text-center">No external feeds</div>}
              </div>
            </OverviewCard>

            <OverviewCard
              title="Certificates"
              icon={<SafetyCertificateOutlined />}
              linkTo={paths.certificates}
              count={dataset.certificates.length}
              footerText={`View all ${certificateRows.length} certificates`}
            >
              <CardFilter value={certificateFilter} onChange={setCertificateFilter} placeholder="Filter certificates…" />
              <div className="overflow-y-auto overflow-x-hidden max-h-[340px] divide-y divide-slate-900/[0.045]">
                {certificateRows.map((row) => (
                  <SummaryRow
                    key={row.id}
                    icon={<SafetyCertificateOutlined />}
                    label={row.name}
                    to={paths.certificates}
                    rightText={row.statusText}
                    labelClassName={row.isExpired ? 'text-rose-600' : 'text-slate-800'}
                  />
                ))}
                {certificateRows.length === 0 && <div className="text-[13px] text-slate-400 py-6 text-center">No certificates</div>}
              </div>
            </OverviewCard>
          </div>
        </div>
      )}
    </PageContainer>
  );
};

export default InfrastructureOverviewPage;
