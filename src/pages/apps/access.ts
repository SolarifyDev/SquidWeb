import type { MyProjectPermissions } from 'pages/apis/projectAccess'
import type { AppDetail } from 'pages/apis/apps'
import { PUBLISH_PERMISSIONS } from './appsModel'

/** What the server asks for before it shows an app. */
const VIEW_PERMISSIONS = ['ProjectView', 'DeploymentView', 'MachineView']

/** Everything the Apps pages use. TaskView reads the progress of a publish, SpaceView the names in the space switcher. */
const APPS_PERMISSIONS = new Set([...PUBLISH_PERMISSIONS, ...VIEW_PERMISSIONS, 'TaskView', 'SpaceView'])

export interface Access {
  /** False until the permissions are read, and when they could not be read. */
  loaded: boolean
  permissions: string[]
  hasPermission: (permission: string) => boolean
}

/** Unknown permissions hide nothing: the server decides what may be opened, hiding only keeps the page clear. */
export function canOpenApps({ loaded, hasPermission }: Access) {
  return !loaded || VIEW_PERMISSIONS.every(hasPermission)
}

/** Editing the space's packages is asked of the space, not of one app: a role for anything in it will do. */
const UPLOAD_PERMISSION = 'FeedEdit'

/** What publishing a new version asks for on the app itself. It makes no project. */
const NEW_VERSION_PERMISSIONS = PUBLISH_PERMISSIONS.filter((permission) => permission !== 'ProjectCreate' && permission !== UPLOAD_PERMISSION)

/** Whether the caller may deploy the app where it runs. Without an environment it runs in one they do not see, or nowhere yet, so only a role for all of them will do. A server that cannot tell what they may do with one app is asked what they may do anywhere. */
export function canDeployApp(mine: MyProjectPermissions | null | undefined, environmentId: number | null | undefined, { hasPermission }: Access) {
  if (mine === undefined) return false
  if (mine === null) return hasPermission('DeploymentCreate')

  return mine.permissions.some(({ permission, allEnvironments, environmentIds }) => permission === 'DeploymentCreate' && (allEnvironments || (!!environmentId && environmentIds.includes(environmentId))))
}

const mayWithProject = (needed: string) => (mine: MyProjectPermissions | null | undefined, { hasPermission }: Access) => {
  if (mine === undefined) return false

  return mine === null ? hasPermission(needed) : mine.permissions.some(({ permission }) => permission === needed)
}

/** Whether the caller may delete the project, and with it what its app kept: files and databases. */
export const mayDeleteProject = mayWithProject('ProjectDelete')

/** Whether the caller may put a backup in place of what a database of the app holds. */
export const mayEditProject = mayWithProject('ProjectEdit')

/** Where a new version of the app is uploaded to: the app itself, the space's packages, or nowhere. */
export function uploadsTo(app: AppDetail, { hasPermission }: Access): 'app' | 'packages' | null {
  if (app.canUpload) return 'app'

  return hasPermission(UPLOAD_PERMISSION) ? 'packages' : null
}

/** Whether the caller may publish a version of the app that is stored already. A server that cannot tell is older, and asks for making projects too. */
export function canPublishStored(mine: MyProjectPermissions | null | undefined, environmentId: number | null | undefined, access: Access) {
  if (mine === null) return PUBLISH_PERMISSIONS.every(access.hasPermission)

  return canDeployApp(mine, environmentId, access) && NEW_VERSION_PERMISSIONS.every((permission) => mine?.permissions.some((held) => held.permission === permission))
}

/** Can publish apps and has no permission beyond that, so the other pages hold nothing for them. Any other permission keeps every entry. */
export function onlyPublishesApps({ loaded, permissions }: Access) {
  return loaded && PUBLISH_PERMISSIONS.every((permission) => permissions.includes(permission)) && permissions.every((permission) => APPS_PERMISSIONS.has(permission))
}
