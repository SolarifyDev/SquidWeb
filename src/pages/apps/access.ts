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

/** Can publish apps and has no permission beyond that, so the other pages hold nothing for them. Any other permission keeps every entry. */
export function onlyPublishesApps({ loaded, permissions }: Access) {
  return loaded && PUBLISH_PERMISSIONS.every((permission) => permissions.includes(permission)) && permissions.every((permission) => APPS_PERMISSIONS.has(permission))
}
