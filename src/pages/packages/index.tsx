import { useCallback, useEffect, useState } from 'react'
import { Modal, message } from 'antd'
import { CodeSandboxOutlined, UploadOutlined } from '@ant-design/icons'
import PageContainer from 'components/PageContainer'
import { EmptyState, ListPage, ListPagination, ListRows, ListSearch, ListSkeleton, NoMatches, ResourceRow } from 'components/listPage/ListPage'
import { useSpace } from 'contexts/SpaceContext'
import { usePermissions } from 'contexts/PermissionContext'
import { listBuiltInPackages, PACKAGE_PAGE_SIZE, type BuiltInPackageDto } from 'pages/apis/builtInPackages'
import { UploadPanel } from './UploadPanel'
import { RetentionCard } from './RetentionCard'
import { StorageCard } from './StorageCard'
import { apiErrorMessage, formatBytes, formatDate } from './packageUi'
import { knownTotal, packageSummary, pageOfSkip, skipOfPage } from './packagesModel'

const SEARCH_DELAY_MS = 300

interface PackagePage {
  feedId: number | null
  packages: BuiltInPackageDto[]
  total: number | null
  loaded: boolean
}

const EMPTY_PAGE: PackagePage = { feedId: null, packages: [], total: null, loaded: false }

// The filter box answers at once; the server is asked only once typing pauses, and always from page one.
function useDebouncedFilter(query: string, onSettled: () => void) {
  const [filter, setFilter] = useState('')

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed === filter) return

    const timer = setTimeout(() => {
      setFilter(trimmed)
      onSettled()
    }, SEARCH_DELAY_MS)

    return () => clearTimeout(timer)
  }, [query, filter, onSettled])

  return filter
}

// One server page of packages; the previous page stays on screen while the next one loads.
function usePackagePage(spaceId: number | undefined, filter: string, skip: number, reloadKey: number) {
  const [page, setPage] = useState<PackagePage>(EMPTY_PAGE)

  useEffect(() => {
    if (!spaceId) return

    let cancelled = false

    listBuiltInPackages(filter, { skip, take: PACKAGE_PAGE_SIZE })
      .then((data) => !cancelled && setPage({ feedId: data.feedId, packages: data.packages ?? [], total: typeof data.totalCount === 'number' ? data.totalCount : null, loaded: true }))
      .catch((error) => {
        if (cancelled) return

        message.error(apiErrorMessage(error, 'Failed to load packages'))
        setPage((current) => ({ ...current, loaded: true }))
      })

    return () => {
      cancelled = true
    }
  }, [spaceId, filter, skip, reloadKey])

  return page
}

function PackageRow({ pkg, spaceSlug }: { pkg: BuiltInPackageDto; spaceSlug: string }) {
  const size = typeof pkg.totalSizeBytes === 'number' ? formatBytes(pkg.totalSizeBytes) : null

  return (
    <ResourceRow
      to={`/${spaceSlug}/library/packages/${encodeURIComponent(pkg.packageId)}`}
      icon={<CodeSandboxOutlined />}
      title={pkg.packageId}
      description={packageSummary(pkg)}
      meta={
        <>
          <span title="Last published">{formatDate(pkg.lastPublishedDate)}</span>
          {size ? <span className="w-16 text-right tabular-nums">{size}</span> : null}
        </>
      }
    />
  )
}

const SquidPackages = () => {
  const { space } = useSpace()
  const { hasPermission } = usePermissions()
  const canEdit = hasPermission('FeedEdit')
  const [query, setQuery] = useState('')
  const [skip, setSkip] = useState(0)
  const [reloadKey, setReloadKey] = useState(0)
  const [uploading, setUploading] = useState(false)
  const backToFirstPage = useCallback(() => setSkip(0), [])
  const filter = useDebouncedFilter(query, backToFirstPage)
  const { feedId, packages, total, loaded } = usePackagePage(space?.id, filter, skip, reloadKey)

  const openUpload = () => setUploading(true)
  const uploadButton = canEdit ? (
    <button type="button" className="sq-btn sq-btn-primary" onClick={openUpload}>
      <span aria-hidden><UploadOutlined /></span>Upload Package
    </button>
  ) : null

  const isEmptyRepository = loaded && packages.length === 0 && skip === 0 && !filter

  const renderBody = () => {
    if (!loaded) return <ListSkeleton />
    if (isEmptyRepository) return <EmptyState icon={<CodeSandboxOutlined />} title="No packages yet" description="The built-in repository stores the packages your deployments use. Upload a .zip, .tar.gz or folder here, or push packages from your build server through the API." action={uploadButton} />
    if (packages.length === 0) return <NoMatches query={filter} onClear={() => setQuery('')} />

    return <ListRows>{packages.map((pkg) => <PackageRow key={pkg.packageId} pkg={pkg} spaceSlug={space.slug} />)}</ListRows>
  }

  return (
    <>
      <ListPage
        title="Built-in Package Repository"
        description="Packages stored by Squid itself, ready for deployment steps to use. Each package keeps every version you push."
        actions={uploadButton}
        toolbar={isEmptyRepository ? undefined : <ListSearch value={query} onChange={setQuery} placeholder="Filter by package ID…" />}
        footer={<ListPagination page={pageOfSkip(skip, PACKAGE_PAGE_SIZE)} pageSize={PACKAGE_PAGE_SIZE} total={knownTotal(skip, packages.length, total)} onChange={(page) => setSkip(skipOfPage(page, PACKAGE_PAGE_SIZE))} />}
      >
        {renderBody()}
      </ListPage>
      <PageContainer className="!pt-0">
        <div className="grid gap-4 xl:grid-cols-2">
          <RetentionCard spaceId={space.id} canEdit={canEdit} refreshKey={reloadKey} />
          <StorageCard spaceSlug={space.slug} canManage={hasPermission('AdministerSystem')} refreshKey={reloadKey} />
        </div>
      </PageContainer>
      <Modal open={uploading} title="Upload Package" footer={null} destroyOnClose maskClosable={false} width={720} onCancel={() => setUploading(false)}>
        <UploadPanel canEdit={canEdit} feedId={feedId} spaceId={space.id} onUploaded={() => setReloadKey((key) => key + 1)} />
      </Modal>
    </>
  )
}

export default SquidPackages
