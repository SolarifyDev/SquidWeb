import { useCallback, useEffect, useState } from 'react'
import { Button, Drawer, Modal, Spin, Table, Tag, Tooltip, message } from 'antd'
import { Link, useNavigate, useParams } from 'react-router-dom'
import PageContainer from 'components/PageContainer'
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

const SquidPackageDetail = () => {
  const { packageId: encoded = '' } = useParams()
  const packageId = encoded
  const { space } = useSpace()
  const { hasPermission } = usePermissions()
  const navigate = useNavigate()
  const canEdit = hasPermission('FeedEdit')
  const [feedId, setFeedId] = useState<number | null>(null)
  const [versions, setVersions] = useState<BuiltInPackageVersionDto[]>([])
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<BuiltInPackageVersionDto | null>(null)
  const [deleting, setDeleting] = useState(false)

  const load = useCallback(() => {
    setLoading(true)
    Promise.all([listBuiltInPackageVersions(packageId), listBuiltInPackages(packageId)])
      .then(([list, packages]) => {
        setVersions(list)
        setFeedId(packages.feedId)
      })
      .catch((error) => message.error(apiErrorMessage(error, 'Failed to load versions')))
      .finally(() => setLoading(false))
  }, [packageId])

  useEffect(() => {
    if (space?.id) load()
  }, [space?.id, load])

  const confirmDelete = () => {
    if (!deleteTarget) return

    setDeleting(true)
    deleteBuiltInPackageVersion(space.id, packageId, deleteTarget.version)
      .then(() => {
        message.success(`Deleted ${packageId} ${deleteTarget.version}`)
      })
      // 409 (a release uses it now) and 404 (already gone) both carry the server's own message; either way the list is stale.
      .catch((error) => {
        message.error(apiErrorMessage(error, 'Failed to delete the version'))
      })
      .finally(() => {
        setDeleting(false)
        setDeleteTarget(null)
        load()
      })
  }

  return (
    <PageContainer title={packageId} actions={<Link to={`/${space.slug}/library/packages`}>All packages</Link>}>
      {feedId != null && (
        <section className="mb-4 rounded border border-gray-200 bg-white p-4">
          <h2 className="mb-2 text-base font-semibold">Version rule</h2>
          <VersionRuleEditor feedId={feedId} packageId={packageId} canEdit={canEdit} />
        </section>
      )}
      <div className="mb-4">
        <UploadPanel canEdit={canEdit} feedId={feedId} fixedPackageId={packageId} spaceId={space.id} onUploaded={load} />
      </div>
      <Table<BuiltInPackageVersionDto>
        rowKey="id"
        loading={loading}
        dataSource={versions}
        pagination={false}
        locale={{ emptyText: 'No versions.' }}
        onRow={(row) => ({ onClick: () => setSelected(row.version), style: { cursor: 'pointer' } })}
        columns={[
          {
            title: 'Version',
            dataIndex: 'version',
            render: (value: string, row: BuiltInPackageVersionDto) => (
              <span className="inline-flex items-center gap-2">
                <span className="font-semibold text-squid-blue">{value}</span>
                <StoredStateTag version={row} />
              </span>
            ),
          },
          { title: 'Size', dataIndex: 'sizeBytes', render: (value: number, row: BuiltInPackageVersionDto) => (row.blobDeletedDate ? <span className="text-gray-400">{formatBytes(value)}</span> : formatBytes(value)) },
          { title: 'SHA-256', dataIndex: 'sha256', render: (value: string) => <code title={value}>{shortSha(value)}</code> },
          { title: 'Published', dataIndex: 'publishedDate', render: (value: string) => formatDate(value) },
          { title: 'Source', dataIndex: 'source', render: (value: string) => <Tag>{value}</Tag> },
          { title: 'Used by', key: 'usedBy', render: (_: unknown, row: BuiltInPackageVersionDto) => <UsedBy spaceSlug={space.slug} version={row} /> },
          ...(canEdit
            ? [
                {
                  title: '',
                  key: 'actions',
                  render: (_: unknown, row: BuiltInPackageVersionDto) => {
                    const reason = inUseReason(row)

                    return (
                      <Tooltip title={reason}>
                        <span onClick={(event) => event.stopPropagation()}>
                          <Button danger size="small" disabled={reason != null} aria-label={`Delete ${row.version}`} onClick={() => setDeleteTarget(row)}>
                            Delete
                          </Button>
                        </span>
                      </Tooltip>
                    )
                  },
                },
              ]
            : []),
        ]}
      />
      <Modal
        open={deleteTarget != null}
        title="Delete version"
        okText="Delete"
        okButtonProps={{ danger: true, loading: deleting }}
        onOk={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      >
        <p>
          Delete <strong>{packageId} {deleteTarget?.version}</strong>? The stored package is removed and this cannot be undone.
        </p>
      </Modal>
      <Drawer title={selected ? `${packageId} ${selected}` : ''} width={560} open={selected != null} onClose={() => setSelected(null)}>
        {selected != null && <VersionDetail packageId={packageId} version={selected} />}
      </Drawer>
    </PageContainer>
  )
}

export default SquidPackageDetail

/** Says when a version is an ephemeral upload, and when its file is already gone (the version and its releases stay). */
function StoredStateTag({ version }: { version: BuiltInPackageVersionDto }) {
  if (version.blobDeletedDate)
    return (
      <Tooltip title={`The stored file was removed after its deployments finished (${formatDate(version.blobDeletedDate)}). Upload the same file as version ${version.version} again to deploy it.`}>
        <Tag color="default">Not stored</Tag>
      </Tooltip>
    )

  if (version.deleteAfterDeploy)
    return (
      <Tooltip title="Uploaded with Delete after deployment: the stored file is removed once the deployments that use it finish.">
        <Tag color="orange">Deletes after deploy</Tag>
      </Tooltip>
    )

  return null
}
