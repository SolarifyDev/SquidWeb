import React, { useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { SearchOutlined } from '@ant-design/icons'
import type { ReleaseDto } from 'pages/apis/release'
import { PackageNoLongerStoredAlert, deployBlockedReason } from './releasePackageState'
import DeploymentHistory from './DeploymentHistory'
import DeleteReleaseButton from './DeleteReleaseButton'
import { buildEnvironmentIdsQuery, buildPhaseRows, filterSnapshotRows, formatRelativeTime, formatWhen, nextDeployEnvIds, releaseCreatedAt } from './releaseDetailModel'
import { useVariableSnapshot, usePackageNotes, useReleasePackages, useReleasePage, type VariableSnapshotState } from './releaseDetailData'
import { ChannelChip, DeployMenu, PackageList, ProgressionTable, ReleaseDetailSkeleton, ReleaseSection, SnapshotTable } from './releaseDetailSections'

const CARD = 'mx-auto w-full max-w-7xl rounded-xl border border-slate-200/70 bg-white shadow-card'

function useReleaseIdFromQuery(): number | null {
  const [searchParams] = useSearchParams()
  const parsed = Number((searchParams.get('releaseId') ?? '').trim())

  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

// ── Header ───────────────────────────────────────────────────────────────────

function ReleaseMeta({ release, channelName }: { release: ReleaseDto; channelName: string | undefined }) {
  const createdAt = releaseCreatedAt(release)
  const created = formatRelativeTime(createdAt)

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
      {channelName && <ChannelChip name={channelName} />}
      {channelName && created && <span aria-hidden className="text-slate-300">·</span>}
      {created && <span>Created <time dateTime={createdAt} title={formatWhen(createdAt)}>{created}</time></span>}
    </div>
  )
}

interface ReleaseHeaderProps {
  release: ReleaseDto
  releasesPath: string
  channelName: string | undefined
  deployTargets: number[]
  environmentName: (environmentId: number) => string | undefined
  blockedReason: string | undefined
  onDeploy: (environmentIds: number[]) => void
  onDeleted: () => void
}

function ReleaseHeader({ release, releasesPath, channelName, deployTargets, environmentName, blockedReason, onDeploy, onDeleted }: ReleaseHeaderProps) {
  const firstTarget = deployTargets[0]
  const quickDeployTitle = blockedReason ?? (firstTarget != null ? `Deploy to ${environmentName(firstTarget) ?? 'the next environment'}` : undefined)

  return (
    <header className="relative z-40 px-6 pb-5 pt-5">
      <nav aria-label="Breadcrumb" className="mb-1.5 text-[13px] text-slate-500">
        <Link to={releasesPath} className="text-squid-blue hover:underline">Releases</Link>
        <span aria-hidden className="mx-1.5 text-slate-300">/</span>
        <span aria-current="page" className="font-mono">{release.version}</span>
      </nav>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="m-0 text-2xl font-semibold text-slate-900">Release {release.version}</h1>
          <ReleaseMeta release={release} channelName={channelName} />
        </div>

        <div className="flex items-center gap-2">
          <DeleteReleaseButton release={release} onDeleted={onDeleted} />
          <button type="button" className="sq-btn sq-btn-secondary" disabled={firstTarget == null || blockedReason != null} title={quickDeployTitle} onClick={() => onDeploy([firstTarget])}>Deploy</button>
          <DeployMenu environmentIds={deployTargets} environmentName={environmentName} disabledReason={blockedReason} onDeploy={onDeploy} />
        </div>
      </div>
    </header>
  )
}

// ── Sections ─────────────────────────────────────────────────────────────────

function LifecycleLine({ lifecycleName, channelName }: { lifecycleName: string | undefined; channelName: string | undefined }) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-6 py-3 text-sm text-slate-600">
      <span>Lifecycle: <b className="font-semibold text-slate-800">{lifecycleName ?? 'Unknown'}</b></span>
      <span className="inline-flex items-center gap-1.5">Channel: <ChannelChip name={channelName ?? 'Unknown'} /></span>
    </div>
  )
}

function BusySpinner({ busy }: { busy: boolean }) {
  return busy ? <span className="sq-btn-spinner" /> : null
}

function SnapshotActions({ snapshot }: { snapshot: VariableSnapshotState }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {snapshot.ready ? (
        <button type="button" className="sq-btn sq-btn-secondary sq-btn-sm" aria-expanded={snapshot.visible} onClick={snapshot.toggleVisible}>{snapshot.visible ? 'Hide Snapshot' : 'Show Snapshot'}</button>
      ) : (
        <span className="text-xs text-slate-400">Loading snapshot…</span>
      )}
      <button type="button" className="sq-btn sq-btn-secondary sq-btn-sm" disabled={snapshot.updating} aria-busy={snapshot.updating} onClick={snapshot.updateVariables}>
        <BusySpinner busy={snapshot.updating} />
        {snapshot.updating ? 'Updating…' : 'Update Variables'}
      </button>
    </div>
  )
}

