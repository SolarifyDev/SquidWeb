import React, { useCallback, useEffect, useState } from 'react';
import { message } from 'antd';
import { NodeIndexOutlined, PlusOutlined } from '@ant-design/icons';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { EmptyState, ListPage, ListPagination, ListRows, ListSearch, ListSkeleton, NoMatches, ResourceRow, RowMenu, confirmDelete } from 'components/listPage/ListPage';
import { useClientList } from 'components/listPage/useClientList';
import { showDeleteFailure } from 'components/deleteFailure';
import { useSpace } from 'contexts/SpaceContext';
import { getLifecycles } from 'pages/apis/lifecycle';
import { getEnvironments } from 'pages/apis/environment';
import { apiErrorMessage } from 'utils/apiErrors';
import { peekViewCache, writeViewCache } from 'utils/readCache';
import { LifecycleRow, findLinkedLifecycle, isLinkedToLifecycle, lifecycleFromDto, lifecycleMatches } from './lifecycleModel';
import { LifecycleEditor, deleteLifecycle } from './LifecycleEditor';
import { PhaseChainPills } from './LifecycleSections';
import type { EnvironmentOption } from './PhaseCard';

// One route, views chosen by the query string so each is a real link:
//   (none) → list · ?new → create · ?lifecycleId=… (or legacy ?lifecycleSlug=…) → edit.
function useLifecycles(spaceId: number) {
  const cacheKey = `lifecycles:${spaceId}`;
  const cached = peekViewCache<LifecycleRow[]>(cacheKey);
  const [rows, setRows] = useState<LifecycleRow[]>(() => cached ?? []);
  const [loading, setLoading] = useState(() => !cached);

  const reload = useCallback(async (silent = false) => {
    try {
      const res = await getLifecycles({ pageSize: 1000 }, silent ? { silentLoading: true } : undefined);
      const next = res.lifecycles.map(lifecycleFromDto).sort((a, b) => a.name.localeCompare(b.name));
      writeViewCache(cacheKey, next);
      setRows(next);
    } catch (error) {
      message.error(apiErrorMessage(error, 'Failed to load lifecycles'));
    } finally {
      setLoading(false);
    }
  }, [spaceId, cacheKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const warm = peekViewCache<LifecycleRow[]>(cacheKey);
    if (warm) {
      setRows(warm);
      setLoading(false);
      void reload(true);
    } else {
      setLoading(true);
      void reload(false);
    }
  }, [reload, cacheKey]);

  const remove = (id: number) => setRows((current) => current.filter((row) => row.id !== id));

  return { rows, loading, reload: () => reload(false), remove };
}

function useEnvironmentOptions(spaceId: number) {
  const [environments, setEnvironments] = useState<EnvironmentOption[]>([]);

  useEffect(() => {
    getEnvironments({ pageIndex: 1, pageSize: 1000 })
      .then((res) => setEnvironments((res.environments ?? []).map((env) => ({ id: env.id, name: env.name })).sort((a, b) => a.name.localeCompare(b.name))))
      .catch(() => setEnvironments([]));
  }, [spaceId]);

  return environments;
}

const Lifecycles: React.FC = () => {
  const { space } = useSpace();
  const location = useLocation();
  const navigate = useNavigate();
  const { rows, loading, reload, remove } = useLifecycles(space.id);
  const environments = useEnvironmentOptions(space.id);

  const basePath = `/${space.slug}/lifecycles`;
  const lifecyclePath = (id: number) => `${basePath}?lifecycleId=${id}`;

  const handleSaved = async (id: number | undefined, created: boolean) => {
    await reload();
    if (created) navigate(id ? lifecyclePath(id) : basePath, { replace: true });
  };

  const handleDeleted = (row: LifecycleRow) => {
    remove(row.id);
    message.success('Lifecycle deleted');
    navigate(basePath);
  };

  if (new URLSearchParams(location.search).has('new')) {
    return <LifecycleEditor spaceId={space.id} listPath={basePath} environments={environments} onSaved={handleSaved} onDeleted={handleDeleted} />;
  }

  if (isLinkedToLifecycle(location.search)) {
    const row = findLinkedLifecycle(rows, location.search);
    if (row) return <LifecycleEditor row={row} spaceId={space.id} listPath={basePath} environments={environments} onSaved={handleSaved} onDeleted={handleDeleted} />;

    return <MissingLifecycle basePath={basePath} loading={loading} />;
  }

  return <LifecycleList rows={rows} loading={loading} basePath={basePath} lifecyclePath={lifecyclePath} onRemoved={remove} />;
};

