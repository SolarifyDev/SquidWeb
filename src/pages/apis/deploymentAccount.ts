import { apiV2, deleteEach, getPage, pageWindow, post, type RequestConfig } from 'utils/request'
import { CONNECTION_TEST_TIMEOUT_MS, type ConnectionTestResult } from 'pages/apis/connectionTest'

export enum DeploymentAccountType {
  UsernamePassword = 1,
  SshKeyPair = 2,
  Token = 3,
  AzureSubscription = 4,
  AzureServicePrincipal = 5,
  AmazonWebServicesAccount = 6,
  AmazonWebServicesRoleAccount = 7,
  ClientCertificate = 8,
  AzureOidc = 9,
  GoogleCloudAccount = 10,
  AmazonWebServicesOidcAccount = 11,
  OpenClawGateway = 12,
}

export interface DeploymentAccountDto {
  id: number
  spaceId: number
  name: string
  slug: string
  accountType: number
  description?: string | null
  environmentIds?: number[] | null
  credentials:
    | TokenCredentialsSummary
    | UsernamePasswordCredentialsSummary
    | ClientCertificateCredentialsSummary
    | AwsCredentialsSummary
    | AwsRoleCredentialsSummary
    | AwsOidcCredentialsSummary
    | SshKeyPairCredentialsSummary
    | AzureServicePrincipalCredentialsSummary
    | AzureOidcCredentialsSummary
    | GcpCredentialsSummary
    | OpenClawGatewayCredentialsSummary
    | null
}

export interface TokenCredentialsSummary {
  tokenHasValue: boolean
}

export interface UsernamePasswordCredentialsSummary {
  username: string
  passwordHasValue: boolean
}

export interface ClientCertificateCredentialsSummary {
  certificateDataHasValue: boolean
  certificateKeyDataHasValue: boolean
}

export interface AwsCredentialsSummary {
  accessKey: string
  secretKeyHasValue: boolean
}

export interface AwsRoleCredentialsSummary extends AwsCredentialsSummary {
  roleArn: string
  sessionDuration: string
  externalIdHasValue: boolean
}

export interface AwsOidcCredentialsSummary {
  roleArn: string
  webIdentityTokenHasValue: boolean
}

export interface SshKeyPairCredentialsSummary {
  username: string
  privateKeyFileHasValue: boolean
  passphraseHasValue: boolean
}

export interface AzureServicePrincipalCredentialsSummary {
  subscriptionNumber: string
  clientId: string
  tenantId: string
  keyHasValue: boolean
}

export interface AzureOidcCredentialsSummary {
  subscriptionNumber: string
  clientId: string
  tenantId: string
  jwtHasValue: boolean
}

export interface GcpCredentialsSummary {
  jsonKeyHasValue: boolean
}

export interface OpenClawGatewayCredentialsSummary {
  gatewayTokenHasValue: boolean
  hooksTokenHasValue: boolean
}

export interface UsernamePasswordCredentials {
  username: string
  password: string
}

export interface SshKeyPairCredentials {
  username: string
  privateKeyFile: string
  privateKeyPassphrase?: string
}

export interface TokenCredentials {
  token: string
}

export interface AzureServicePrincipalCredentials {
  subscriptionNumber: string
  clientId: string
  tenantId: string
  key: string
}

export interface AmazonWebServicesCredentials {
  accessKey: string
  secretKey: string
}

export interface AmazonWebServicesRoleCredentials {
  accessKey: string
  secretKey: string
  roleArn: string
  sessionDuration: string
  externalId?: string
}

export interface ClientCertificateCredentials {
  clientCertificateData: string
  clientCertificateKeyData: string
}

export interface AzureOidcCredentials {
  subscriptionNumber: string
  clientId: string
  tenantId: string
  jwt: string
}

export interface GoogleCloudCredentials {
  jsonKey: string
}

export interface AmazonWebServicesOidcCredentials {
  roleArn: string
  webIdentityToken: string
}

export interface OpenClawGatewayCredentials {
  gatewayToken: string
  hooksToken?: string
}

