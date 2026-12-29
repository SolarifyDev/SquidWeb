import type { PublishAppCommand, PublishHelp } from 'pages/apis/apps'

type Help = PublishHelp | null | undefined

/** The fields of a publish this page can ask for again, in the order they are asked. */
const CHANGEABLE = ['name', 'sourceAddress', 'accessToken', 'machineId', 'parts', 'containerPort', 'healthPath', 'variables'] as const

export type ChangeableField = (typeof CHANGEABLE)[number]

/** What an app's settings hold. */
const IN_SETTINGS = ['containerPort', 'healthPath']

export const helpsTo = (help: Help, action: string) => Boolean(help?.actions.includes(action))

/** The fields of this very publish whose change helps. The name and the server belong to a new app only. */
export function fieldsToChange(help: Help, command: PublishAppCommand | undefined): ChangeableField[] {
  if (!command || !helpsTo(help, 'change_field')) return []

  return CHANGEABLE.filter((field) => help?.fields?.includes(field) && !(command.projectId && (field === 'name' || field === 'machineId')) && (field !== 'parts' || Boolean(command.parts?.length)))
}

export const isFixedInSettings = (help: Help) => helpsTo(help, 'change_field') && Boolean(help?.fields?.some((field) => IN_SETTINGS.includes(field)))

/** The app may need a variable it does not have. */
export const needsVariables = (help: Help) => helpsTo(help, 'change_field') && Boolean(help?.fields?.includes('variables'))

/** Who has to act first, where the reason itself does not say it. Never that the reader can. */
export function whoHelps(help: Help) {
  if (help?.who === 'server') return 'Something has to be done on the server first.'
  if (help?.who === 'administrator') return 'An administrator of this space or of Squid can help.'

  return ''
}
