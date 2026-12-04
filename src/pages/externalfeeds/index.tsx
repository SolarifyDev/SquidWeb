import React, { useCallback, useEffect, useState } from 'react';
import { message } from 'antd';
import { CloudDownloadOutlined, PlusOutlined } from '@ant-design/icons';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import PageContainer from 'components/PageContainer';
import { DetailHeader, EmptyState, ListPage, ListPagination, ListRows, ListSearch, ListSkeleton, NoMatches, ResourceRow, RowMenu, confirmDelete } from 'components/listPage/ListPage';
import { useClientList } from 'components/listPage/useClientList';
import { showDeleteFailure } from 'components/deleteFailure';
import { useSpace } from 'contexts/SpaceContext';
import { ExternalFeedDto, deleteExternalFeed, getExternalFeeds } from 'pages/apis/externalFeed';
import { isBuiltInFeedType } from 'pages/apis/builtInPackages';
import { apiErrorMessage } from 'utils/apiErrors';
import { peekViewCache, writeViewCache } from 'utils/readCache';
import { feedMatches, feedTypeMeta, isKnownFeedType, sortFeeds } from './externalFeedModel';
import { FeedTypeIcon, FeedTypePicker } from './ExternalFeedSections';
import { FeedEditor } from './FeedEditor';
import { FeedTestModal } from './FeedTestModal';
import './externalFeeds.css';

// One route, three views chosen by the query string so every view is a real, shareable link:
//   (none) → list · ?new → pick a type · ?new&type=… → create form · ?feedId=… → edit form.
interface FeedView {
  feedId?: number;
  isNew: boolean;
  newType?: string;
}

function readView(search: string): FeedView {
  const params = new URLSearchParams(search);
  const feedId = Number(params.get('feedId'));
  const type = params.get('type');

  return { feedId: Number.isFinite(feedId) && feedId > 0 ? feedId : undefined, isNew: params.has('new'), newType: isKnownFeedType(type) ? type : undefined };
}

function useFeeds(spaceId: number) {
  const cacheKey = `external-feeds:${spaceId}`;
  const cached = peekViewCache<ExternalFeedDto[]>(cacheKey);
  const [feeds, setFeeds] = useState<ExternalFeedDto[]>(() => cached ?? []);
  const [loading, setLoading] = useState(() => !cached);

  const reload = useCallback(async () => {
    try {
      const res = await getExternalFeeds({ spaceId });
      const next = sortFeeds((res.externalFeeds ?? []).filter((feed) => !isBuiltInFeedType(feed.feedType)));
      writeViewCache(cacheKey, next);
      setFeeds(next);
    } catch (error) {
      if (!peekViewCache<ExternalFeedDto[]>(cacheKey)) {
        message.error(apiErrorMessage(error, 'Failed to load external feeds'));
      }
    } finally {
      setLoading(false);
    }
  }, [spaceId, cacheKey]);

  useEffect(() => {
    const warm = peekViewCache<ExternalFeedDto[]>(cacheKey);
    if (warm) {
      setFeeds(warm);
      setLoading(false);
    }
    void reload();
  }, [reload, cacheKey]);

  const upsert = (saved: ExternalFeedDto) => setFeeds((current) => sortFeeds([...current.filter((feed) => feed.id !== saved.id), saved]));
  const remove = (id: number) => setFeeds((current) => current.filter((feed) => feed.id !== id));

  return { feeds, loading, reload, upsert, remove };
}

const ExternalFeeds: React.FC = () => {
  const { space } = useSpace();
  const location = useLocation();
  const navigate = useNavigate();
  const { feeds, loading, upsert, remove } = useFeeds(space.id);

  const basePath = `/${space.slug}/external/feeds`;
  const feedPath = (id: number) => `${basePath}?feedId=${id}`;
  const view = readView(location.search);

  const handleSaved = (saved: ExternalFeedDto, created: boolean) => {
    upsert(saved);
    if (created) navigate(feedPath(saved.id), { replace: true });
  };

  const handleDeleted = (deleted: ExternalFeedDto) => {
    remove(deleted.id);
    message.success('Feed deleted');
    navigate(basePath);
  };

  if (view.isNew && view.newType) {
    return <FeedEditor spaceId={space.id} feedType={view.newType} listPath={basePath} changeTypePath={`${basePath}?new`} onSaved={handleSaved} onDeleted={handleDeleted} />;
  }

  if (view.isNew) return <FeedTypeStep basePath={basePath} />;

  if (view.feedId) {
    const feed = feeds.find((item) => item.id === view.feedId);
    if (feed) return <FeedEditor spaceId={space.id} feedType={feed.feedType} feed={feed} listPath={basePath} changeTypePath={basePath} onSaved={handleSaved} onDeleted={handleDeleted} />;

    return <MissingFeed basePath={basePath} loading={loading} />;
  }

  return <FeedList feeds={feeds} loading={loading} basePath={basePath} feedPath={feedPath} onRemoved={remove} />;
};

