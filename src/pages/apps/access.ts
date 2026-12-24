import type { MyProjectPermissions } from 'pages/apis/projectAccess'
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

/** Uploading is asked of the space, not of one app: a role for anything in it will do. */
const UPLOAD_PERMISSION = 'FeedEdit'

/** What publishing a new version asks for on the app itself. It makes no project. */
const NEW_VERSION_PERMISSIONS = PUBLISH_PERMISSIONS.filter((permission) => permission !== 'ProjectCreate' && permission !== UPLOAD_PERMISSION)

/** Whether the caller may deploy the app where it runs. Without an environment it runs in one they do not see, or nowhere yet, so only a role for all of them will do. A server that cannot tell what they may do with one app is asked what they may do anywhere. */
export function canDeployApp(mine: MyProjectPermissions | null | undefined, environmentId: number | null | undefined, { hasPermission }: Access) {
  if (mine === undefined) return false
  if (mine === null) return hasPermission('DeploymentCreate')

  return mine.permissions.some(({ permission, allEnvironments, environmentIds }) => permission === 'DeploymentCreate' && (allEnvironments || (!!environmentId && environmentIds.includes(environmentId))))
}

/** Whether the caller may publish a new version of the app. A server that cannot tell is older, and asks for making projects too. */
export function canPublishVersion(mine: MyProjectPermissions | null | undefined, environmentId: number | null | undefined, access: Access) {
  if (mine === null) return PUBLISH_PERMISSIONS.every(access.hasPermission)

  return access.hasPermission(UPLOAD_PERMISSION) && canDeployApp(mine, environmentId, access) && NEW_VERSION_PERMISSIONS.every((permission) => mine?.permissions.some((held) => held.permission === permission))
}

/** Can publish apps and has no permission beyond that, so the other pages hold nothing for them. Any other permission keeps every entry. */
export function onlyPublishesApps({ loaded, permissions }: Access) {
  return loaded && PUBLISH_PERMISSIONS.every((permission) => permissions.includes(permission)) && permissions.every((permission) => APPS_PERMISSIONS.has(permission))
}
