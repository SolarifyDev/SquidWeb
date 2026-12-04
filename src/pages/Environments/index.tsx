import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { message } from 'antd';
import { ClusterOutlined, DownOutlined, LockOutlined, PlusOutlined } from '@ant-design/icons';
import { EmptyState, ListGroup, ListPage, ListRows, ListSearch, ListSkeleton, NoMatches, ResourceRow, RowMenu, StatusChip, StatusDot, type StatusTone } from 'components/listPage/ListPage';
import { createEnvironment, getEnvironments, type EnvironmentDto } from 'pages/apis/environment';
import { getMachines, type MachineDto } from 'pages/apis/machine';
import { useSpace } from 'contexts/SpaceContext';
import { resolveMachineHealthState } from 'pages/deploymentTargets';
import { peekViewCache, writeViewCache } from 'utils/readCache';
import { AddEnvironmentModal, type NewEnvironment } from './AddEnvironmentModal';
import { ProtectedEnvironmentSwitch } from './ProtectedEnvironmentSwitch';
import { allExpanded, buildEnvironmentRows, environmentMatches, nextSortOrder, replaceEnvironment, targetCountLabel, toEnvironmentSlug, toggleKey, type EnvironmentRow, type EnvironmentTarget, type HealthState } from './environmentsModel';

const HEALTH_TONE: Record<HealthState, StatusTone> = {
  Healthy: 'success',
  Unhealthy: 'danger',
  Unavailable: 'warning',
  Unknown: 'neutral',
  Disabled: 'neutral',
};

interface LoadedData {
  environments: EnvironmentDto[];
  machines: MachineDto[];
}

async function loadMachinesOrEmpty(spaceId: number): Promise<MachineDto[]> {
  try {
    const response = await getMachines({ pageSize: 1000, spaceId });
    return response.machines ?? [];
  } catch (error) {
    console.error('Failed to load machines', error);
    message.warning('Could not load deployment targets — showing environments only');
    return [];
  }
}

// Loads environments + targets; hydrates instantly from SWR cache on revisit and refreshes quietly.
function useEnvironmentData(spaceId: number | undefined) {
  const cacheKey = spaceId ? `environments:${spaceId}` : '';
  const [data, setData] = useState<LoadedData | null>(() => (cacheKey ? peekViewCache<LoadedData>(cacheKey) ?? null : null));

  const reload = useCallback(async (silent = false) => {
    if (!spaceId) return;

    try {
      const [environmentResponse, machines] = await Promise.all([
        getEnvironments({ pageSize: 1000, spaceId }, silent ? { silentLoading: true } : undefined),
        loadMachinesOrEmpty(spaceId),
      ]);
      const fresh: LoadedData = { environments: environmentResponse.environments ?? [], machines };
      if (cacheKey) writeViewCache(cacheKey, fresh);
      setData(fresh);
    } catch (error) {
      console.error('Failed to load environments', error);
      message.error(error instanceof Error ? error.message : 'Failed to load environments');
      setData((previous) => previous ?? { environments: [], machines: [] });
    }
  }, [spaceId, cacheKey]);

  useEffect(() => {
    const warm = cacheKey ? peekViewCache<LoadedData>(cacheKey) : undefined;
    if (warm) {
      setData(warm);
      void reload(true);
    } else {
      void reload(false);
    }
  }, [reload, cacheKey]);

  const updateEnvironment = useCallback((changed: EnvironmentDto) => {
    setData((previous) => {
      if (!previous) return previous;
      const next = { ...previous, environments: replaceEnvironment(previous.environments, changed) };
      if (cacheKey) writeViewCache(cacheKey, next);
      return next;
    });
  }, [cacheKey]);

  return { data, reload: () => reload(false), updateEnvironment };
}

