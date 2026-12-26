import { useState } from 'react'
import { Modal, Select } from 'antd'
import { updateProjectRole, type AvailableProjectRole, type ProjectPerson, type ProjectRole } from 'pages/apis/projectAccess'
import { apiErrorMessage } from 'pages/packages/packageUi'
import { decidesThrough, OWN_LOSS } from './accessModel'

interface ChangeRoleModalProps {
  projectId: number
  role: ProjectRole
  /** Only roles the caller may give, each where they may give it. */
  available: AvailableProjectRole[]
  names: Map<number, string>
  me: ProjectPerson | undefined
  onClose: () => void
  onChanged: () => void
}

export function ChangeRoleModal({ projectId, role, available, names, me, onClose, onChanged }: ChangeRoleModalProps) {
  const [userRoleId, setUserRoleId] = useState<number | null>(available.some((option) => option.userRoleId === role.userRoleId) ? role.userRoleId : null)
  const [everywhere, setEverywhere] = useState(role.allEnvironments)
  const [environmentIds, setEnvironmentIds] = useState(role.environmentIds)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const chosen = available.find((option) => option.userRoleId === userRoleId)
  const mayBeEverywhere = chosen?.allEnvironments ?? true
  const inAll = everywhere && mayBeEverywhere
  const offered = chosen && !chosen.allEnvironments ? chosen.environmentIds : [...names.keys()]
  const picked = environmentIds.filter((id) => offered.includes(id))
  const unchanged = userRoleId === role.userRoleId && inAll === role.allEnvironments && (inAll || (picked.length === role.environmentIds.length && picked.every((id) => role.environmentIds.includes(id))))
  const complete = userRoleId !== null && (inAll || picked.length > 0)

  const losesIt = !!me && !!chosen && decidesThrough(me.roles) && !decidesThrough(me.roles.map((held) => (held.id === role.id ? { permissions: chosen.permissions, allEnvironments: inAll } : held)))

  const save = async () => {
    setSaving(true)
    setFailure(null)

    try {
      await updateProjectRole(projectId, role.id, { userRoleId: userRoleId!, allEnvironments: inAll, environmentIds: inAll ? [] : picked })
      onChanged()
    } catch (refusal) {
      setFailure(apiErrorMessage(refusal, 'The role could not be changed.'))
      setSaving(false)
    }
  }

  return (
    <Modal open centered title={`What ${role.holderName} may do`} okText="Save" okButtonProps={{ disabled: !complete || unchanged }} confirmLoading={saving} onOk={() => void save()} onCancel={onClose} maskClosable={!saving} cancelButtonProps={{ disabled: saving }}>
      <label className="access-label" htmlFor="access-role">Role</label>
      <Select id="access-role" className="w-full" value={userRoleId} placeholder={`Now ${role.userRoleName}, which you cannot give`} options={available.map((option) => ({ value: option.userRoleId, label: option.name }))} onChange={setUserRoleId} />
      {chosen?.description ? <p className="access-muted m-0 mt-1.5">{chosen.description}</p> : null}
      {chosen && ['ProcessEdit', 'DeploymentCreate'].every((permission) => chosen.permissions.includes(permission)) ? <p className="access-muted m-0 mt-1.5">Whoever changes the steps and deploys can also read the secrets the project uses.</p> : null}

      <fieldset className="access-where">
        <legend className="access-label">Where</legend>
        <label><input type="radio" name="access-where" checked={inAll} disabled={!mayBeEverywhere} onChange={() => setEverywhere(true)} />All environments</label>
        <label><input type="radio" name="access-where" checked={!inAll} onChange={() => setEverywhere(false)} />Only these</label>
        {inAll ? null : <Select mode="multiple" aria-label="Environments" className="w-full" value={picked} placeholder="Choose environments" options={offered.map((id) => ({ value: id, label: names.get(id) ?? `Environment ${id}` }))} optionFilterProp="label" onChange={setEnvironmentIds} />}
        {mayBeEverywhere ? null : <p className="access-muted m-0">You hold this role in these environments only, so you can give it nowhere else.</p>}
      </fieldset>
      {losesIt ? <p className="access-note access-loss" role="note">{OWN_LOSS}</p> : null}
      {failure ? <p className="access-error" role="alert">{failure}</p> : null}
    </Modal>
  )
}