function SnapshotBrowser({ snapshot }: { snapshot: VariableSnapshotState }) {
  const [filterText, setFilterText] = useState('')
  const rows = useMemo(() => filterSnapshotRows(snapshot.rows, filterText), [snapshot.rows, filterText])

  return (
    <div className="animate-step-enter px-6 pb-5">
      <label className="mb-3 flex max-w-sm items-center gap-2 border-b border-slate-300 pb-1.5">
        <SearchOutlined className="text-sm text-slate-400" />
        <input type="search" value={filterText} onChange={(event) => setFilterText(event.target.value)} placeholder="Filter by variable name, value or source" aria-label="Filter variables" className="w-full border-0 bg-transparent text-sm text-slate-700 outline-none placeholder:text-slate-400" />
      </label>
      <SnapshotTable rows={rows} loading={snapshot.loading} filterText={filterText} />
    </div>
  )
}

function VariableSnapshotBody({ snapshot }: { snapshot: VariableSnapshotState }) {
  return (
    <>
      <div className="px-6 py-4">
        <p className="m-0 max-w-3xl text-sm text-slate-600">When this release was created, a snapshot of the project variables was taken. You can overwrite the variable snapshot by re-importing the variables from the project.</p>
        {snapshot.notice && <p className="m-0 mt-2 text-xs text-slate-500">{snapshot.notice}</p>}
        <SnapshotActions snapshot={snapshot} />
      </div>
      {snapshot.visible && <SnapshotBrowser snapshot={snapshot} />}
    </>
  )
}

function ReleaseNotFound({ version, releasesPath }: { version: string | undefined; releasesPath: string }) {
  return (
    <div className={`${CARD} animate-step-enter px-6 py-10 text-center`}>
      <p className="m-0 text-sm text-slate-600">We couldn&apos;t find release <span className="font-mono">{version}</span> in this project.</p>
      <Link to={releasesPath} className="mt-2 inline-block text-sm text-squid-blue hover:underline">Back to releases</Link>
    </div>
  )
}

// ── Page ─────────────────────────────────────────────────────────────────────

const ReleaseDetail: React.FC = () => {
  const navigate = useNavigate()
  const { spaceId, projectName, version } = useParams<{ spaceId: string; projectName: string; version: string }>()
  const releaseIdFromQuery = useReleaseIdFromQuery()
  const basePath = `/${spaceId}/projects/${encodeURIComponent(projectName ?? '')}`
  const releasesPath = `${basePath}/releases`

  const { loading, data } = useReleasePage(projectName, version, releaseIdFromQuery)
  const { project, release, progression, channel, lifecycle } = data
  const { packages, noteRequests } = useReleasePackages(release, data.packageReferences)
  const notes = usePackageNotes(noteRequests, project?.spaceId ?? release?.spaceId)
  const snapshot = useVariableSnapshot(data, basePath, spaceId)

  const phaseRows = useMemo(() => buildPhaseRows(progression), [progression])
  const deployTargets = useMemo(() => nextDeployEnvIds(progression), [progression])
  const environmentNames = useMemo(() => new Map(data.environments.map((environment) => [environment.id, environment.name])), [data.environments])

  if (loading) return <ReleaseDetailSkeleton />

  if (!release) return <ReleaseNotFound version={version} releasesPath={releasesPath} />

  const releasePath = `${releasesPath}/${encodeURIComponent(release.version)}`
  const blockedReason = deployBlockedReason(release.selectedPackages)

  function deployTo(environmentIds: number[]) {
    const query = buildEnvironmentIdsQuery(environmentIds)
    const createPath = `${releasePath}/deployments/create`

    navigate(query ? `${createPath}?${query}` : createPath)
  }

  return (
    <article className={`${CARD} animate-step-enter`}>
      <ReleaseHeader release={release} releasesPath={releasesPath} channelName={channel?.name} deployTargets={deployTargets} environmentName={(id) => environmentNames.get(id)} blockedReason={blockedReason} onDeploy={deployTo} onDeleted={() => navigate(releasesPath, { replace: true })} />

      {blockedReason && <div className="px-6"><PackageNoLongerStoredAlert reason={blockedReason} /></div>}

      <ReleaseSection title="Progression" delayMs={40}>
        <LifecycleLine lifecycleName={progression?.lifecycleName ?? lifecycle?.name} channelName={channel?.name} />
        <ProgressionTable rows={phaseRows} deploymentHref={(id) => `${releasePath}/deployments/${id}`} disabledReason={blockedReason} onDeploy={deployTo} />
      </ReleaseSection>

      <ReleaseSection title="Packages" delayMs={80}>
        <PackageList packages={packages} notesByKey={notes.notesByKey} notesLoading={notes.loading} releaseNote={release.releaseNote} />
      </ReleaseSection>

      <ReleaseSection title="Variable Snapshot" delayMs={120}>
        <VariableSnapshotBody snapshot={snapshot} />
      </ReleaseSection>

      <ReleaseSection title="Deployment history" delayMs={160}>
        <div className="overflow-hidden rounded-b-xl [&>div]:mb-0 [&>div]:rounded-none [&>div]:border-0">
          <DeploymentHistory releaseId={release.id} releaseVersion={release.version} projectName={project?.name ?? 'Project'} basePath={basePath} />
        </div>
      </ReleaseSection>
    </article>
  )
}

export default ReleaseDetail
