import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AppstoreOutlined, PlusOutlined } from '@ant-design/icons'
import PageContainer from 'components/PageContainer'
import { EmptyState, ListHeader, ListPage, ListRows, ListSearch, ListSkeleton, NoMatches, ResourceRow, StatusChip } from 'components/listPage/ListPage'
import { usePermissions } from 'contexts/PermissionContext'
import { useSpace } from 'contexts/SpaceContext'
import { listApps, type AppDto } from 'pages/apis/apps'
import type { AppSetup } from 'pages/apis/appSetups'
import { apiErrorMessage } from 'pages/packages/packageUi'
import type { DroppedContent } from 'pages/packages/dropEntries'
import { describeProblem, displayAddress, PUBLISH_PERMISSIONS, STATUS, timeAgo, whereItRuns } from './appsModel'
import { DropZone } from './DropZone'
import { GitSource } from './GitSource'
import { LeftDatabases } from './LeftDatabases'
import { LeftFiles } from './LeftFiles'
import { nameOfSetup, openSetups, pathOfSetup } from './setups'
import { usePolling } from './usePolling'
import './apps.css'

const PUBLISHING_POLL_MS = 3_000
const IDLE_POLL_MS = 30_000

function AppRow({ app, spaceSlug }: { app: AppDto; spaceSlug: string }) {
  const status = STATUS[app.status]
  const summary = app.problem ? describeProblem(app.problem).title : app.address ? displayAddress(app.address) : app.version ? `Version ${app.version}` : 'Nothing is online yet'

  return (
    <ResourceRow
      to={`/${spaceSlug}/apps/${app.projectId}`}
      icon={<AppstoreOutlined />}
      title={app.name}
      badges={<StatusChip tone={status.tone}>{status.label}</StatusChip>}
      description={summary}
      meta={<><span>{whereItRuns(app)}</span><span className="w-24 text-right">{timeAgo(app.updatedAt)}</span></>}
    />
  )
}

/** A new app that is being published has no page of its own yet. */
function SetupRow({ setup, spaceSlug }: { setup: AppSetup; spaceSlug: string }) {
  return <ResourceRow to={pathOfSetup(spaceSlug, setup.id)} icon={<AppstoreOutlined />} title={nameOfSetup(setup)} badges={<StatusChip tone="info">Publishing</StatusChip>} description="Getting ready" />
}

/** The apps, and the publishes that will make one. */
async function load() {
  const [apps, setups] = await Promise.all([listApps(), openSetups()])

  return { apps, setups: setups.filter((setup) => !setup.projectId) }
}

const Apps = () => {
  const { space } = useSpace()
  const { hasPermission } = usePermissions()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const canPublish = PUBLISH_PERMISSIONS.every(hasPermission)
  const { data, error } = usePolling(load, String(space.id), (shown) => (shown?.setups.length || shown?.apps.some((app) => app.status === 'Publishing') ? PUBLISHING_POLL_MS : IDLE_POLL_MS))

  const apps = data?.apps
  const setups = data?.setups ?? []

  const startWith = (content: DroppedContent) => navigate(`/${space.slug}/apps/new`, { state: { content } })

  if (apps?.length === 0 && setups.length === 0 && canPublish) {
    return (
      <PageContainer>
        <ListHeader title="Publish your first app" description="Drop in your project and get a working web address. Squid works out how to build and run it." />
        <DropZone onChosen={startWith} />
        <GitSource action="Continue" onChosen={(sourceAddress) => navigate(`/${space.slug}/apps/new`, { state: { sourceAddress } })} />
        <LeftFiles key={space.id} />
        <LeftDatabases key={`databases-${space.id}`} />
      </PageContainer>
    )
  }

  const isWanted = (name: string) => name.toLowerCase().includes(query.trim().toLowerCase())
  const shown = (apps ?? []).filter((app) => isWanted(app.name))
  const shownSetups = setups.filter((setup) => isWanted(nameOfSetup(setup)))

  const renderBody = () => {
    if (error) return <EmptyState icon={<AppstoreOutlined />} title="Your apps could not be loaded" description={apiErrorMessage(error, 'Try again in a moment.')} />
    if (!apps) return <ListSkeleton />
    if (apps.length === 0 && setups.length === 0) return <EmptyState icon={<AppstoreOutlined />} title="No apps yet" description="Your account can look at apps but not publish them. Ask a Squid administrator if you need to." />
    if (shown.length === 0 && shownSetups.length === 0) return <NoMatches query={query} onClear={() => setQuery('')} />

    return <ListRows>{shownSetups.map((setup) => <SetupRow key={`publishing-${setup.id}`} setup={setup} spaceSlug={space.slug} />)}{shown.map((app) => <AppRow key={app.projectId} app={app} spaceSlug={space.slug} />)}</ListRows>
  }

  return (
    <ListPage
      title="Apps"
      description="Everything you have published, where it runs, and whether it is working."
      actions={canPublish ? <button type="button" className="sq-btn sq-btn-primary" onClick={() => navigate(`/${space.slug}/apps/new`)}><span aria-hidden><PlusOutlined /></span>New app</button> : null}
      toolbar={apps && apps.length + setups.length > 0 ? <ListSearch value={query} onChange={setQuery} /> : undefined}
    >
      {renderBody()}
      <LeftFiles key={space.id} />
      <LeftDatabases key={`databases-${space.id}`} />
    </ListPage>
  )
}

export default Apps
