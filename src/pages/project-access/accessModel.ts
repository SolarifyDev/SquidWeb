import type { AccessSource, AvailableProjectRole, EnvironmentLimits, MyProjectPermissions, ProjectAccessChange, ProjectAccessSetting, ProjectPerson } from 'pages/apis/projectAccess'

export const SETTINGS: Array<{ value: ProjectAccessSetting; label: string; description: string; confirm: string }> = [
  { value: 'Private', label: 'Private', description: 'Only the people and teams added here, and space owners.', confirm: 'Make it private' },
  { value: 'FollowsSpace', label: 'Follows the space', description: 'Everybody with a role on the space or its project group, and those added here.', confirm: 'Follow the space' },
  { value: 'Open', label: 'Open to the space', description: 'As above, and every member of the space can see it, its releases and where they run.', confirm: 'Open it to the space' },
]

/** What was changed last, and how to put it back; nothing to run when the caller may not. */
export interface AccessChange {
  text: string
  undo?: () => Promise<unknown>
}

/** What people do with a project, in plain words, and the permission that allows it. */
const ABILITIES: Array<{ label: string; permission: string }> = [
  { label: 'See it', permission: 'ProjectView' },
  { label: 'See its releases', permission: 'ReleaseView' },
  { label: 'See what runs where', permission: 'DeploymentView' },
  { label: 'Deploy', permission: 'DeploymentCreate' },
  { label: 'Make releases', permission: 'ReleaseCreate' },
  { label: 'Change its steps', permission: 'ProcessEdit' },
  { label: 'Change its variables', permission: 'VariableEdit' },
  { label: 'Decide who gets in', permission: 'ProjectAccessEdit' },
  { label: 'Delete it', permission: 'ProjectDelete' },
]

const EVERYTHING = 'AdministerSystem'

/** Permissions in plain words, as members of the space of an open project hold them. One without words is named, not left out. */
export function labelsOf(permissions: string[]): string {
  return permissions.map((permission) => ABILITIES.find((ability) => ability.permission === permission)?.label ?? permission).join(' · ')
}

export type Decides = 'everywhere' | 'somewhere' | 'no'

/** Who gets into a project is decided for all of it, so a role limited to some environments only shows it. */
export function decidesOf(mine: MyProjectPermissions | null | undefined): Decides {
  const held = mine?.permissions.find((permission) => permission.permission === 'ProjectAccessEdit')

  if (!held) return 'no'

  return held.allEnvironments ? 'everywhere' : 'somewhere'
}

/** Said before a change after which the caller could not take it back. */
export const OWN_LOSS = 'You will no longer decide who gets into this project. You cannot take this back yourself: somebody who still decides has to.'

/** Whether somebody with these roles decides who gets in. Being a member of the space never adds that. */
export function decidesThrough(roles: Array<Pick<AccessSource, 'permissions' | 'allEnvironments'>>): boolean {
  return roles.some((role) => role.allEnvironments && (role.permissions.includes('ProjectAccessEdit') || role.permissions.includes(EVERYTHING)))
}

/** Whether the caller may give the role where it is held, so that a change of it can be undone. */
export function mayGive(available: AvailableProjectRole[] | null | undefined, role: EnvironmentLimits & { userRoleId: number }): boolean {
  const offered = available?.find((option) => option.userRoleId === role.userRoleId)

  return !!offered && (offered.allEnvironments || (!role.allEnvironments && role.environmentIds.every((id) => offered.environmentIds.includes(id))))
}

export function whereIn(limits: EnvironmentLimits, names: Map<number, string>): string {
  return limits.allEnvironments ? 'all environments' : `${limits.environmentIds.map((id) => names.get(id) ?? `environment ${id}`).join(' and ')} only`
}

/** Where a role comes from, so that whoever reads it knows where to change it. */
export function sourceOf(role: AccessSource): string {
  const through = role.teamName ? `through ${role.teamName}` : 'given to them'

  return `${through}${role.namesTheProject ? '' : ', on the space or a group'}`
}

export interface Ability {
  label: string
  limits: EnvironmentLimits
}

/** What a person may do, from all their roles together. */
export function abilitiesOf(person: Pick<ProjectPerson, 'roles' | 'asMember'>): Ability[] {
  return ABILITIES.flatMap(({ label, permission }) => {
    const giving = person.roles.filter((role) => role.permissions.includes(permission) || role.permissions.includes(EVERYTHING))
    const allEnvironments = person.asMember.includes(permission) || giving.some((role) => role.allEnvironments)

    if (!allEnvironments && giving.length === 0) return []

    return [{ label, limits: { allEnvironments, environmentIds: allEnvironments ? [] : [...new Set(giving.flatMap((role) => role.environmentIds))] } }]
  })
}

export function summaryOf(person: Pick<ProjectPerson, 'roles' | 'asMember'>, names: Map<number, string>): string {
  if (person.roles.length === 0) return `${labelsOf(person.asMember)}, as a member of the space`

  const abilities = abilitiesOf(person).map(({ label, limits }) => ({ label, where: whereIn(limits, names) }))
  const everywhereTheSame = abilities.every(({ where }) => where === abilities[0].where)

  if (abilities.length === 0) return 'Nothing listed here'
  if (everywhereTheSame) return `${abilities.length === ABILITIES.length ? 'Everything' : abilities.map(({ label }) => label).join(' · ')}, in ${abilities[0].where}`

  return abilities.map(({ label, where }) => `${label} in ${where}`).join(' · ')
}

export type Effect = 'gains' | 'loses' | 'changes'

export function effectOf(change: ProjectAccessChange): Effect {
  if (change.seesItNow === change.wouldSeeIt) return 'changes'

  return change.wouldSeeIt ? 'gains' : 'loses'
}

export const EFFECTS: Record<Effect, string> = { gains: 'Will see it', loses: 'Can no longer see it', changes: 'Still sees it' }

export function describeChange(change: ProjectAccessChange): string {
  // Membership counts in every environment, also for somebody whose own role is limited to some.
  const asMember = (permissions: string[]) => `as a member of the space: ${labelsOf(permissions)}, in all environments`
  const roles = (list: AccessSource[]) => list.map((role) => `${role.userRoleName} ${sourceOf(role)}`).join(' and ')

  return [
    change.lostRoles.length > 0 ? `Loses ${roles(change.lostRoles)}` : '',
    change.gainedRoles.length > 0 ? `Gains ${roles(change.gainedRoles)}` : '',
    change.lostAsMember.length > 0 ? `Loses ${asMember(change.lostAsMember)}` : '',
    change.gainedAsMember.length > 0 ? `Gains ${asMember(change.gainedAsMember)}` : '',
  ].filter(Boolean).join('. ')
}
