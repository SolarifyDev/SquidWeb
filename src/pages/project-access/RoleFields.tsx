import { useState } from 'react'
import { Select } from 'antd'
import type { AvailableProjectRole, ProjectRoleSettings } from 'pages/apis/projectAccess'

/** Only roles the caller may give, each where they may give it. */
export function useRoleChoice(available: AvailableProjectRole[], names: Map<number, string>, initial: Omit<ProjectRoleSettings, 'userRoleId'> & { userRoleId: number | null }) {
  const [userRoleId, setUserRoleId] = useState<number | null>(available.some((option) => option.userRoleId === initial.userRoleId) ? initial.userRoleId : null)
  const [everywhere, setEverywhere] = useState(initial.allEnvironments)
  const [environmentIds, setEnvironmentIds] = useState(initial.environmentIds)

  const chosen = available.find((option) => option.userRoleId === userRoleId)
  const mayBeEverywhere = chosen?.allEnvironments ?? true
  const inAll = everywhere && mayBeEverywhere
  const offered = chosen && !chosen.allEnvironments ? chosen.environmentIds : [...names.keys()]
  const picked = environmentIds.filter((id) => offered.includes(id))
  /** Null while something is left to choose. */
  const settings: ProjectRoleSettings | null = userRoleId !== null && (inAll || picked.length > 0) ? { userRoleId, allEnvironments: inAll, environmentIds: inAll ? [] : picked } : null

  return { available, names, chosen, mayBeEverywhere, inAll, offered, picked, settings, userRoleId, setUserRoleId, setEverywhere, setEnvironmentIds }
}

export function RoleFields({ choice, placeholder }: { choice: ReturnType<typeof useRoleChoice>; placeholder: string }) {
  const { available, names, chosen, mayBeEverywhere, inAll, offered, picked, userRoleId, setUserRoleId, setEverywhere, setEnvironmentIds } = choice

  return (
    <>
      <label className="access-label" htmlFor="access-role">Role</label>
      <Select id="access-role" className="w-full" value={userRoleId} placeholder={placeholder} options={available.map((option) => ({ value: option.userRoleId, label: option.name }))} onChange={setUserRoleId} />
      {chosen?.description ? <p className="access-muted m-0 mt-1.5">{chosen.description}</p> : null}
      {chosen && ['ProcessEdit', 'DeploymentCreate'].every((permission) => chosen.permissions.includes(permission)) ? <p className="access-muted m-0 mt-1.5">Whoever changes the steps and deploys can also read the secrets the project uses.</p> : null}

      <fieldset className="access-where">
        <legend className="access-label">Where</legend>
        <label><input type="radio" name="access-where" checked={inAll} disabled={!mayBeEverywhere} onChange={() => setEverywhere(true)} />All environments</label>
        <label><input type="radio" name="access-where" checked={!inAll} onChange={() => setEverywhere(false)} />Only these</label>
        {inAll ? null : <Select mode="multiple" aria-label="Environments" className="w-full" value={picked} placeholder="Choose environments" options={offered.map((id) => ({ value: id, label: names.get(id) ?? `Environment ${id}` }))} optionFilterProp="label" onChange={setEnvironmentIds} />}
        {mayBeEverywhere ? null : <p className="access-muted m-0">You hold this role in these environments only, so you can give it nowhere else.</p>}
      </fieldset>
    </>
  )
}
