import type { AccessSource, AvailableProjectRole, EnvironmentLimits, MyProjectPermissions, ProjectAccessChange, ProjectAccessSetting, ProjectPerson } from 'pages/apis/projectAccess'

/** Who else sees a project, in the words shown for each setting. They say who, not how the rule is called on the server. */
export const SETTINGS: Array<{ value: ProjectAccessSetting; label: string; badge?: string; description: string; title: string; confirm: string }> = [
  { value: 'Private', label: 'Only people added here', description: 'Nobody else, except space owners, system administrators and people whose role names this project.', title: 'Show it only to people added here?', confirm: 'Limit to people added' },
  { value: 'FollowsSpace', label: 'People with a role in this space', badge: 'Default', description: "Anyone whose role covers the whole space or this project's group. Their role decides what they can do.", title: 'Show it to people with a role in this space?', confirm: 'Allow people with a role' },
  { value: 'Open', label: 'Everyone in this space', description: 'All members can view the project, its releases and where they run. Changing or deploying it still needs a role.', title: 'Show it to everyone in this space?', confirm: 'Show to everyone in this space' },
]

export const ALWAYS_SEEN = 'People added above can always see it.'

/** Why somebody without a role on it sees an open project: goes on from "Member of this space". */
export const SEEN_AS_MEMBER = ', and this project is shown to everyone in it'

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
  { label: 'See its runbooks', permission: 'RunbookView' },
  { label: 'Run its runbooks', permission: 'RunbookRun' },
  { label: 'Change its runbooks', permission: 'RunbookEdit' },
  { label: 'Publish its runbooks', permission: 'RunbookPublish' },
  { label: 'Decide who gets in', permission: 'ProjectAccessEdit' },
  { label: 'Delete it', permission: 'ProjectDelete' },
]

const EVERYTHING = 'AdministerSystem'

/** Permissions in plain words, as members of the space of an open project hold them. One without words is named, not left out. */
export function labelsOf(permissions: string[]): string {
  return permissions.map((permission) => ABILITIES.find((ability) => ability.permission === permission)?.label ?? permission).join(' · ')
}

// Whoever writes what runs, and lets it run, can have it print what it is given.
const READING_SECRETS = [['ProcessEdit', 'DeploymentCreate'], ['RunbookEdit', 'RunbookPublish', 'RunbookRun']]

export function readsSecrets(permissions: string[]): boolean {
  return READING_SECRETS.some((together) => together.every((permission) => permissions.includes(permission)))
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
  if (person.roles.length === 0) return `${labelsOf(person.asMember)}, as a member of this space`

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
  const asMember = (permissions: string[]) => `as a member of this space: ${labelsOf(permissions)}, in all environments`
  const roles = (list: AccessSource[]) => list.map((role) => `${role.userRoleName} ${sourceOf(role)}`).join(' and ')

  return [
    change.lostRoles.length > 0 ? `Loses ${roles(change.lostRoles)}` : '',
    change.gainedRoles.length > 0 ? `Gains ${roles(change.gainedRoles)}` : '',
    change.lostAsMember.length > 0 ? `Loses ${asMember(change.lostAsMember)}` : '',
    change.gainedAsMember.length > 0 ? `Gains ${asMember(change.gainedAsMember)}` : '',
  ].filter(Boolean).join('. ')
}
