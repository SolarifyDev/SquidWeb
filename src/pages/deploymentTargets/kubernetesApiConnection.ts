import { DeploymentAccountType } from 'pages/apis/deploymentAccount'
import { EndpointResourceType, KubernetesApiProviderType, type EndpointResourceReference, type KubernetesApiProxy } from 'pages/apis/machine'
import type { ApiFieldError } from 'utils/apiErrors'

// Field paths the Kubernetes API form shows under an input; any other server field error is listed above the buttons.
export const KUBERNETES_API_FORM_FIELDS = [
  'AuthenticationType', 'ProviderType', 'ResourceReferences', 'ClusterUrl', 'Namespace',
  'ProviderConfig.ClusterName', 'ProviderConfig.Region', 'ProviderConfig.ResourceGroup', 'ProviderConfig.Project', 'ProviderConfig.Zone',
  'ProviderConfig.AssumeRoleArn', 'ProviderConfig.AssumeRoleSessionDuration', 'ProviderConfig.AssumeRoleExternalId',
  'Proxy', 'Proxy.Host', 'Proxy.Port', 'Proxy.Username', 'Proxy.Password',
]

export type KubernetesApiAuthType =
  | 'usernamepassword'
  | 'token'
  | 'azureserviceprincipal'
  | 'azureoidc'
  | 'awsaccount'
  | 'awsoidc'
  | 'googlecloud'
  | 'certificate'
  | 'podserviceaccount'

export const KUBERNETES_API_AUTH_OPTIONS: { value: KubernetesApiAuthType; label: string }[] = [
  { value: 'usernamepassword', label: 'Username and password' },
  { value: 'token', label: 'Token' },
  { value: 'azureserviceprincipal', label: 'Azure Service Principal' },
  { value: 'azureoidc', label: 'Azure OIDC Account' },
  { value: 'awsaccount', label: 'AWS Account' },
  { value: 'awsoidc', label: 'AWS OIDC Account' },
  { value: 'googlecloud', label: 'Google Cloud Account' },
  { value: 'certificate', label: 'Client Certificate' },
  { value: 'podserviceaccount', label: 'Pod Service Account' },
]

/** The account types each authentication type accepts. */
export const ACCOUNT_TYPES_BY_AUTH: Partial<Record<KubernetesApiAuthType, number[]>> = {
  usernamepassword: [DeploymentAccountType.UsernamePassword],
  token: [DeploymentAccountType.Token],
  azureserviceprincipal: [DeploymentAccountType.AzureServicePrincipal],
  azureoidc: [DeploymentAccountType.AzureOidc],
  awsaccount: [DeploymentAccountType.AmazonWebServicesAccount, DeploymentAccountType.AmazonWebServicesRoleAccount],
  awsoidc: [DeploymentAccountType.AmazonWebServicesOidcAccount],
  googlecloud: [DeploymentAccountType.GoogleCloudAccount],
}

/** Everything that decides how Squid connects to a cluster through its API — shared by the add form and the edit form. */
export interface KubernetesApiConnectionState {
  authType?: KubernetesApiAuthType
  accountId?: string
  clientCertificateId?: string
  clusterUrl: string
  clusterCertificateId?: string
  skipTlsVerification: boolean
  namespace: string
  // AWS EKS
  eksClusterName: string
  awsRegion: string
  awsUseInstanceRole: boolean
  awsAssumeRole: boolean
  awsAssumeRoleArn: string
  awsAssumeRoleSessionDuration: string
  awsAssumeRoleExternalId: string
  // Azure AKS
  aksClusterName: string
  aksResourceGroup: string
  aksUseAdminCredentials: boolean
  // Google GKE
  gkeClusterName: string
  gkeProject: string
  gkeZone: string
  gkeRegion: string
  gkeUseClusterInternalIp: boolean
  // Proxy
  useProxy: boolean
  proxyHost: string
  proxyPort: string
  proxyUsername: string
  proxyPassword: string
  /** Set when editing a target whose stored proxy has a password: a blank password then keeps it. */
  proxyPasswordStored: boolean
  /** Set when editing a target that has a proxy, so turning the proxy off removes it. */
  proxyStored: boolean
}

