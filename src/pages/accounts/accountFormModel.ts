import { DeploymentAccountType, type CreateDeploymentAccountCommand, type DeploymentAccountCredentials, type UpdateDeploymentAccountCommand } from 'pages/apis/deploymentAccount'
import { unmatchedFieldErrors, type ApiFieldError } from 'utils/apiErrors'
import { buildCredentialCreate, credentialFieldPath, credentialFieldsFor, missingRequiredFields, type CredentialField, type CredentialValues } from './accountCredentials'

// Pure logic behind the account create / detail forms: sign-in methods, validation, summaries and help text.

export interface AuthMethod {
  accountType: number
  label: string
  supported?: boolean
}

// The AWS and Azure pages offer several ways to sign in; the server stores each one as its own account type.
const AUTH_METHODS: Record<number, AuthMethod[]> = {
  [DeploymentAccountType.AmazonWebServicesAccount]: [
    { accountType: DeploymentAccountType.AmazonWebServicesAccount, label: 'Use an Access Key' },
    { accountType: DeploymentAccountType.AmazonWebServicesOidcAccount, label: 'Use OpenID Connect' },
  ],
  [DeploymentAccountType.AzureServicePrincipal]: [
    { accountType: DeploymentAccountType.AzureServicePrincipal, label: 'Use a Service Principal' },
    { accountType: DeploymentAccountType.AzureSubscription, label: 'Use a Management Certificate', supported: false },
    { accountType: DeploymentAccountType.AzureOidc, label: 'Use OpenID Connect' },
  ],
}

export function authMethodsFor(pageType: number): AuthMethod[] {
  return AUTH_METHODS[pageType] ?? []
}

export function canCreateType(accountType: number): boolean {
  return credentialFieldsFor(accountType).length > 0
}

// ── Create form ──────────────────────────────────────────────────────────────

export interface AccountCreateForm {
  name: string
  description: string
  accountType: number
  credentials: CredentialValues
  environmentIds: number[]
}

export function emptyCreateForm(accountType: number): AccountCreateForm {
  return { name: '', description: '', accountType, credentials: {}, environmentIds: [] }
}

export function createFormErrors(form: AccountCreateForm): ApiFieldError[] {
  const errors: ApiFieldError[] = []

  if (!form.name.trim()) errors.push({ field: 'Name', message: 'Enter a name for the account.' })

  for (const field of missingRequiredFields(form.accountType, form.credentials))
    errors.push({ field: credentialFieldPath(field.key), message: `${field.label} is required.` })

  return errors
}

export function buildCreateCommand(form: AccountCreateForm, spaceId: number): CreateDeploymentAccountCommand {
  return {
    spaceId,
    name: form.name.trim(),
    accountType: form.accountType,
    credentials: buildCredentialCreate(form.accountType, form.credentials) as unknown as DeploymentAccountCredentials,
    environmentIds: form.environmentIds,
    description: form.description.trim() || undefined,
  }
}

// ── Edit ─────────────────────────────────────────────────────────────────────

/** An update that carries anything beyond the account's id and space changes something. */
export function updateHasChanges(command: UpdateDeploymentAccountCommand): boolean {
  return Object.keys(command).some((key) => key !== 'id' && key !== 'spaceId')
}

/** Server errors no field on the form shows, so they are listed above it instead. */
export function unmatchedAccountErrors(accountType: number, errors: ApiFieldError[]): ApiFieldError[] {
  return unmatchedFieldErrors(errors, ['Name', 'EnvironmentIds', ...credentialFieldsFor(accountType).map((field) => credentialFieldPath(field.key))])
}

// ── Summaries (collapsed section rows) ───────────────────────────────────────

export interface SecretState {
  typed: boolean
  stored: boolean
  cleared: boolean
}

export function secretSummary({ typed, stored, cleared }: SecretState): string {
  if (cleared) return 'Will be cleared when you save'
  if (typed) return stored ? 'Changed (hidden)' : 'Set (hidden)'

  return stored ? 'Set (hidden)' : 'Not set'
}

export function plainSummary(value: string | undefined): string {
  return value?.trim() || 'Not set'
}

/** What a collapsed credential row says: plain values as typed, secrets only as set / changed / cleared. */
export function credentialRowSummary(field: CredentialField, value: string, state: { stored: boolean; cleared: boolean }): string {
  const summary = field.secret ? secretSummary({ typed: !!value.trim(), ...state }) : plainSummary(value)

  return !field.required && summary === 'Not set' ? 'Not set (optional)' : summary
}

export function environmentSummary(ids: number[], names: Map<number, string>): string {
  if (ids.length === 0) return 'Any environment (default)'

  return ids.map((id) => names.get(id) ?? `Environment ${id}`).join(', ')
}

// ── Help text and key-file uploads ───────────────────────────────────────────

export const FIELD_HELP: Record<string, string> = {
  username: 'The username to use when authenticating against the remote host.',
  password: 'The password to use when authenticating against the remote host.',
  token: 'The token to use when authenticating against the remote host.',
  privateKeyFile: 'The private key of the key pair. Upload the key file or paste its contents.',
  privateKeyPassphrase: 'The passphrase for the private key, if it has one.',
  accessKey: 'The AWS access key used to authenticate with Amazon Web Services.',
  secretKey: 'The AWS secret key that belongs to the access key.',
  roleArn: 'The ARN of the IAM role to assume.',
  sessionDuration: 'How long the assumed role session lasts, in seconds.',
  externalId: 'The external ID the role’s trust policy asks for, if any.',
  subscriptionNumber: 'Your Azure subscription ID, a GUID like xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx.',
  tenantId: 'Your Azure Active Directory tenant ID, a GUID.',
  clientId: 'Your Azure Active Directory application ID, a GUID.',
  key: 'The application’s password — called Key in the Azure Portal and Password in the API.',
  jwt: 'The federated token Azure accepts for this application, if you issue one ahead of time.',
  clientCertificateData: 'The client certificate, PEM encoded.',
  clientCertificateKeyData: 'The private key of the client certificate, PEM encoded.',
  jsonKey: 'The JSON key file of the Google Cloud service account. Upload the file or paste its contents.',
  webIdentityToken: 'The OpenID Connect token AWS exchanges for temporary credentials.',
  gatewayToken: 'Used for /tools/invoke and /v1/chat/completions. Find it with: openclaw config get gateway.auth.token',
  hooksToken: 'Only needed for the RunAgent and Wake actions (/hooks/* endpoints). Find it with: openclaw config get hooks.token',
}

export interface KeyFileUpload {
  accept?: string
  json?: boolean
}

export const KEY_FILE_UPLOADS: Record<string, KeyFileUpload> = {
  privateKeyFile: {},
  jsonKey: { accept: '.json,application/json', json: true },
  clientCertificateData: { accept: '.pem,.crt,.cer' },
  clientCertificateKeyData: { accept: '.pem,.key' },
}

/** The text of an uploaded key file, or why it cannot be used. */
export function readKeyFile(text: string, upload: KeyFileUpload): { value?: string; error?: string } {
  const value = text.trim()

  if (!value) return { error: 'The file is empty.' }
  if (upload.json && !isJson(value)) return { error: 'The file is not valid JSON. Upload the service account’s JSON key file.' }

  return { value }
}

function isJson(value: string): boolean {
  try {
    JSON.parse(value)
    return true
  } catch {
    return false
  }
}
