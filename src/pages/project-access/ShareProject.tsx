import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Modal, Select, type RefSelectProps } from 'antd'
import { TeamOutlined, UserAddOutlined, UserOutlined } from '@ant-design/icons'
import { EmptyState, ListSkeleton } from 'components/listPage/ListPage'
import { usePolling } from 'pages/apps/usePolling'
import { getEnvironments } from 'pages/apis/environment'
import { canLookForCandidates, getAccessCandidates, getAvailableProjectRoles, removeProjectRole, shareProject, type AccessCandidate, type AvailableProjectRole, type ProjectRole } from 'pages/apis/projectAccess'
import { apiErrorMessage } from 'pages/packages/packageUi'
import { isNotFound } from 'utils/request'
import type { AccessChange, Decides } from './accessModel'
import { RoleFields, useRoleChoice } from './RoleFields'
import './projectAccess.css'

const SHOWN = 20
const TYPING_PAUSE_MS = 250
const LEAST_ROLE = 'Project Viewer'
const never = () => null

const keyOf = (candidate: AccessCandidate) => (candidate.teamId ? `team-${candidate.teamId}` : `user-${candidate.userId}`)
const kindOf = (candidate: AccessCandidate) => (candidate.teamId ? 'Team' : [candidate.isService ? 'Service account' : '', candidate.inSpace ? '' : 'Not in this space'].filter(Boolean).join(', '))
const listOf = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

function useSettled(text: string) {
  const [settled, setSettled] = useState(text)

  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), TYPING_PAUSE_MS)

    return () => clearTimeout(timer)
  }, [text])

  return settled
}

function WhoField({ field, projectId, picked, onPicked }: { field: RefObject<RefSelectProps>; projectId: number; picked: AccessCandidate[]; onPicked: (picked: AccessCandidate[]) => void }) {
  const [typed, setTyped] = useState('')
  const keyword = useSettled(typed.trim())
  const { data, error } = usePolling(() => getAccessCandidates(projectId, keyword, { skip: 0, take: SHOWN }), keyword, never)
  const known = new Map([...picked, ...(data?.items ?? [])].map((candidate) => [keyOf(candidate), candidate]))
  const more = (data?.totalCount ?? 0) - (data?.items.length ?? 0)
  const outside = picked.filter((candidate) => !candidate.inSpace)

  const nothing = () => {
    if (error) return apiErrorMessage(error, 'People could not be loaded. Type again in a moment.')
    if (!data || keyword !== typed.trim()) return 'Looking…'

    return 'Nobody found. Somebody outside this space is found only by their whole user name.'
  }

  return (
    <div className="mb-4">
      <label className="access-label" htmlFor="access-who">People and teams</label>
      <Select
        ref={field}
        id="access-who"
        mode="multiple"
        className="w-full"
        placeholder="Type a name"
        filterOption={false}
        value={picked.map(keyOf)}
        options={(error ? [] : data?.items ?? []).map((candidate) => ({ value: keyOf(candidate), label: candidate.name, candidate }))}
        labelRender={({ value }) => known.get(String(value))?.name}
        optionRender={({ data: { candidate } }) => (
          <span className="flex items-center gap-2">
            {candidate.teamId ? <TeamOutlined aria-hidden /> : <UserOutlined aria-hidden />}
            <span className="min-w-0 truncate">{candidate.name}</span>
            <span className="access-muted flex-none">{kindOf(candidate)}</span>
          </span>
        )}
        notFoundContent={<span className="access-muted">{nothing()}</span>}
        popupRender={(menu) => <>{menu}{more > 0 && !error ? <p className="access-muted m-0 px-3 py-1.5">{`${more} more. Keep typing to find them.`}</p> : null}</>}
        onSearch={setTyped}
        onChange={(keys: string[]) => onPicked(keys.map((key) => known.get(key)!))}
      />
      <p className="access-muted m-0 mt-1.5">Somebody outside this space, or one of two with the same name: type their whole user name.</p>
      {outside.length > 0 ? <p className="access-note mt-2" role="note">{`${listOf(outside.map(({ name }) => name))} ${outside.length === 1 ? 'is' : 'are'} not in this space, and will get into this project only.`}</p> : null}
    </div>
  )
}