export function emptyKubernetesApiConnection(): KubernetesApiConnectionState {
  return {
    clusterUrl: '',
    skipTlsVerification: true,
    namespace: '',
    eksClusterName: '',
    awsRegion: '',
    awsUseInstanceRole: false,
    awsAssumeRole: false,
    awsAssumeRoleArn: '',
    awsAssumeRoleSessionDuration: '',
    awsAssumeRoleExternalId: '',
    aksClusterName: '',
    aksResourceGroup: '',
    aksUseAdminCredentials: false,
    gkeClusterName: '',
    gkeProject: '',
    gkeZone: '',
    gkeRegion: '',
    gkeUseClusterInternalIp: false,
    useProxy: false,
    proxyHost: '',
    proxyPort: '',
    proxyUsername: '',
    proxyPassword: '',
    proxyPasswordStored: false,
    proxyStored: false,
  }
}

export function providerTypeFor(authType: KubernetesApiAuthType | undefined): KubernetesApiProviderType {
  if (authType === 'awsaccount' || authType === 'awsoidc') return KubernetesApiProviderType.AwsEks
  if (authType === 'azureserviceprincipal' || authType === 'azureoidc') return KubernetesApiProviderType.AzureAks
  if (authType === 'googlecloud') return KubernetesApiProviderType.GcpGke

  return KubernetesApiProviderType.None
}

/** AKS and GKE get the cluster address from the cloud CLI, so they take no Cluster URL or cluster certificate. */
export function needsClusterUrl(authType: KubernetesApiAuthType | undefined): boolean {
  const provider = providerTypeFor(authType)

  return provider !== KubernetesApiProviderType.AzureAks && provider !== KubernetesApiProviderType.GcpGke
}

/**
 * The AWS region in an EKS API server address (https://ABC.gr7.us-west-2.eks.amazonaws.com → us-west-2). The same pattern
 * as the server's (KubernetesApiAuthentication.AwsRegionFromClusterUrl), so the form never promises a region the server
 * will not read: https only, and nothing after the host.
 */
export function inferEksRegion(clusterUrl: string): string | null {
  const match = clusterUrl.trim().match(/^https:\/\/[^.]+(?:\.[^.]+)?\.([a-z0-9-]+)\.eks\.amazonaws\.com$/)

  return match ? match[1] : null
}

/** Switching authentication starts its account, certificate and provider settings over. */
export function changeAuthType(state: KubernetesApiConnectionState, authType: KubernetesApiAuthType): KubernetesApiConnectionState {
  const fresh = emptyKubernetesApiConnection()
  const keepsClusterUrl = needsClusterUrl(authType)

  return {
    ...fresh,
    authType,
    namespace: state.namespace,
    clusterUrl: keepsClusterUrl ? state.clusterUrl : '',
    clusterCertificateId: keepsClusterUrl ? state.clusterCertificateId : undefined,
    skipTlsVerification: keepsClusterUrl ? state.skipTlsVerification : false,
    useProxy: state.useProxy,
    proxyHost: state.proxyHost,
    proxyPort: state.proxyPort,
    proxyUsername: state.proxyUsername,
    proxyPassword: state.proxyPassword,
    proxyPasswordStored: state.proxyPasswordStored,
    proxyStored: state.proxyStored,
  }
}

/** Choosing a cluster certificate turns TLS verification back on; removing it skips verification, as before. */
export function changeClusterCertificate(state: KubernetesApiConnectionState, clusterCertificateId: string | undefined): KubernetesApiConnectionState {
  return { ...state, clusterCertificateId, skipTlsVerification: !clusterCertificateId }
}

export interface KubernetesApiConnectionPayload {
  clusterUrl?: string
  namespace: string
  skipTlsVerification: boolean
  providerType: KubernetesApiProviderType
  providerConfig?: string
  resourceReferences: EndpointResourceReference[]
  usePodServiceAccount: boolean
  proxy?: KubernetesApiProxy
}

function positiveId(value: string | undefined): number | null {
  const id = Number(value)

  return Number.isFinite(id) && id > 0 ? id : null
}