const Environments = () => {
  const navigate = useNavigate();
  const { space } = useSpace();
  const { data, reload, updateEnvironment } = useEnvironmentData(space?.id);
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);

  const rows = useMemo(() => (data ? buildEnvironmentRows(data.environments, data.machines, resolveMachineHealthState) : []), [data]);
  const visibleRows = useMemo(() => rows.filter((row) => environmentMatches(row, query)), [rows, query]);
  const everyRowOpen = allExpanded(visibleRows, expanded);

  const addTargetPath = `/${space.slug}/deployment/targets/add`;

  const addEnvironment = async ({ name, description }: NewEnvironment) => {
    try {
      const created = await createEnvironment({ spaceId: space.id, slug: toEnvironmentSlug(name), name, description, sortOrder: nextSortOrder(data?.environments ?? []), useGuidedFailure: false, allowDynamicInfrastructure: false });
      setAdding(false);
      setExpanded((previous) => new Set(previous).add(String(created.id)));
      await reload();
    } catch (error) {
      console.error('Failed to create environment', error);
      message.error(error instanceof Error ? error.message : 'Failed to add the environment');
    }
  };

  const toggleAll = () => setExpanded(everyRowOpen ? new Set() : new Set(visibleRows.map((row) => row.key)));

  const addButton = <button type="button" className="sq-btn sq-btn-primary" onClick={() => setAdding(true)}><PlusOutlined />Add Environment</button>;

  const actions = (
    <>
      <button type="button" className="sq-btn sq-btn-quiet" onClick={() => navigate(addTargetPath)}>Add Deployment Target</button>
      {addButton}
    </>
  );

  const toolbar = rows.length > 0 ? (
    <>
      <ListSearch value={query} onChange={setQuery} placeholder="Filter by environment or target…" />
      <div className="flex-1" />
      <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" disabled={visibleRows.length === 0} onClick={toggleAll}>{everyRowOpen ? 'Collapse all' : 'Expand all'}</button>
    </>
  ) : undefined;

  const renderBody = () => {
    if (!data) return <ListSkeleton />;
    if (rows.length === 0) return <EmptyState icon={<ClusterOutlined />} title="No environments yet" description="Environments are the stages you deploy to — like Development, Test and Production. Add one, then add the deployment targets that live in it." action={addButton} />;
    if (visibleRows.length === 0) return <NoMatches query={query} onClear={() => setQuery('')} />;

    return (
      <ListRows>
        {visibleRows.map((row) => (
          <EnvironmentItem key={row.key} row={row} open={expanded.has(row.key)} spaceSlug={space.slug} onToggle={() => setExpanded((previous) => toggleKey(previous, row.key))} onAddTarget={() => navigate(addTargetPath)} onProtectionChanged={updateEnvironment} />
        ))}
      </ListRows>
    );
  };

  return (
    <>
      <ListPage title="Environments" description="The stages you deploy to, and the health of the deployment targets in each." actions={actions} toolbar={toolbar}>
        {renderBody()}
      </ListPage>

      <AddEnvironmentModal open={adding} existingNames={rows.map((row) => row.name)} onCancel={() => setAdding(false)} onAdd={addEnvironment} />
    </>
  );
};

// ── Environment row ──────────────────────────────────────────────────────────

interface EnvironmentItemProps {
  row: EnvironmentRow;
  open: boolean;
  spaceSlug: string;
  onToggle: () => void;
  onAddTarget: () => void;
  onProtectionChanged: (environment: EnvironmentDto) => void;
}

function EnvironmentItem({ row, open, spaceSlug, onToggle, onAddTarget, onProtectionChanged }: EnvironmentItemProps) {
  const menu = [{ key: 'add-target', label: 'Add Deployment Target', onClick: onAddTarget }];

  const actions = (
    <>
      <RowMenu items={menu} />
      <button type="button" className="sq-btn sq-btn-icon" aria-label={open ? `Collapse ${row.name}` : `Expand ${row.name}`} aria-expanded={open} onClick={onToggle}>
        <DownOutlined className={`transition-transform duration-200 ${open ? 'rotate-180' : ''}`} style={{ fontSize: 11 }} />
      </button>
    </>
  );

  const badges = row.isProtected ? <StatusChip tone="neutral" dot={false}><LockOutlined aria-hidden />Protected</StatusChip> : undefined;

  return (
    <div>
      <ResourceRow onClick={onToggle} icon={<ClusterOutlined />} title={row.name} badges={badges} description={row.description || targetCountLabel(row.total)} meta={<HealthSummary row={row} />} actions={actions} />
      {open ? (
        <>
          <ProtectedEnvironmentSwitch environment={row} onChanged={onProtectionChanged} />
          <EnvironmentTargets row={row} spaceSlug={spaceSlug} onAddTarget={onAddTarget} />
        </>
      ) : null}
    </div>
  );
}

// "● 3 Healthy  ● 1 Unavailable" — one dot per health state present.
function HealthSummary({ row }: { row: EnvironmentRow }) {
  if (row.total === 0) return <span className="text-slate-400">No targets</span>;

  return (
    <span className="flex items-center gap-3" aria-label="Target health">
      {row.counts.map(({ state, count }) => (
        <span key={state} className="inline-flex items-center gap-1.5 tabular-nums">
          <StatusDot tone={HEALTH_TONE[state]} />
          {count} {state}
        </span>
      ))}
    </span>
  );
}

function EnvironmentTargets({ row, spaceSlug, onAddTarget }: { row: EnvironmentRow; spaceSlug: string; onAddTarget: () => void }) {
  if (row.total === 0) {
    return (
      <div className="border-t border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)]/60 px-5 py-4 text-[13px] text-[var(--sq-text-tertiary)]">
        Nothing deploys here yet. <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={onAddTarget}>Add Deployment Target</button>
      </div>
    );
  }

  return (
    <div className="border-t border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)]/60 pl-6">
      {row.groups.map((group) => (
        <ListGroup key={group.state} title={group.state} count={group.targets.length}>
          {group.targets.map((target) => <TargetRow key={target.id} target={target} spaceSlug={spaceSlug} />)}
        </ListGroup>
      ))}
    </div>
  );
}

function TargetRow({ target, spaceSlug }: { target: EnvironmentTarget; spaceSlug: string }) {
  const description = [target.type, target.url].filter(Boolean).join(' · ');
  const roles = target.roles.length > 0 ? <span className="max-w-[260px] truncate">{target.roles.join(', ')}</span> : undefined;

  return <ResourceRow to={`/${spaceSlug}/deployment/targets/${target.id}`} icon={<ClusterOutlined />} title={target.name} badges={<StatusChip tone={HEALTH_TONE[target.state]}>{target.state}</StatusChip>} description={description} meta={roles} />;
}

export default Environments;
