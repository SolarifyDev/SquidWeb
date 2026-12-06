import React, { useEffect, useState } from 'react';
import { message } from 'antd';
import { PlusOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import PageContainer from 'components/PageContainer';
import { EmptyState, ListGroup, ListPage, ListPagination, ListRows, ListSearch, ListSkeleton, NoMatches, ResourceRow, RowMenu, StatusChip, confirmDelete } from 'components/listPage/ListPage';
import { useClientList } from 'components/listPage/useClientList';
import { getEnvironments, type EnvironmentDto } from 'pages/apis/environment';
import { deleteCertificates, getCertificates, type CertificateDto } from 'pages/apis/certificate';
import { showDeleteFailure } from 'components/deleteFailure';
import { useSpace } from 'contexts/SpaceContext';
import { peekViewCache, writeViewCache } from 'utils/readCache';
import CertificateCreate from './CertificateCreate';
import CertificateDetail from './CertificateDetail';
import { certificateMatches, certificateSummary, expiryStatus, mapCertificateDto, sortCertificates, type CertificateItem } from './certificatesModel';

// One route: the list, "?certificate=new" for the add form and "?certificate=<id>" for a certificate's detail.
const VIEW_PARAM = 'certificate';

function useCertificates(spaceId: number) {
  const cacheKey = `certificates:${spaceId}`;
  const cached = peekViewCache<CertificateItem[]>(cacheKey);
  const [loading, setLoading] = useState(() => !cached);
  const [certificates, setCertificates] = useState<CertificateItem[]>(() => cached ?? []);

  const reload = () => getCertificates({ pageSize: 1000 })
    .then((res) => {
      const next = sortCertificates((res.certificates ?? []).map(mapCertificateDto));
      writeViewCache(cacheKey, next);
      setCertificates(next);
    })
    .catch((error) => {
      if (!peekViewCache<CertificateItem[]>(cacheKey)) {
        message.error(error instanceof Error ? error.message : 'Certificates could not be loaded');
      }
    })
    .finally(() => setLoading(false));

  useEffect(() => {
    const warm = peekViewCache<CertificateItem[]>(cacheKey);
    if (warm) {
      setCertificates(warm);
      setLoading(false);
    }
    void reload();
  }, [cacheKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = (dto: CertificateDto) => setCertificates((prev) => sortCertificates([...prev, mapCertificateDto(dto)]));

  return { loading, certificates, reload, add };
}

function useEnvironmentList(spaceId: number) {
  const [environments, setEnvironments] = useState<EnvironmentDto[]>([]);

  useEffect(() => {
    let mounted = true;
    getEnvironments({ pageSize: 1000, spaceId }).then((res) => { if (mounted) setEnvironments(res.environments ?? []); }).catch(() => undefined);
    return () => { mounted = false; };
  }, [spaceId]);

  return environments;
}

function CertificateRow({ cert, onDelete, now }: { cert: CertificateItem; onDelete: (cert: CertificateItem) => void; now: Date }) {
  const expiry = expiryStatus(cert, now);

  return (
    <ResourceRow
      to={`?${VIEW_PARAM}=${cert.id}`}
      icon={<SafetyCertificateOutlined />}
      title={cert.name}
      badges={cert.archived ? <StatusChip tone="neutral" dot={false}>Archived</StatusChip> : null}
      description={certificateSummary(cert)}
      meta={expiry ? <StatusChip tone={expiry.tone}>{expiry.label}</StatusChip> : null}
      actions={<RowMenu items={[{ key: 'delete', label: 'Delete', danger: true, onClick: () => onDelete(cert) }]} />}
    />
  );
}

function NotFound({ backTo }: { backTo: string }) {
  return (
    <PageContainer>
      <div className="sq-list-card">
        <EmptyState icon={<SafetyCertificateOutlined />} title="Certificate not found" description="It may have been deleted." action={<Link to={backTo} className="sq-btn sq-btn-secondary">Back to Certificates</Link>} />
      </div>
    </PageContainer>
  );
}

const CertificatesPage: React.FC = () => {
  const { space } = useSpace();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const view = searchParams.get(VIEW_PARAM);

  const { loading, certificates, reload, add } = useCertificates(space.id);
  const environments = useEnvironmentList(space.id);
  const list = useClientList(certificates, certificateMatches);
  const now = new Date();

  const handleDelete = (cert: CertificateItem) => confirmDelete({
    kind: 'certificate',
    name: cert.name,
    consequence: 'Deployments that reference this certificate will fail until they use another one. This cannot be undone.',
    onConfirm: async () => {
      try {
        const result = await deleteCertificates({ ids: [cert.id] });
        if (result?.failIds?.includes(cert.id)) {
          message.error('The certificate could not be deleted');
          return;
        }
        message.success('Certificate deleted');
        navigate(pathname);
        void reload();
      } catch (error) {
        showDeleteFailure(error, 'The certificate could not be deleted');
      }
    },
  });

  const onCreated = (dto: CertificateDto) => {
    add(dto);
    navigate(`${pathname}?${VIEW_PARAM}=${dto.id}`, { replace: true });
  };

  if (view === 'new') return <CertificateCreate backTo={pathname} spaceId={space.id} environments={environments} onCreated={onCreated} />;

  if (view) {
    const cert = certificates.find((item) => String(item.id) === view);
    if (cert) return <CertificateDetail cert={cert} backTo={pathname} environments={environments} onDelete={() => handleDelete(cert)} />;
    if (loading) return <PageContainer><div className="sq-list-card"><ListSkeleton rows={3} /></div></PageContainer>;
    return <NotFound backTo={pathname} />;
  }

  const addButton = <Link to={`?${VIEW_PARAM}=new`} className="sq-btn sq-btn-primary"><PlusOutlined />Add Certificate</Link>;
  const active = list.visible.filter((cert) => !cert.archived);
  const archived = list.visible.filter((cert) => cert.archived);

  const renderBody = () => {
    if (loading && certificates.length === 0) return <ListSkeleton />;
    if (certificates.length === 0) return <EmptyState icon={<SafetyCertificateOutlined />} title="No certificates yet" description="Store X.509 certificates once and use them in deployments — for TLS bindings, client authentication and signing — without copying files around." action={addButton} />;
    if (list.filtered.length === 0) return <NoMatches query={list.query} onClear={() => list.setQuery('')} />;

    return (
      <>
        {active.length > 0 ? <ListRows>{active.map((cert) => <CertificateRow key={cert.id} cert={cert} onDelete={handleDelete} now={now} />)}</ListRows> : null}
        {archived.length > 0 ? <ListGroup title="Archived" count={archived.length}>{archived.map((cert) => <CertificateRow key={cert.id} cert={cert} onDelete={handleDelete} now={now} />)}</ListGroup> : null}
      </>
    );
  };

  return (
    <ListPage
      title="Certificates"
      description="X.509 certificates that deployments can use for TLS, client authentication and signing."
      actions={addButton}
      toolbar={certificates.length > 0 ? <ListSearch value={list.query} onChange={list.setQuery} placeholder="Filter by name, subject or thumbprint…" /> : undefined}
      footer={<ListPagination page={list.page} pageSize={list.pageSize} total={list.filtered.length} onChange={list.setPage} />}
    >
      {renderBody()}
    </ListPage>
  );
};

export default CertificatesPage;
