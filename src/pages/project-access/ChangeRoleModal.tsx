import { useState } from 'react'
import { Modal } from 'antd'
import { updateProjectRole, type AvailableProjectRole, type ProjectPerson, type ProjectRole } from 'pages/apis/projectAccess'
import { apiErrorMessage } from 'pages/packages/packageUi'
import { decidesThrough, OWN_LOSS } from './accessModel'
import { RoleFields, useRoleChoice } from './RoleFields'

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
  const choice = useRoleChoice(available, names, role)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const { settings, chosen, inAll } = choice
  const unchanged = settings?.userRoleId === role.userRoleId && inAll === role.allEnvironments && settings.environmentIds.length === role.environmentIds.length && settings.environmentIds.every((id) => role.environmentIds.includes(id))

  const losesIt = !!me && !!chosen && decidesThrough(me.roles) && !decidesThrough(me.roles.map((held) => (held.id === role.id ? { permissions: chosen.permissions, allEnvironments: inAll } : held)))

  const save = async () => {
    setSaving(true)
    setFailure(null)

    try {
      await updateProjectRole(projectId, role.id, settings!)
      onChanged()
    } catch (refusal) {
      setFailure(apiErrorMessage(refusal, 'The role could not be changed.'))
      setSaving(false)
    }
  }

  return (
    <Modal open centered title={`What ${role.holderName} may do`} okText="Save" okButtonProps={{ disabled: !settings || unchanged }} confirmLoading={saving} onOk={() => void save()} onCancel={onClose} maskClosable={!saving} cancelButtonProps={{ disabled: saving }}>
      <RoleFields choice={choice} placeholder={`Now ${role.userRoleName}, which you cannot give`} />
      {losesIt ? <p className="access-note access-loss" role="note">{OWN_LOSS}</p> : null}
      {failure ? <p className="access-error" role="alert">{failure}</p> : null}
    </Modal>
  )
}