// ── List ─────────────────────────────────────────────────────────────────────

interface FeedListProps {
  feeds: ExternalFeedDto[];
  loading: boolean;
  basePath: string;
  feedPath: (id: number) => string;
  onRemoved: (id: number) => void;
}

function FeedList({ feeds, loading, basePath, feedPath, onRemoved }: FeedListProps) {
  const navigate = useNavigate();
  const list = useClientList(feeds, feedMatches);
  const [testFeed, setTestFeed] = useState<ExternalFeedDto | null>(null);

  const addButton = <Link to={`${basePath}?new`} className="sq-btn sq-btn-primary"><PlusOutlined />Add Feed</Link>;

  const askDelete = (feed: ExternalFeedDto) => confirmDelete({
    kind: 'feed',
    name: feed.name,
    consequence: 'Steps and channels that pull packages from this feed will fail until they are pointed at another feed.',
    onConfirm: () => deleteExternalFeed(feed.id).then(() => onRemoved(feed.id)).catch((error) => showDeleteFailure(error, 'The feed could not be deleted')),
  });

  const rowMenu = (feed: ExternalFeedDto) => (
    <RowMenu items={[
      { key: 'edit', label: 'Edit', onClick: () => navigate(feedPath(feed.id)) },
      { key: 'test', label: 'Test', onClick: () => setTestFeed(feed) },
      { type: 'divider' },
      { key: 'delete', label: 'Delete', danger: true, onClick: () => askDelete(feed) },
    ]} />
  );

  const renderBody = () => {
    if (loading && feeds.length === 0) return <ListSkeleton />;
    if (feeds.length === 0) return <EmptyState icon={<CloudDownloadOutlined />} title="No external feeds yet" description="External feeds let deployments pull packages, container images and Helm charts from Docker Hub, NuGet, Maven, GitHub and other repositories." action={addButton} />;
    if (list.filtered.length === 0) return <NoMatches query={list.query} onClear={() => list.setQuery('')} />;

    return (
      <ListRows>
        {list.visible.map((feed) => (
          <ResourceRow key={feed.id} to={feedPath(feed.id)} icon={<FeedTypeIcon feedType={feed.feedType} />} title={feed.name} description={feed.feedUri || 'No URL'} meta={<span>{feedTypeMeta(feed.feedType).label}</span>} actions={rowMenu(feed)} />
        ))}
      </ListRows>
    );
  };

  return (
    <ListPage
      title="External Feeds"
      description="Package repositories and container registries that deployments pull packages from."
      actions={addButton}
      toolbar={feeds.length > 0 ? <ListSearch value={list.query} onChange={list.setQuery} placeholder="Filter by name, URL or type…" /> : undefined}
      footer={<ListPagination page={list.page} pageSize={list.pageSize} total={list.filtered.length} onChange={list.setPage} />}
    >
      {renderBody()}
      <FeedTestModal feed={testFeed} onClose={() => setTestFeed(null)} />
    </ListPage>
  );
}

// ── Other views ──────────────────────────────────────────────────────────────

function FeedTypeStep({ basePath }: { basePath: string }) {
  return (
    <PageContainer>
      <DetailHeader backTo={basePath} backLabel="External Feeds" title="Add Feed" />
      <p className="m-0 mb-5 text-[13.5px] text-slate-500">What kind of feed is it? The type decides which settings the feed needs.</p>
      <FeedTypePicker linkFor={(feedType) => `${basePath}?new&type=${encodeURIComponent(feedType)}`} />
    </PageContainer>
  );
}

function MissingFeed({ basePath, loading }: { basePath: string; loading: boolean }) {
  return (
    <ListPage title="External Feeds">
      {loading ? <ListSkeleton rows={1} /> : <EmptyState icon={<CloudDownloadOutlined />} title="This feed no longer exists" description="It may have been deleted or the link is out of date." action={<Link to={basePath} className="sq-btn sq-btn-secondary">Back to External Feeds</Link>} />}
    </ListPage>
  );
}

export default ExternalFeeds;