function readResourceReferences(state: KubernetesApiConnectionState, errors: ApiFieldError[]): EndpointResourceReference[] {
  const references: EndpointResourceReference[] = []
  const usesAccount = !!state.authType && !!ACCOUNT_TYPES_BY_AUTH[state.authType] && !(state.authType === 'awsaccount' && state.awsUseInstanceRole)

  if (usesAccount) {
    const accountId = positiveId(state.accountId)
    if (accountId) references.push({ type: EndpointResourceType.AuthenticationAccount, resourceId: accountId })
    else errors.push({ field: 'ResourceReferences', message: 'Select the account to authenticate with.' })
  }

  if (state.authType === 'certificate') {
    const certificateId = positiveId(state.clientCertificateId)
    if (certificateId) references.push({ type: EndpointResourceType.ClientCertificate, resourceId: certificateId })
    else errors.push({ field: 'ResourceReferences', message: 'Select the client certificate to authenticate with.' })
  }

  const clusterCertificateId = needsClusterUrl(state.authType) ? positiveId(state.clusterCertificateId) : null
  if (clusterCertificateId) references.push({ type: EndpointResourceType.ClusterCertificate, resourceId: clusterCertificateId })

  return references
}

function readEksConfig(state: KubernetesApiConnectionState, errors: ApiFieldError[]): Record<string, unknown> {
  const region = state.awsRegion.trim()
  const roleArn = state.awsAssumeRoleArn.trim()
  const duration = state.awsAssumeRoleSessionDuration.trim()
  const externalId = state.awsAssumeRoleExternalId.trim()

  if (!state.eksClusterName.trim()) errors.push({ field: 'ProviderConfig.ClusterName', message: 'Enter the EKS cluster name.' })
  if (!region && !inferEksRegion(state.clusterUrl)) errors.push({ field: 'ProviderConfig.Region', message: 'Enter the AWS region, or use the cluster\'s *.eks.amazonaws.com address as the Cluster URL so it can be read from there.' })
  if (state.awsAssumeRole && !roleArn) errors.push({ field: 'ProviderConfig.AssumeRoleArn', message: 'Enter the ARN of the role to assume.' })
  if (state.awsAssumeRole && duration && !/^\d+$/.test(duration)) errors.push({ field: 'ProviderConfig.AssumeRoleSessionDuration', message: 'The session duration is a number of seconds.' })

  return {
    clusterName: state.eksClusterName.trim(),
    region,
    useInstanceRole: state.authType === 'awsaccount' && state.awsUseInstanceRole,
    ...(state.awsAssumeRole && roleArn ? { assumeRoleArn: roleArn } : {}),
    ...(state.awsAssumeRole && roleArn && duration ? { assumeRoleSessionDuration: duration } : {}),
    ...(state.awsAssumeRole && roleArn && externalId ? { assumeRoleExternalId: externalId } : {}),
  }
}

function readAksConfig(state: KubernetesApiConnectionState, errors: ApiFieldError[]): Record<string, unknown> {
  if (!state.aksClusterName.trim()) errors.push({ field: 'ProviderConfig.ClusterName', message: 'Enter the AKS cluster name.' })
  if (!state.aksResourceGroup.trim()) errors.push({ field: 'ProviderConfig.ResourceGroup', message: 'Enter the AKS resource group.' })

  return { clusterName: state.aksClusterName.trim(), resourceGroup: state.aksResourceGroup.trim(), useAdminCredentials: state.aksUseAdminCredentials }
}

function readGkeConfig(state: KubernetesApiConnectionState, errors: ApiFieldError[]): Record<string, unknown> {
  const zone = state.gkeZone.trim()
  const region = state.gkeRegion.trim()

  if (!state.gkeClusterName.trim()) errors.push({ field: 'ProviderConfig.ClusterName', message: 'Enter the GKE cluster name.' })
  if (!state.gkeProject.trim()) errors.push({ field: 'ProviderConfig.Project', message: 'Enter the Google Cloud project.' })
  if (!zone && !region) errors.push({ field: 'ProviderConfig.Zone', message: 'Enter the cluster\'s zone (zonal cluster) or region (regional cluster).' })

  // The server reads this flag as the text "True" / "False", not a JSON boolean.
  return {
    clusterName: state.gkeClusterName.trim(),
    project: state.gkeProject.trim(),
    ...(zone ? { zone } : {}),
    ...(region ? { region } : {}),
    useClusterInternalIp: state.gkeUseClusterInternalIp ? 'True' : 'False',
  }
}

function readProviderConfig(state: KubernetesApiConnectionState, errors: ApiFieldError[]): string | undefined {
  const provider = providerTypeFor(state.authType)

  if (provider === KubernetesApiProviderType.AwsEks) return JSON.stringify(readEksConfig(state, errors))
  if (provider === KubernetesApiProviderType.AzureAks) return JSON.stringify(readAksConfig(state, errors))
  if (provider === KubernetesApiProviderType.GcpGke) return JSON.stringify(readGkeConfig(state, errors))

  return undefined
}

