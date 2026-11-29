import { DeploymentAccountType, type DeploymentAccountDto } from 'pages/apis/deploymentAccount'

/** One credential field of an account type, as the API names it (camelCase) and how its summary reports it. */
export interface CredentialField {
  key: string
  label: string
  required?: boolean
  /** A secret is never sent back by the API: its summary only says whether it holds a value. */
  secret?: boolean
  /** The summary property telling whether a secret holds a value. */
  hasValueKey?: string
  multiline?: boolean
  placeholder?: string
}

const secret = (key: string, label: string, hasValueKey: string, extra: Partial<CredentialField> = {}): CredentialField => ({ key, label, secret: true, hasValueKey, ...extra })

const AZURE_IDS: CredentialField[] = [
  { key: 'subscriptionNumber', label: 'Subscription ID' },
  { key: 'tenantId', label: 'Tenant ID', required: true },
  { key: 'clientId', label: 'Application ID', required: true },
]

const AWS_KEYS: CredentialField[] = [
  { key: 'accessKey', label: 'Access Key', required: true },
  secret('secretKey', 'Secret Key', 'secretKeyHasValue', { required: true }),
]

/** Mirrors the server's credential classes (Squid.Message AccountCredentials): which fields exist, which are required and secret. */
export const CREDENTIAL_FIELDS: Record<number, CredentialField[]> = {
  [DeploymentAccountType.UsernamePassword]: [
    { key: 'username', label: 'Username', required: true },
    secret('password', 'Password', 'passwordHasValue', { required: true }),
  ],
  [DeploymentAccountType.SshKeyPair]: [
    { key: 'username', label: 'Username', required: true },
    secret('privateKeyFile', 'Private Key File', 'privateKeyFileHasValue', { required: true, multiline: true }),
    secret('privateKeyPassphrase', 'Passphrase', 'passphraseHasValue'),
  ],
  [DeploymentAccountType.Token]: [secret('token', 'Token', 'tokenHasValue', { required: true })],
  [DeploymentAccountType.AzureServicePrincipal]: [...AZURE_IDS, secret('key', 'Application Password / Key', 'keyHasValue', { required: true })],
  [DeploymentAccountType.AmazonWebServicesAccount]: AWS_KEYS,
  [DeploymentAccountType.AmazonWebServicesRoleAccount]: [
    ...AWS_KEYS,
    { key: 'roleArn', label: 'Role ARN', required: true, placeholder: 'arn:aws:iam::123456789012:role/MyRole' },
    { key: 'sessionDuration', label: 'Session Duration (seconds)', placeholder: '3600' },
    secret('externalId', 'External ID', 'externalIdHasValue'),
  ],
  [DeploymentAccountType.ClientCertificate]: [
    secret('clientCertificateData', 'Certificate Data', 'certificateDataHasValue', { required: true, multiline: true }),
    secret('clientCertificateKeyData', 'Certificate Key Data', 'certificateKeyDataHasValue', { required: true, multiline: true }),
  ],
  [DeploymentAccountType.AzureOidc]: [...AZURE_IDS, secret('jwt', 'JWT', 'jwtHasValue', { multiline: true })],
  [DeploymentAccountType.GoogleCloudAccount]: [secret('jsonKey', 'JSON Key', 'jsonKeyHasValue', { required: true, multiline: true })],
  [DeploymentAccountType.AmazonWebServicesOidcAccount]: [
    { key: 'roleArn', label: 'Role ARN', required: true, placeholder: 'arn:aws:iam::123456789012:role/MyRole' },
    secret('webIdentityToken', 'Web Identity Token', 'webIdentityTokenHasValue', { required: true, multiline: true }),
  ],
  [DeploymentAccountType.OpenClawGateway]: [
    secret('gatewayToken', 'Gateway Token', 'gatewayTokenHasValue', { required: true }),
    secret('hooksToken', 'Hooks Token', 'hooksTokenHasValue'),
  ],
}

