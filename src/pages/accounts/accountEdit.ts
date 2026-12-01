import type { DeploymentAccountDto, UpdateDeploymentAccountCommand } from 'pages/apis/deploymentAccount'
import type { ApiFieldError } from 'utils/apiErrors'
import { buildCredentialEdit, credentialFieldPath, initialCredentialValues, missingRequiredFields, type CredentialValues } from './accountCredentials'

function environmentIdsOf(account: DeploymentAccountDto): number[] {
  return (account.environmentIds ?? []).map(Number).filter((id) => Number.isFinite(id))
}

function sameIds(a: number[], b: number[]) {
  const left = [...a].sort((x, y) => x - y)
  const right = [...b].sort((x, y) => x - y)

  return left.length === right.length && left.every((value, index) => value === right[index])
}

export interface AccountEditState {
  name: string
  environmentIds: number[]
  credentials: CredentialValues
  cleared: Set<string>
}

export function startEdit(account: DeploymentAccountDto): AccountEditState {
  return {
    name: account.name,
    environmentIds: environmentIdsOf(account),
    credentials: initialCredentialValues(account),
    cleared: new Set(),
  }
}

/** The update an edit sends: only what changed, secrets only when typed or cleared. */
export function buildAccountUpdate(account: DeploymentAccountDto, spaceId: number, edit: AccountEditState): UpdateDeploymentAccountCommand {
  const name = edit.name.trim()

  return {
    id: account.id,
    spaceId,
    ...(name !== account.name ? { name } : {}),
    ...(!sameIds(edit.environmentIds, environmentIdsOf(account)) ? { environmentIds: edit.environmentIds } : {}),
    ...buildCredentialEdit(account.accountType, initialCredentialValues(account), edit.credentials, edit.cleared),
  }
}

export function localFieldErrors(account: DeploymentAccountDto, edit: AccountEditState): ApiFieldError[] {
  const errors: ApiFieldError[] = []

  if (!edit.name.trim()) errors.push({ field: 'Name', message: 'Enter a name for the account.' })

  for (const field of missingRequiredFields(account.accountType, edit.credentials, edit.cleared, account))
    errors.push({ field: credentialFieldPath(field.key), message: `${field.label} is required.` })

  return errors
}
