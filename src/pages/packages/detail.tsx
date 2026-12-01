import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Drawer, Spin, Tooltip, message } from 'antd'
import type { MenuProps } from 'antd'
import { CodeSandboxOutlined, TagOutlined } from '@ant-design/icons'
import { useParams } from 'react-router-dom'
import PageContainer from 'components/PageContainer'
import { DetailHeader, EmptyState, ListGroup, ListPagination, ListSkeleton, ResourceRow, RowMenu, StatusChip, confirmDelete } from 'components/listPage/ListPage'
import { DEFAULT_PAGE_SIZE, pageSlice } from 'components/listPage/listModel'
import { useSpace } from 'contexts/SpaceContext'
import { usePermissions } from 'contexts/PermissionContext'
import {
  getRecipeRecommendations,
  deleteBuiltInPackageVersion,
  listBuiltInPackages,
  listBuiltInPackageVersions,
  type BuiltInPackageVersionDto,
  type RecipeRecommendations,
} from 'pages/apis/builtInPackages'
import { UploadPanel } from './UploadPanel'
import { VersionRuleEditor } from './VersionRuleEditor'
import { FactsView, RecipesView } from './FactsView'
import { UsedBy, inUseReason } from './UsedBy'
import { RepositoryCard } from './RepositoryCard'
import { apiErrorMessage, formatBytes, formatDate, shortSha } from './packageUi'

export function VersionDetail({ packageId, version }: { packageId: string; version: string }) {
  const [recommendations, setRecommendations] = useState<RecipeRecommendations | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    setRecommendations(null)
    setError(null)
    getRecipeRecommendations(packageId, version)
      .then((data) => !cancelled && setRecommendations(data))
      .catch((err) => !cancelled && setError(apiErrorMessage(err, 'Could not load this version.')))

    return () => {
      cancelled = true
    }
  }, [packageId, version])

  if (error) return <div role="alert" className="text-sm text-red-600">{error}</div>
  if (!recommendations) return <Spin />

  return (
    <div className="space-y-6">
      <section>
        <h3 className="mb-2 text-base font-semibold">Facts</h3>
        <FactsView facts={recommendations.facts} inspected={recommendations.inspected} />
      </section>
      <section>
        <h3 className="mb-2 text-base font-semibold">Recommended recipes</h3>
        <RecipesView recommendations={recommendations} />
      </section>
    </div>
  )
}

// The versions of one package, and whether they have been loaded at least once (so a refresh keeps the rows on screen).
function usePackageVersions(packageId: string, spaceId: number | undefined) {
  const [feedId, setFeedId] = useState<number | null>(null)
  const [versions, setVersions] = useState<BuiltInPackageVersionDto[]>([])
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(() => {
    Promise.all([listBuiltInPackageVersions(packageId), listBuiltInPackages(packageId)])
      .then(([list, packages]) => {
        setVersions(list)
        setFeedId(packages.feedId)
      })
      .catch((error) => {
        message.error(apiErrorMessage(error, 'Failed to load versions'))
      })
      .finally(() => setLoaded(true))
  }, [packageId])

  useEffect(() => {
    if (spaceId) load()
  }, [spaceId, load])

  return { feedId, versions, loaded, load }
}

// 409 (a release uses it now) and 404 (already gone) both carry the server's own message; either way the list is stale.
function askToDelete(spaceId: number, packageId: string, version: string, reload: () => void) {
  confirmDelete({
    kind: 'package version',
    name: `${packageId} ${version}`,
    consequence: 'The stored package file is removed. This cannot be undone.',
    onConfirm: () =>
      deleteBuiltInPackageVersion(spaceId, packageId, version)
        .catch((error) => {
          message.error(apiErrorMessage(error, 'Failed to delete the version'))
        })
        .finally(reload),
  })
}

function deleteMenuItem(version: BuiltInPackageVersionDto, onDelete: () => void): NonNullable<MenuProps['items']>[number] {
  const reason = inUseReason(version)
  const label = reason ? <div>Delete<div className="max-w-[260px] whitespace-normal text-[12px] leading-4 text-slate-400">{reason}</div></div> : 'Delete'

  return { key: 'delete', label, danger: reason == null, disabled: reason != null, onClick: onDelete }
}