function readProxy(state: KubernetesApiConnectionState, errors: ApiFieldError[]): KubernetesApiProxy | undefined {
  // An empty host removes a stored proxy.
  if (!state.useProxy) return state.proxyStored ? { host: '' } : undefined

  const host = state.proxyHost.trim()
  const port = state.proxyPort.trim()
  const portNumber = Number(port)

  if (!host) errors.push({ field: 'Proxy.Host', message: 'Enter the proxy host.' })
  if (!/^\d+$/.test(port) || portNumber < 1 || portNumber > 65535) errors.push({ field: 'Proxy.Port', message: 'Enter the proxy port, a number from 1 to 65535.' })

  // Sent as text: the server binds a number from a string, and a blank password keeps the stored one.
  return { host, port, username: state.proxyUsername.trim(), password: state.proxyPassword }
}

/** The connection part of a register / update / test-connection body, or the reasons it cannot be sent yet. */
export function buildKubernetesApiConnection(state: KubernetesApiConnectionState): { payload: KubernetesApiConnectionPayload; errors: ApiFieldError[] } {
  const errors: ApiFieldError[] = []

  if (!state.authType) errors.push({ field: 'AuthenticationType', message: 'Select how Squid authenticates to the cluster.' })

  const withUrl = needsClusterUrl(state.authType)
  const clusterUrl = state.clusterUrl.trim()

  if (withUrl && !clusterUrl) errors.push({ field: 'ClusterUrl', message: 'Enter the Kubernetes cluster URL.' })
  else if (withUrl && !/^https?:\/\/\S+$/i.test(clusterUrl)) errors.push({ field: 'ClusterUrl', message: 'The cluster URL must be an absolute URL, e.g. https://kubernetes.example.com.' })

  const payload: KubernetesApiConnectionPayload = {
    ...(withUrl ? { clusterUrl } : {}),
    namespace: state.namespace.trim() || 'default',
    skipTlsVerification: withUrl ? state.skipTlsVerification : false,
    providerType: providerTypeFor(state.authType),
    providerConfig: readProviderConfig(state, errors),
    resourceReferences: readResourceReferences(state, errors),
    usePodServiceAccount: state.authType === 'podserviceaccount',
  }

  const proxy = readProxy(state, errors)

  return { payload: proxy ? { ...payload, proxy } : payload, errors }
}

// ── Reading a saved endpoint ─────────────────────────────────────────────────

function pick(source: Record<string, unknown> | null | undefined, key: string): unknown {
  if (!source) return undefined
  const match = Object.keys(source).find((candidate) => candidate.toLowerCase() === key.toLowerCase())

  return match == null ? undefined : source[match]
}

function text(value: unknown): string {
  return value == null ? '' : String(value)
}

function truthy(value: unknown): boolean {
  return value === true || text(value).toLowerCase() === 'true'
}

function asObject(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'string') {
    try {
      return asObject(JSON.parse(value))
    } catch {
      return null
    }
  }

  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

const PROVIDER_NAMES: Record<string, KubernetesApiProviderType> = { awseks: KubernetesApiProviderType.AwsEks, azureaks: KubernetesApiProviderType.AzureAks, gcpgke: KubernetesApiProviderType.GcpGke }

function readProviderType(value: unknown): KubernetesApiProviderType {
  if (typeof value === 'number') return value as KubernetesApiProviderType

  const name = text(value).toLowerCase()
  const parsed = Number(name)

  return PROVIDER_NAMES[name] ?? (name && Number.isFinite(parsed) ? parsed as KubernetesApiProviderType : KubernetesApiProviderType.None)
}

/** The resource references of a saved endpoint, read case-insensitively. */
export function readEndpointReferences(endpoint: Record<string, unknown> | null): EndpointResourceReference[] {
  const list = pick(endpoint, 'ResourceReferences')

  if (!Array.isArray(list)) return []

  return list
    .map((item) => ({ type: Number(pick(asObject(item), 'Type')), resourceId: Number(pick(asObject(item), 'ResourceId')) }))
    .filter((reference) => Number.isFinite(reference.type) && Number.isFinite(reference.resourceId))
}

