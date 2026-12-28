import { useEffect, useMemo, useState } from 'react'
import { message, Modal } from 'antd'
import { RobotOutlined, TeamOutlined, UserOutlined } from '@ant-design/icons'
import { EmptyState, ListPagination, ListRows, ListSkeleton, ResourceRow, RowMenu, StatusChip } from 'components/listPage/ListPage'
import { usePolling } from 'pages/apps/usePolling'
import { getEnvironments } from 'pages/apis/environment'
import { addProjectRole, getAvailableProjectRoles, getProjectAccess, getProjectPeople, getProjectPerson, getProjectRoles, removeProjectRole, setProjectAccess, updateProjectRole, type AccessSource, type ProjectAccessSetting, type ProjectPerson, type ProjectRole } from 'pages/apis/projectAccess'
import { apiErrorMessage } from 'pages/packages/packageUi'
import { getAuthUser } from 'utils/auth'
import { pageWindow } from 'utils/request'
import { abilitiesOf, ALWAYS_SEEN, decidesThrough, labelsOf, mayGive, OWN_LOSS, SEEN_AS_MEMBER, SETTINGS, sourceOf, summaryOf, whereIn, type AccessChange, type Decides } from './accessModel'
import { ChangeAccessModal } from './ChangeAccessModal'
import { ChangeRoleModal } from './ChangeRoleModal'
import './projectAccess.css'

const PAGE_SIZE = 25
const never = () => null

const allowedBy = (role: AccessSource) => abilitiesOf({ roles: [role], asMember: [] }).map(({ label }) => label).join(' · ') || 'Nothing listed here'

type Names = Map<number, string>

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="sq-list-card">
      <header className="border-b border-[var(--sq-border-hairline)] px-5 py-3.5">
        <h2 className="access-heading">{title}</h2>
        {description ? <p className="access-muted m-0 mt-0.5">{description}</p> : null}
      </header>
      {children}
    </section>
  )
}