/** Says when a version is an ephemeral upload, and when its file is already gone (the version and its releases stay). */
function StoredStateTag({ version }: { version: BuiltInPackageVersionDto }) {
  if (version.blobDeletedDate)
    return (
      <Tooltip title={`The stored file was removed after its deployments finished (${formatDate(version.blobDeletedDate)}). Upload the same file as version ${version.version} again to deploy it.`}>
        <span><StatusChip tone="neutral">Not stored</StatusChip></span>
      </Tooltip>
    )

  if (version.deleteAfterDeploy)
    return (
      <Tooltip title="Uploaded with Delete after deployment: the stored file is removed once the deployments that use it finish.">
        <span><StatusChip tone="warning">Deletes after deploy</StatusChip></span>
      </Tooltip>
    )

  return null
}

// Keys pressed on the "used by" popover button must not open the row.
function StopKeys({ children }: { children: ReactNode }) {
  return <span onKeyDown={(event) => event.stopPropagation()}>{children}</span>
}

interface VersionRowProps {
  version: BuiltInPackageVersionDto
  spaceSlug: string
  menu: MenuProps['items'] | null
  onOpen: () => void
}

function VersionRow({ version, spaceSlug, menu, onOpen }: VersionRowProps) {
  const stored = !version.blobDeletedDate

  return (
    <ResourceRow
      onClick={onOpen}
      icon={<TagOutlined />}
      title={version.version}
      badges={<StoredStateTag version={version} />}
      description={<span><code title={version.sha256}>{shortSha(version.sha256)}</code> · {version.source}</span>}
      meta={
        <>
          <span title="Published">{formatDate(version.publishedDate)}</span>
          <span className={`w-16 text-right tabular-nums ${stored ? '' : 'text-slate-400'}`}>{formatBytes(version.sizeBytes)}</span>
          <span className="w-20 text-right"><StopKeys><UsedBy spaceSlug={spaceSlug} version={version} /></StopKeys></span>
        </>
      }
      actions={menu ? <RowMenu items={menu} label={`Actions for ${version.version}`} /> : undefined}
    />
  )
}

function VersionList({ versions, loaded, spaceSlug, menuFor, onOpen }: { versions: BuiltInPackageVersionDto[]; loaded: boolean; spaceSlug: string; menuFor: (version: BuiltInPackageVersionDto) => MenuProps['items'] | null; onOpen: (version: string) => void }) {
  const [page, setPage] = useState(1)

  if (!loaded) return <ListSkeleton rows={3} />
  if (versions.length === 0) return <EmptyState icon={<TagOutlined />} title="No versions" description="Upload a version below, or push one from your build server through the API." />

  return (
    <>
      <ListGroup title="Versions" count={versions.length}>
        {pageSlice(versions, page, DEFAULT_PAGE_SIZE).map((version) => <VersionRow key={version.id} version={version} spaceSlug={spaceSlug} menu={menuFor(version)} onOpen={() => onOpen(version.version)} />)}
      </ListGroup>
      <ListPagination page={page} pageSize={DEFAULT_PAGE_SIZE} total={versions.length} onChange={setPage} />
    </>
  )
}

const SquidPackageDetail = () => {
  const { packageId = '' } = useParams()
  const { space } = useSpace()
  const { hasPermission } = usePermissions()
  const canEdit = hasPermission('FeedEdit')
  const { feedId, versions, loaded, load } = usePackageVersions(packageId, space?.id)
  const [selected, setSelected] = useState<string | null>(null)

  const menuFor = (version: BuiltInPackageVersionDto) => (canEdit ? [deleteMenuItem(version, () => askToDelete(space.id, packageId, version.version, load))] : null)

  return (
    <PageContainer>
      <DetailHeader backTo={`/${space.slug}/library/packages`} backLabel="Built-in Package Repository" title={packageId} icon={<CodeSandboxOutlined />} />
      <div className="space-y-4">
        <div className="sq-list-card">
          <VersionList versions={versions} loaded={loaded} spaceSlug={space.slug} menuFor={menuFor} onOpen={setSelected} />
        </div>
        {canEdit && (
          <RepositoryCard title="Upload a new version">
            <UploadPanel canEdit={canEdit} feedId={feedId} fixedPackageId={packageId} spaceId={space.id} onUploaded={load} />
          </RepositoryCard>
        )}
        {feedId != null && (
          <RepositoryCard title="Version rule">
            <VersionRuleEditor feedId={feedId} packageId={packageId} canEdit={canEdit} />
          </RepositoryCard>
        )}
      </div>
      <Drawer title={selected ? `${packageId} ${selected}` : ''} width={560} open={selected != null} onClose={() => setSelected(null)}>
        {selected != null && <VersionDetail packageId={packageId} version={selected} />}
      </Drawer>
    </PageContainer>
  )
}

export default SquidPackageDetail