export const ACCOUNT_TYPE_LABELS: Record<number, string> = {
  [DeploymentAccountType.UsernamePassword]: 'Username/Password',
  [DeploymentAccountType.SshKeyPair]: 'SSH Key Pair',
  [DeploymentAccountType.Token]: 'Token',
  [DeploymentAccountType.AzureSubscription]: 'Azure Subscription',
  [DeploymentAccountType.AzureServicePrincipal]: 'Azure Service Principal',
  [DeploymentAccountType.AmazonWebServicesAccount]: 'AWS Account',
  [DeploymentAccountType.AmazonWebServicesRoleAccount]: 'AWS Role',
  [DeploymentAccountType.ClientCertificate]: 'Client Certificate',
  [DeploymentAccountType.AzureOidc]: 'Azure OIDC',
  [DeploymentAccountType.GoogleCloudAccount]: 'Google Cloud',
  [DeploymentAccountType.AmazonWebServicesOidcAccount]: 'AWS OIDC',
  [DeploymentAccountType.OpenClawGateway]: 'OpenClaw Gateway',
}

export type CredentialValues = Record<string, string>

export function credentialFieldsFor(accountType: number): CredentialField[] {
  return CREDENTIAL_FIELDS[accountType] ?? []
}

export function credentialFieldPath(key: string) {
  return `Credentials.${key}`
}

function summaryOf(account: Pick<DeploymentAccountDto, 'credentials'>): Record<string, unknown> {
  return account.credentials && typeof account.credentials === 'object' ? account.credentials as unknown as Record<string, unknown> : {}
}

/** Whether the stored account holds a value for a secret field (the API never returns the secret itself). */
export function secretIsStored(field: CredentialField, account: Pick<DeploymentAccountDto, 'credentials'>): boolean {
  return field.hasValueKey ? summaryOf(account)[field.hasValueKey] === true : false
}

/** The values an edit form starts from: plain fields as stored, secrets empty (blank keeps the stored secret). */
export function initialCredentialValues(account: Pick<DeploymentAccountDto, 'accountType' | 'credentials'>): CredentialValues {
  const summary = summaryOf(account)

  return Object.fromEntries(credentialFieldsFor(account.accountType).map((field) => [field.key, field.secret ? '' : String(summary[field.key] ?? '')]))
}

/** A read-only line per field: plain values as stored, secrets only as set / not set. */
export function credentialSummaryRows(account: Pick<DeploymentAccountDto, 'accountType' | 'credentials'>): { label: string; value: string; isSet: boolean }[] {
  const summary = summaryOf(account)

  return credentialFieldsFor(account.accountType).map((field) => {
    if (field.secret) {
      const stored = secretIsStored(field, account)

      return { label: field.label, value: stored ? 'Set (hidden)' : 'Not set', isSet: stored }
    }

    const value = String(summary[field.key] ?? '').trim()

    return { label: field.label, value: value || 'Not set', isSet: !!value }
  })
}

export interface CredentialEdit {
  credentials?: Record<string, string>
  clearCredentialFields?: string[]
}

/**
 * What an edit sends: only plain fields that changed, only secrets that were typed (a blank secret keeps the stored one),
 * and every secret the user chose to clear, by name.
 */
export function buildCredentialEdit(accountType: number, initial: CredentialValues, values: CredentialValues, cleared: ReadonlySet<string>): CredentialEdit {
  const credentials: Record<string, string> = {}
  const clearCredentialFields: string[] = []

  for (const field of credentialFieldsFor(accountType)) {
    const value = (values[field.key] ?? '').trim()

    if (field.secret && cleared.has(field.key)) clearCredentialFields.push(field.key)
    else if (field.secret && value) credentials[field.key] = value
    else if (!field.secret && value !== (initial[field.key] ?? '').trim()) credentials[field.key] = value
  }

  return {
    ...(Object.keys(credentials).length > 0 ? { credentials } : {}),
    ...(clearCredentialFields.length > 0 ? { clearCredentialFields } : {}),
  }
}

/** The full credentials of a new account: every field with a value. */
export function buildCredentialCreate(accountType: number, values: CredentialValues): Record<string, string> {
  return Object.fromEntries(
    credentialFieldsFor(accountType)
      .map((field) => [field.key, (values[field.key] ?? '').trim()] as const)
      .filter(([, value]) => value.length > 0),
  )
}

/**
 * Required fields left without a value. On an edit (`account` given) a blank secret still counts as having its stored
 * value unless the user cleared it.
 */
export function missingRequiredFields(accountType: number, values: CredentialValues, cleared: ReadonlySet<string> = new Set(), account?: Pick<DeploymentAccountDto, 'credentials'>): CredentialField[] {
  return credentialFieldsFor(accountType).filter((field) => {
    if (!field.required) return false
    if ((values[field.key] ?? '').trim()) return false

    return !(field.secret && account && !cleared.has(field.key) && secretIsStored(field, account))
  })
}