function authTypeForAccount(accountType: number | undefined, provider: KubernetesApiProviderType): KubernetesApiAuthType | undefined {
  const match = (Object.entries(ACCOUNT_TYPES_BY_AUTH) as [KubernetesApiAuthType, number[]][]).filter(([, types]) => accountType != null && types.includes(accountType))

  // Azure Service Principal and Azure OIDC accounts both reach AKS; prefer the one whose provider matches the endpoint.
  return match.find(([authType]) => providerTypeFor(authType) === provider)?.[0] ?? match[0]?.[0]
}

export interface SavedKubernetesApiEndpoint {
  state: KubernetesApiConnectionState
  providerType: KubernetesApiProviderType
  providerConfig: Record<string, unknown>
}

/** The edit state of a saved KubernetesApi endpoint (its JSON is PascalCase, its provider config usually camelCase). */
export function readKubernetesApiEndpoint(endpointJson: string, accountTypeById: (id: number) => number | undefined): SavedKubernetesApiEndpoint {
  const endpoint = asObject(endpointJson)
  const providerType = readProviderType(pick(endpoint, 'ProviderType'))
  const config = asObject(pick(endpoint, 'ProviderConfig')) ?? {}
  const proxy = asObject(pick(endpoint, 'Proxy'))
  const references = readEndpointReferences(endpoint)
  const accountRef = references.find((reference) => reference.type === EndpointResourceType.AuthenticationAccount)
  const clientCertRef = references.find((reference) => reference.type === EndpointResourceType.ClientCertificate)
  const clusterCertRef = references.find((reference) => reference.type === EndpointResourceType.ClusterCertificate)

  let authType: KubernetesApiAuthType | undefined
  if (truthy(pick(endpoint, 'UsePodServiceAccount'))) authType = 'podserviceaccount'
  else if (clientCertRef) authType = 'certificate'
  else if (accountRef) authType = authTypeForAccount(accountTypeById(accountRef.resourceId), providerType)
  else if (providerType === KubernetesApiProviderType.AwsEks) authType = 'awsaccount'

  const assumeRoleArn = text(pick(config, 'assumeRoleArn'))
  const isEks = providerType === KubernetesApiProviderType.AwsEks
  const isAks = providerType === KubernetesApiProviderType.AzureAks
  const isGke = providerType === KubernetesApiProviderType.GcpGke
  const proxyHost = text(pick(proxy, 'Host'))

  const state: KubernetesApiConnectionState = {
    ...emptyKubernetesApiConnection(),
    authType,
    accountId: accountRef ? String(accountRef.resourceId) : undefined,
    clientCertificateId: clientCertRef ? String(clientCertRef.resourceId) : undefined,
    clusterUrl: text(pick(endpoint, 'ClusterUrl')),
    clusterCertificateId: clusterCertRef ? String(clusterCertRef.resourceId) : undefined,
    skipTlsVerification: truthy(pick(endpoint, 'SkipTlsVerification')),
    namespace: text(pick(endpoint, 'Namespace')),
    eksClusterName: isEks ? text(pick(config, 'clusterName')) : '',
    awsRegion: isEks ? text(pick(config, 'region')) : '',
    awsUseInstanceRole: isEks && truthy(pick(config, 'useInstanceRole')),
    awsAssumeRole: isEks && !!assumeRoleArn,
    awsAssumeRoleArn: assumeRoleArn,
    awsAssumeRoleSessionDuration: text(pick(config, 'assumeRoleSessionDuration')),
    awsAssumeRoleExternalId: text(pick(config, 'assumeRoleExternalId')),
    aksClusterName: isAks ? text(pick(config, 'clusterName')) : '',
    aksResourceGroup: isAks ? text(pick(config, 'resourceGroup')) : '',
    aksUseAdminCredentials: isAks && truthy(pick(config, 'useAdminCredentials')),
    gkeClusterName: isGke ? text(pick(config, 'clusterName')) : '',
    gkeProject: isGke ? text(pick(config, 'project')) : '',
    gkeZone: isGke ? text(pick(config, 'zone')) : '',
    gkeRegion: isGke ? text(pick(config, 'region')) : '',
    gkeUseClusterInternalIp: isGke && truthy(pick(config, 'useClusterInternalIp')),
    useProxy: !!proxyHost,
    proxyHost,
    proxyPort: text(pick(proxy, 'Port')),
    proxyUsername: text(pick(proxy, 'Username')),
    proxyPassword: '',
    proxyPasswordStored: !!text(pick(proxy, 'Password')),
    proxyStored: !!proxyHost,
  }

  return { state, providerType, providerConfig: config }
}