export type DeploymentAccountCredentials =
  | UsernamePasswordCredentials
  | SshKeyPairCredentials
  | TokenCredentials
  | AzureServicePrincipalCredentials
  | AmazonWebServicesCredentials
  | AmazonWebServicesRoleCredentials
  | ClientCertificateCredentials
  | AzureOidcCredentials
  | GoogleCloudCredentials
  | AmazonWebServicesOidcCredentials
  | OpenClawGatewayCredentials

export interface CreateDeploymentAccountCommand {
  spaceId: number
  name: string
  accountType: number
  credentials: DeploymentAccountCredentials | null
  description?: string
  environmentIds?: number[]
}

/**
 * An account edit changes only what it sends: a missing name, accountType 0 / omitted or a missing environment list keeps
 * the stored value. A secret credential left out, null or "" also keeps its stored value; emptying one needs its field name
 * in clearCredentialFields.
 */
export interface UpdateDeploymentAccountCommand {
  id: number
  spaceId: number
  name?: string
  accountType?: number
  credentials?: Record<string, string>
  environmentIds?: number[]
  clearCredentialFields?: string[]
}

/** A draft test sends the whole account as it would be created. */
export interface TestDraftDeploymentAccountCommand {
  spaceId: number
  accountType: number
  credentials: DeploymentAccountCredentials | Record<string, string>
}

/** Unsaved edits to test against a saved account, applied as a save would apply them (omitted secrets come from the stored account). */
export interface TestSavedDeploymentAccountCommand {
  accountType?: number
  credentials?: Record<string, string>
  clearCredentialFields?: string[]
}

export interface AccountTargetTestResult {
  machineId: number
  machineName: string
  result: ConnectionTestResult
}

export interface DeleteDeploymentAccountCommand {
  spaceId: number
  id?: number
  ids?: number[]
}

export interface GetDeploymentAccountsRequest {
  pageIndex?: number
  pageSize?: number
  spaceId?: number
}

export interface GetDeploymentAccountsResponseData {
  count: number
  deploymentAccounts: DeploymentAccountDto[]
}

export function createDeploymentAccount(command: CreateDeploymentAccountCommand) {
  return apiV2.post<{ deploymentAccount: DeploymentAccountDto }>('/v2/deployment-accounts', command)
    .then((res) => res.deploymentAccount)
}

export function updateDeploymentAccount(command: UpdateDeploymentAccountCommand) {
  return apiV2.put<{ deploymentAccount: DeploymentAccountDto }>(`/v2/deployment-accounts/${command.id}`, command)
    .then((res) => res.deploymentAccount)
}

export function deleteDeploymentAccount(command: DeleteDeploymentAccountCommand) {
  const resolvedId = command.id ?? command.ids?.[0]
  if (resolvedId == null) {
    throw new Error('Delete deployment account requires an id')
  }

  // One canonical DELETE per id; ids the server did not find come back as failIds, as the legacy bulk delete answered.
  return deleteEach(command.ids ?? [resolvedId], (id) => `/v2/deployment-accounts/${id}`)
}

export async function getDeploymentAccounts(params?: GetDeploymentAccountsRequest, config?: RequestConfig): Promise<GetDeploymentAccountsResponseData> {
  const filters = params?.spaceId ? { spaceId: params.spaceId } : {}
  const page = await getPage<DeploymentAccountDto>('/v2/deployment-accounts', pageWindow(params?.pageIndex ?? 1, params?.pageSize ?? 1000), filters, config)

  return { count: page.totalCount, deploymentAccounts: page.items }
}

export function testDraftDeploymentAccount(command: TestDraftDeploymentAccountCommand) {
  return apiV2.post<ConnectionTestResult>('/v2/deployment-accounts/connection-tests', command, { timeout: CONNECTION_TEST_TIMEOUT_MS })
}

export function testDeploymentAccount(accountId: number, command: TestSavedDeploymentAccountCommand = {}) {
  return apiV2.post<ConnectionTestResult>(`/v2/deployment-accounts/${accountId}/connection-tests`, command, { timeout: CONNECTION_TEST_TIMEOUT_MS })
}

// No canonical route: testing an account through the targets that use it stays on the legacy route.
export function testDeploymentAccountTargets(accountId: number) {
  return post<AccountTargetTestResult[]>(`/deployment-accounts/${accountId}/test-targets`, {}, { timeout: CONNECTION_TEST_TIMEOUT_MS })
}