interface ShareProps {
  projectId: number
  projectName: string
  onClose: () => void
  onShared: (change: AccessChange) => void
}

// One that is gone already is as good as taken away.
const takeBack = (projectId: number, roles: ProjectRole[]) => async () => {
  for (const role of roles) await removeProjectRole(projectId, role.id).catch((error) => { if (!isNotFound(error)) throw error })
}

function ShareForm({ projectId, projectName, available, names, onClose, onShared }: ShareProps & { available: AvailableProjectRole[]; names: Map<number, string> }) {
  const field = useRef<RefSelectProps>(null)
  const [picked, setPicked] = useState<AccessCandidate[]>([])
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const choice = useRoleChoice(available, names, { userRoleId: available.find((role) => role.isBuiltIn && role.name === LEAST_ROLE)?.userRoleId ?? null, allEnvironments: true, environmentIds: [] })

  const share = async () => {
    setSaving(true)
    setFailure(null)

    try {
      const roles = await shareProject(projectId, picked, choice.settings!)
      onShared({ text: `Shared with ${listOf(picked.map(({ name }) => name))}.`, undo: takeBack(projectId, roles) })
    } catch (refusal) {
      setFailure(apiErrorMessage(refusal, 'It could not be shared.'))
      setSaving(false)
    }
  }

  return (
    <Modal open centered title={`Share ${projectName}`} okText="Share" okButtonProps={{ disabled: picked.length === 0 || !choice.settings }} confirmLoading={saving} onOk={() => void share()} onCancel={onClose} afterOpenChange={(isOpen) => { if (isOpen) field.current?.focus() }} maskClosable={!saving} cancelButtonProps={{ disabled: saving }}>
      <WhoField field={field} projectId={projectId} picked={picked} onPicked={setPicked} />
      <RoleFields choice={choice} placeholder="Choose a role" />
      {failure ? <p className="access-error" role="alert">{failure}</p> : null}
    </Modal>
  )
}

function ShareDialog(props: ShareProps) {
  const { projectId, projectName, onClose } = props
  const { data, error, reload } = usePolling(async () => {
    const [available, { environments }] = await Promise.all([getAvailableProjectRoles(projectId), getEnvironments()])

    return { available: available ?? [], environments }
  }, String(projectId), never)
  const names = useMemo(() => new Map(data?.environments.map((environment) => [environment.id, environment.name])), [data])

  if (data && data.available.length > 0) return <ShareForm {...props} available={data.available} names={names} />

  return (
    <Modal open centered title={`Share ${projectName}`} footer={null} onCancel={onClose}>
      {error ? <EmptyState title="This could not be loaded" description={apiErrorMessage(error, 'Try again in a moment.')} action={<button type="button" className="sq-btn sq-btn-neutral" onClick={reload}>Try again</button>} /> : data ? <p className="access-muted">There is no role you may give on this project. A space owner can share it for you.</p> : <ListSkeleton rows={2} />}
    </Modal>
  )
}

/** Opens the dialog that gives people and teams a role on a project: the same on the page of an app and on its project. Not there with a server that cannot look for people. */
export function ShareButton({ projectId, projectName, decides, onShared }: Omit<ShareProps, 'onClose'> & { decides: Decides }) {
  const [open, setOpen] = useState(false)
  const { data: supported } = usePolling(() => (decides === 'no' ? Promise.resolve(false) : canLookForCandidates(projectId)), `${projectId}/${decides}`, never)
  const close = () => setOpen(false)

  if (decides === 'no' || !supported) return null

  return (
    <>
      <button type="button" className="sq-btn sq-btn-neutral" onClick={() => setOpen(true)}><UserAddOutlined aria-hidden />Share</button>
      {open && decides === 'everywhere' ? <ShareDialog projectId={projectId} projectName={projectName} onClose={close} onShared={(change) => { close(); onShared(change) }} /> : null}
      {open && decides === 'somewhere' ? <Modal open centered title={`Share ${projectName}`} footer={null} onCancel={close}><p className="access-muted">Who gets in is decided for the whole project, and your role is limited to some environments. A space owner has to share it for you.</p></Modal> : null}
    </>
  )
}