function Failed({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return <EmptyState title="This could not be loaded" description={apiErrorMessage(error, 'Try again in a moment.')} action={<button type="button" className="sq-btn sq-btn-neutral" onClick={onRetry}>Try again</button>} />
}

function Roles({ projectId, projectName, names, version, decides, me, onChanged }: { projectId: number; projectName: string; names: Names; version: number; decides: boolean; me: ProjectPerson | undefined; onChanged: (change: AccessChange) => void }) {
  const [page, setPage] = useState(1)
  const [changing, setChanging] = useState<ProjectRole | null>(null)
  const { data, error, reload } = usePolling(() => getProjectRoles(projectId, pageWindow(page, PAGE_SIZE)), `${page}/${version}`, never)
  const { data: available } = usePolling(() => (decides ? getAvailableProjectRoles(projectId) : Promise.resolve(null)), `${decides}/${version}`, never)

  if (error) return <Failed error={error} onRetry={reload} />
  if (!data) return <ListSkeleton rows={2} />

  const settingsOf = ({ userRoleId, allEnvironments, environmentIds }: ProjectRole) => ({ userRoleId, allEnvironments, environmentIds })
  const undoWith = (role: ProjectRole, undo: () => Promise<unknown>) => (mayGive(available, role) ? undo : undefined)

  const remove = (role: ProjectRole) => {
    const losesIt = !!me && decidesThrough(me.roles) && !decidesThrough(me.roles.filter((held) => held.id !== role.id))

    Modal.confirm({
      title: `Remove ${role.holderName}?`,
      content: (
        <>
          <p className="m-0">{`${role.teamId ? 'The team' : 'They'} will no longer be ${role.userRoleName} on ${projectName}. Any other role that reaches it stays.`}</p>
          {losesIt ? <p className="access-note access-loss" role="note">{OWN_LOSS}</p> : null}
        </>
      ),
      okText: 'Remove',
      okButtonProps: { danger: true },
      centered: true,
      autoFocusButton: 'cancel',
      onOk: async () => {
        try {
          await removeProjectRole(projectId, role.id)
          if (data.items.length === 1 && page > 1) setPage(page - 1)
          onChanged({ text: `${role.holderName} was removed.`, undo: undoWith(role, () => addProjectRole(projectId, role, settingsOf(role))) })
        } catch (failure) {
          message.error(apiErrorMessage(failure, 'The role could not be removed.'))
        }
      },
    })
  }

  const actionsOf = (role: ProjectRole) => (
    <RowMenu
      label={`Change what ${role.holderName} may do`}
      items={[
        ...(available?.length ? [{ key: 'change', label: 'Change role', onClick: () => setChanging(role) }] : []),
        { key: 'remove', label: 'Remove', danger: true, onClick: () => remove(role) },
      ]}
    />
  )

  return (
    <>
      {data.totalCount === 0 ? <EmptyState title="Nobody was added to this project" description="Whoever sees it does so through a role on the space or its project group." /> : (
        <div className="access-roles"><ListRows>
          {data.items.map((role) => (
            <ResourceRow
              key={role.id}
              icon={role.teamId ? <TeamOutlined aria-hidden /> : <UserOutlined aria-hidden />}
              title={role.holderName}
              badges={role.teamId ? <StatusChip tone="neutral" dot={false}>Team</StatusChip> : null}
              description={`${role.userRoleName}, in ${whereIn(role, names)}`}
              actions={decides ? actionsOf(role) : undefined}
            />
          ))}
        </ListRows></div>
      )}
      <ListPagination page={page} pageSize={PAGE_SIZE} total={data.totalCount} onChange={setPage} />
      {changing && available ? <ChangeRoleModal projectId={projectId} role={changing} available={available} names={names} me={me} onClose={() => setChanging(null)} onChanged={() => { setChanging(null); onChanged({ text: `What ${changing.holderName} may do was changed.`, undo: undoWith(changing, () => updateProjectRole(projectId, changing.id, settingsOf(changing))) }) }} /> : null}
    </>
  )
}

function Setting({ projectId, version, decides, me, onChanged }: { projectId: number; version: number; decides: boolean; me: ProjectPerson | undefined; onChanged: (change: AccessChange) => void }) {
  const [next, setNext] = useState<ProjectAccessSetting | null>(null)
  const { data: current, error, reload } = usePolling(() => getProjectAccess(projectId), String(version), never)

  if (error) return <Failed error={error} onRetry={reload} />
  if (!current) return <ListSkeleton rows={2} />

  return (
    <fieldset className="access-options" disabled={!decides}>
      <legend className="sr-only">Who else can see it</legend>
      {SETTINGS.map((setting) => (
        <label key={setting.value} className="access-option">
          <input type="radio" name={`access-${projectId}`} value={setting.value} checked={current === setting.value} onChange={() => setNext(setting.value)} />
          <span><span className="access-strong">{setting.label}</span>{setting.badge ? <span className="ml-2"><StatusChip tone="neutral" dot={false}>{setting.badge}</StatusChip></span> : null}<span className="access-muted block">{setting.description}</span></span>
        </label>
      ))}
      {next ? <ChangeAccessModal projectId={projectId} next={next} me={me} onClose={() => setNext(null)} onChanged={() => { setNext(null); onChanged({ text: `It is now: ${SETTINGS.find(({ value }) => value === next)!.label}.`, undo: () => setProjectAccess(projectId, current) }) }} /> : null}
    </fieldset>
  )
}

function Person({ person, names }: { person: ProjectPerson; names: Names }) {
  return (
    <details className="access-person">
      <summary>
        <span className="sq-list-row-icon">{person.isService ? <RobotOutlined aria-hidden /> : <UserOutlined aria-hidden />}</span>
        <span className="min-w-0 flex-1">
          <span className="access-strong">{person.name}</span>
          {person.isService ? <span className="ml-2"><StatusChip tone="neutral" dot={false}>Service account</StatusChip></span> : null}
          <span className="access-muted block">{summaryOf(person, names)}</span>
        </span>
      </summary>
      <ul className="access-why">
        {person.roles.map((role) => (
          <li key={role.id}>
            <span className="access-strong">{role.userRoleName}</span> {sourceOf(role)}, in {whereIn(role, names)}
            <span className="access-muted block">{allowedBy(role)}</span>
          </li>
        ))}
        {person.asMember.length > 0 ? (
          <li>
            <span className="access-strong">Member of this space</span>{SEEN_AS_MEMBER}, in all environments
            <span className="access-muted block">{labelsOf(person.asMember)}</span>
          </li>
        ) : null}
      </ul>
    </details>
  )
}

function People({ projectId, names, version }: { projectId: number; names: Names; version: number }) {
  const [page, setPage] = useState(1)
  const { data, error, reload } = usePolling(() => getProjectPeople(projectId, pageWindow(page, PAGE_SIZE)), `${page}/${version}`, never)

  if (error) return <Failed error={error} onRetry={reload} />
  if (!data) return <ListSkeleton />

  return (
    <>
      <div className="access-muted border-b border-[var(--sq-border-hairline)] px-5 py-2.5">{data.totalCount === 1 ? '1 person can see it' : `${data.totalCount} people can see it`}</div>
      {data.items.map((person) => <Person key={person.userId} person={person} names={names} />)}
      <ListPagination page={page} pageSize={PAGE_SIZE} total={data.totalCount} onChange={setPage} />
    </>
  )
}

function LastChange({ change, onUndone }: { change: AccessChange; onUndone: () => void }) {
  const [undoing, setUndoing] = useState(false)

  const undo = async () => {
    setUndoing(true)

    try {
      await change.undo!()
      onUndone()
    } catch (failure) {
      message.error(apiErrorMessage(failure, 'It could not be put back.'))
      setUndoing(false)
    }
  }

  return (
    <div className="access-note flex flex-wrap items-center gap-3" role="status">
      <span>{change.text}</span>
      {change.undo ? <button type="button" className="sq-btn sq-btn-neutral" disabled={undoing} onClick={() => void undo()}>Undo</button> : null}
    </div>
  )
}

/** Who gets into a project, and why: the same on the page of an app and on its project. Shown to whoever decides about it, at least in some environments. */
export function ProjectAccess({ projectId, projectName, decides, shared, onChanged }: { projectId: number; projectName: string; decides: Exclude<Decides, 'no'>; shared?: AccessChange | null; onChanged: () => void }) {
  const [version, setVersion] = useState(0)
  const [last, setLast] = useState<AccessChange | null>(null)
  const { data: environments } = usePolling(() => getEnvironments(), 'environments', never)
  const names = useMemo(() => new Map(environments?.environments.map((environment) => [environment.id, environment.name])), [environments])
  const mayChange = decides === 'everywhere'
  const myId = getAuthUser()?.id
  const { data: mine, error: mineError, reload: reloadMine } = usePolling(async () => ({ person: mayChange && myId ? await getProjectPerson(projectId, myId) : undefined }), `${mayChange}/${version}`, never)
  // Nothing is changed before it is known what the change would take from the caller.
  const isReady = mayChange && mine !== null
  const changed = (change: AccessChange) => { setLast(change); setVersion((value) => value + 1); onChanged() }

  // Shared with the button of the page around it, which lets go of it once it is told of the change.
  useEffect(() => { if (shared) changed(shared) }, [shared]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="grid gap-4">
      {mayChange ? null : <p className="access-note" role="note">Who gets in is decided for the whole project, and your role is limited to some environments. A space owner can change it for you.</p>}
      {mineError ? <Failed error={mineError} onRetry={reloadMine} /> : null}
      {last ? <LastChange key={version} change={mayChange ? last : { text: last.text }} onUndone={() => changed({ text: 'It was put back.' })} /> : null}
      <Section title="Added to this project" description="People and teams with a role on this project alone."><Roles projectId={projectId} projectName={projectName} names={names} version={version} decides={isReady} me={mine?.person} onChanged={changed} /></Section>
      <Section title="Who else can see it" description={ALWAYS_SEEN}><Setting projectId={projectId} version={version} decides={isReady} me={mine?.person} onChanged={changed} /></Section>
      <Section title="Everybody who can see it" description="Open a name to see where it comes from."><People projectId={projectId} names={names} version={version} /></Section>
    </div>
  )
}