// ── List ─────────────────────────────────────────────────────────────────────

interface LifecycleListProps {
  rows: LifecycleRow[];
  loading: boolean;
  basePath: string;
  lifecyclePath: (id: number) => string;
  onRemoved: (id: number) => void;
}

function LifecycleList({ rows, loading, basePath, lifecyclePath, onRemoved }: LifecycleListProps) {
  const navigate = useNavigate();
  const list = useClientList(rows, lifecycleMatches);

  const addButton = <Link to={`${basePath}?new`} className="sq-btn sq-btn-primary"><PlusOutlined />Add Lifecycle</Link>;

  const askDelete = (row: LifecycleRow) => confirmDelete({
    kind: 'lifecycle',
    name: row.name,
    consequence: 'Projects and channels must not use it any more. This cannot be undone.',
    onConfirm: () => deleteLifecycle(row).then(() => onRemoved(row.id)).catch((error) => showDeleteFailure(error, 'The lifecycle could not be deleted')),
  });

  const rowMenu = (row: LifecycleRow) => (
    <RowMenu items={[
      { key: 'edit', label: 'Edit', onClick: () => navigate(lifecyclePath(row.id)) },
      { type: 'divider' },
      { key: 'delete', label: 'Delete', danger: true, onClick: () => askDelete(row) },
    ]} />
  );

  const renderBody = () => {
    if (loading && rows.length === 0) return <ListSkeleton />;
    if (rows.length === 0) return <EmptyState icon={<NodeIndexOutlined />} title="No lifecycles yet" description="Lifecycles decide the order releases are promoted through environments — for example Dev, then Test, then Production — and how long old releases are kept." action={addButton} />;
    if (list.filtered.length === 0) return <NoMatches query={list.query} onClear={() => list.setQuery('')} />;

    return (
      <ListRows>
        {list.visible.map((row) => (
          <ResourceRow key={row.id} to={lifecyclePath(row.id)} icon={<NodeIndexOutlined />} title={row.name} description={<PhaseChainPills phases={row.phases} />} meta={row.description ? <span className="max-w-[260px] truncate">{row.description}</span> : undefined} actions={rowMenu(row)} />
        ))}
      </ListRows>
    );
  };

  return (
    <ListPage
      title="Lifecycles"
      description="The order releases move through environments, and how long they are kept."
      actions={addButton}
      toolbar={rows.length > 0 ? <ListSearch value={list.query} onChange={list.setQuery} placeholder="Filter by name, description or phase…" /> : undefined}
      footer={<ListPagination page={list.page} pageSize={list.pageSize} total={list.filtered.length} onChange={list.setPage} />}
    >
      {renderBody()}
    </ListPage>
  );
}

function MissingLifecycle({ basePath, loading }: { basePath: string; loading: boolean }) {
  return (
    <ListPage title="Lifecycles">
      {loading ? <ListSkeleton rows={1} /> : <EmptyState icon={<NodeIndexOutlined />} title="This lifecycle no longer exists" description="It may have been deleted or the link is out of date." action={<Link to={basePath} className="sq-btn sq-btn-secondary">Back to Lifecycles</Link>} />}
    </ListPage>
  );
}

export default Lifecycles;
