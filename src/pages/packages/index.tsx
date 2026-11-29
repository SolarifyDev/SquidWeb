import { useEffect, useState } from 'react'
import { Button, Input, Modal, Table, message } from 'antd'
import { LeftOutlined, RightOutlined, SearchOutlined } from '@ant-design/icons'
import { Link } from 'react-router-dom'
import PageContainer from 'components/PageContainer'
import { useSpace } from 'contexts/SpaceContext'
import { usePermissions } from 'contexts/PermissionContext'
import { listBuiltInPackages, PACKAGE_PAGE_SIZE, type BuiltInPackageDto } from 'pages/apis/builtInPackages'
import { UploadPanel } from './UploadPanel'
import { RetentionCard } from './RetentionCard'
import { StorageCard } from './StorageCard'
import { apiErrorMessage, formatBytes, formatDate } from './packageUi'

const SEARCH_DELAY_MS = 300

/** "1 - 30 of 135 Packages"; an older server sends no total, so only the range is shown. */
export function describePage(skip: number, count: number, total: number | null) {
  if (count === 0) return total === 0 ? '0 Packages' : ''

  const range = `${skip + 1} - ${skip + count}`

  return total != null ? `${range} of ${total} Packages` : range
}

const SquidPackages = () => {
  const { space } = useSpace()
  const { hasPermission } = usePermissions()
  const canEdit = hasPermission('FeedEdit')
  const [feedId, setFeedId] = useState<number | null>(null)
  const [packages, setPackages] = useState<BuiltInPackageDto[]>([])
  const [total, setTotal] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const [skip, setSkip] = useState(0)
  const [reloadKey, setReloadKey] = useState(0)
  const [uploading, setUploading] = useState(false)

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed === filter) return

    const timer = setTimeout(() => {
      setFilter(trimmed)
      setSkip(0)
    }, SEARCH_DELAY_MS)

    return () => clearTimeout(timer)
  }, [query, filter])

  useEffect(() => {
    if (!space?.id) return

    let cancelled = false

    setLoading(true)
    listBuiltInPackages(filter, { skip, take: PACKAGE_PAGE_SIZE })
      .then((data) => {
        if (cancelled) return
        setFeedId(data.feedId)
        setPackages(data.packages ?? [])
        setTotal(typeof data.totalCount === 'number' ? data.totalCount : null)
      })
      .catch((error) => {
        if (!cancelled) message.error(apiErrorMessage(error, 'Failed to load packages'))
      })
      .finally(() => !cancelled && setLoading(false))

    return () => {
      cancelled = true
    }
  }, [space?.id, filter, skip, reloadKey])

  // A server that sends no total also ignores skip (both arrived together), so asking it for the next page would repeat this one.
  const hasNext = total != null && skip + PACKAGE_PAGE_SIZE < total
  const hasPrevious = skip > 0
  const pageText = describePage(skip, packages.length, total)
  const showEmpty = !loading && packages.length === 0 && skip === 0
  const uploadButton = canEdit && (
    <Button type="primary" className="!bg-green-700 hover:!bg-green-800 !border-green-700 text-sm font-semibold" onClick={() => setUploading(true)}>
      Upload package
    </Button>
  )

  return (
    <PageContainer title="Built-in Package Repository" actions={uploadButton}>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1 overflow-hidden rounded-xl border border-slate-200/70 bg-white shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 px-5 py-3">
            <Input
              placeholder="Search by name"
              prefix={<SearchOutlined className="text-gray-400" />}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              allowClear
              style={{ maxWidth: 300 }}
            />
            <div className="flex items-center gap-2 text-sm text-gray-600">
              <span data-testid="pager-text">{pageText}</span>
              <Button size="small" aria-label="Previous page" icon={<LeftOutlined />} disabled={!hasPrevious || loading} onClick={() => setSkip(Math.max(0, skip - PACKAGE_PAGE_SIZE))} />
              <Button size="small" aria-label="Next page" icon={<RightOutlined />} disabled={!hasNext || loading} onClick={() => setSkip(skip + PACKAGE_PAGE_SIZE)} />
            </div>
          </div>
          {showEmpty ? (
            <div data-testid="empty-state" className="px-6 py-12 text-center text-sm text-gray-500">
              {filter ? (
                <>No packages match &quot;{filter}&quot;.</>
              ) : (
                <>
                  <div>No packages yet.</div>
                  {canEdit && <div className="mt-3">{uploadButton}</div>}
                </>
              )}
            </div>
          ) : (
            <Table<BuiltInPackageDto>
              rowKey="packageId"
              loading={loading}
              dataSource={packages}
              pagination={false}
              columns={[
                {
                  title: 'ID',
                  dataIndex: 'packageId',
                  render: (value: string) => (
                    <Link to={`/${space.slug}/library/packages/${encodeURIComponent(value)}`} className="font-semibold text-squid-blue hover:underline">
                      {value}
                    </Link>
                  ),
                },
                { title: 'Highest version', dataIndex: 'highestVersion', render: (value?: string | null) => value || '—' },
                { title: 'Versions', dataIndex: 'versionCount' },
                { title: 'Size', dataIndex: 'totalSizeBytes', render: (value?: number | null) => (typeof value === 'number' ? formatBytes(value) : '—') },
                { title: 'Last published', dataIndex: 'lastPublishedDate', render: (value: string) => formatDate(value) },
              ]}
            />
          )}
        </div>
        <div className="flex w-full flex-col gap-4 lg:w-80 lg:shrink-0">
          <RetentionCard spaceId={space.id} canEdit={canEdit} refreshKey={reloadKey} />
          <StorageCard spaceSlug={space.slug} canManage={hasPermission('AdministerSystem')} refreshKey={reloadKey} />
        </div>
      </div>
      <Modal open={uploading} title="Upload package" footer={null} destroyOnClose maskClosable={false} width={720} onCancel={() => setUploading(false)}>
        <UploadPanel canEdit={canEdit} feedId={feedId} spaceId={space.id} onUploaded={() => setReloadKey((key) => key + 1)} />
      </Modal>
    </PageContainer>
  )
}

export default SquidPackages
