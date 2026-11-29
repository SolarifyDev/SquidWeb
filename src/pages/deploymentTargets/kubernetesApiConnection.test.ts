import { describe, expect, it } from 'vitest'
import { DeploymentAccountType } from 'pages/apis/deploymentAccount'
import { EndpointResourceType, KubernetesApiProviderType } from 'pages/apis/machine'
import { buildKubernetesApiConnection, changeAuthType, emptyKubernetesApiConnection, inferEksRegion, readKubernetesApiEndpoint, type KubernetesApiConnectionState } from './kubernetesApiConnection'

const state = (patch: Partial<KubernetesApiConnectionState>): KubernetesApiConnectionState => ({ ...emptyKubernetesApiConnection(), ...patch })
const config = (patch: Partial<KubernetesApiConnectionState>) => JSON.parse(buildKubernetesApiConnection(state(patch)).payload.providerConfig ?? 'null')
const fields = (patch: Partial<KubernetesApiConnectionState>) => buildKubernetesApiConnection(state(patch)).errors.map((e) => e.field)

describe('building the Kubernetes API connection', () => {
  it('podServiceAccount_SendsTheFlag_AndNoAccount', () => {
    const { payload, errors } = buildKubernetesApiConnection(state({ authType: 'podserviceaccount', clusterUrl: 'https://10.0.0.1' }))

    expect(errors).toEqual([])
    expect(payload.usePodServiceAccount).toBe(true)
    expect(payload.resourceReferences).toEqual([])
  })

  it('otherAuthTypes_DoNotSendThePodServiceAccountFlag', () => {
    expect(buildKubernetesApiConnection(state({ authType: 'token', accountId: '4', clusterUrl: 'https://k' })).payload.usePodServiceAccount).toBe(false)
  })

  it('aks_SendsNoClusterUrl_AndDoesNotRequireOne', () => {
    const { payload, errors } = buildKubernetesApiConnection(state({ authType: 'azureserviceprincipal', accountId: '3', aksClusterName: 'aks1', aksResourceGroup: 'rg', clusterUrl: 'https://left-over' }))

    expect(errors).toEqual([])
    expect('clusterUrl' in payload).toBe(false)
    expect(payload.providerType).toBe(KubernetesApiProviderType.AzureAks)
    expect(JSON.parse(payload.providerConfig!)).toEqual({ clusterName: 'aks1', resourceGroup: 'rg', useAdminCredentials: false })
  })

  it('azureOidc_SendsTheAksProviderConfig', () => {
    expect(config({ authType: 'azureoidc', accountId: '9', aksClusterName: 'aks2', aksResourceGroup: 'rg2', aksUseAdminCredentials: true })).toEqual({ clusterName: 'aks2', resourceGroup: 'rg2', useAdminCredentials: true })
  })

  it('gke_SendsItsProviderConfig_WithTheInternalIpFlagAsText', () => {
    const { payload, errors } = buildKubernetesApiConnection(state({ authType: 'googlecloud', accountId: '10', gkeClusterName: 'gke1', gkeProject: 'proj', gkeZone: 'us-central1-a', gkeUseClusterInternalIp: true }))

    expect(errors).toEqual([])
    expect(payload.providerType).toBe(KubernetesApiProviderType.GcpGke)
    expect('clusterUrl' in payload).toBe(false)
    expect(JSON.parse(payload.providerConfig!)).toEqual({ clusterName: 'gke1', project: 'proj', zone: 'us-central1-a', useClusterInternalIp: 'True' })
  })

  it('gke_NeedsAZoneOrARegion', () => {
    expect(fields({ authType: 'googlecloud', accountId: '10', gkeClusterName: 'gke1', gkeProject: 'proj' })).toEqual(['ProviderConfig.Zone'])
  })

  it('awsOidc_SendsTheEksProviderConfig', () => {
    expect(config({ authType: 'awsoidc', accountId: '11', clusterUrl: 'https://k', eksClusterName: 'eks1', awsRegion: 'eu-west-1' })).toEqual({ clusterName: 'eks1', region: 'eu-west-1', useInstanceRole: false })
  })

  it('eksRegion_IsOptionalForAnEksEndpoint_AndRequiredOtherwise', () => {
    const base = { authType: 'awsaccount' as const, accountId: '6', eksClusterName: 'eks1' }

    expect(fields({ ...base, clusterUrl: 'https://ABCD.gr7.us-west-2.eks.amazonaws.com' })).toEqual([])
    expect(fields({ ...base, clusterUrl: 'https://k8s.internal' })).toEqual(['ProviderConfig.Region'])
  })

  it('inferEksRegion_ReadsTheRegionFromTheHost', () => {
    expect(inferEksRegion('https://ABCD.gr7.us-west-2.eks.amazonaws.com')).toBe('us-west-2')
    expect(inferEksRegion('https://x.us-gov-west-1.eks.amazonaws.com')).toBe('us-gov-west-1')
    expect(inferEksRegion('https://x.yl4.us-gov-west-1.eks.amazonaws.com:443/')).toBeNull()
    expect(inferEksRegion('http://x.yl4.us-west-2.eks.amazonaws.com')).toBeNull()
    expect(inferEksRegion('https://example.com')).toBeNull()
  })

  it('awsInstanceRole_NeedsNoAccount', () => {
    const { payload, errors } = buildKubernetesApiConnection(state({ authType: 'awsaccount', awsUseInstanceRole: true, clusterUrl: 'https://k', eksClusterName: 'e', awsRegion: 'us-east-1' }))

    expect(errors).toEqual([])
    expect(payload.resourceReferences).toEqual([])
  })

  it('accountAuth_WithoutAnAccount_IsAResourceReferencesError', () => {
    expect(fields({ authType: 'token', clusterUrl: 'https://k' })).toEqual(['ResourceReferences'])
  })

  it('aProxy_IsSentWithItsPortAsText_AndAnInvalidPortIsRejected', () => {
    expect(buildKubernetesApiConnection(state({ authType: 'podserviceaccount', clusterUrl: 'https://k', useProxy: true, proxyHost: 'proxy', proxyPort: '3128' })).payload.proxy).toEqual({ host: 'proxy', port: '3128', username: '', password: '' })
    expect(fields({ authType: 'podserviceaccount', clusterUrl: 'https://k', useProxy: true, proxyHost: 'proxy', proxyPort: '99999' })).toEqual(['Proxy.Port'])
  })

  it('turningOffAStoredProxy_SendsAnEmptyHostToRemoveIt', () => {
    expect(buildKubernetesApiConnection(state({ authType: 'podserviceaccount', clusterUrl: 'https://k', proxyStored: true })).payload.proxy).toEqual({ host: '' })
    expect(buildKubernetesApiConnection(state({ authType: 'podserviceaccount', clusterUrl: 'https://k' })).payload.proxy).toBeUndefined()
  })

  it('changingAuthType_ClearsTheAccountAndProviderSettings', () => {
    const next = changeAuthType(state({ authType: 'awsaccount', accountId: '6', eksClusterName: 'e', clusterUrl: 'https://k', namespace: 'apps' }), 'googlecloud')

    expect(next.accountId).toBeUndefined()
    expect(next).toMatchObject({ authType: 'googlecloud', eksClusterName: '', clusterUrl: '', namespace: 'apps' })
  })
})

describe('reading a saved endpoint', () => {
  it('readsEveryConnectionSetting', () => {
    const endpoint = JSON.stringify({
      CommunicationStyle: 'KubernetesApi', ClusterUrl: 'https://k', Namespace: 'apps', SkipTlsVerification: 'False', UsePodServiceAccount: false,
      ProviderType: 1, ProviderConfig: JSON.stringify({ clusterName: 'eks1', region: 'us-east-1', useInstanceRole: false, assumeRoleArn: 'arn:role' }),
      Proxy: { Host: 'proxy', Port: '3128', Username: 'u', Password: '********' },
      ResourceReferences: [{ Type: EndpointResourceType.AuthenticationAccount, ResourceId: 6 }, { Type: EndpointResourceType.ClusterCertificate, ResourceId: 2 }],
    })

    const { state: saved, providerType } = readKubernetesApiEndpoint(endpoint, (id) => (id === 6 ? DeploymentAccountType.AmazonWebServicesAccount : undefined))

    expect(providerType).toBe(KubernetesApiProviderType.AwsEks)
    expect(saved).toMatchObject({
      authType: 'awsaccount', accountId: '6', clusterCertificateId: '2', clusterUrl: 'https://k', namespace: 'apps', skipTlsVerification: false,
      eksClusterName: 'eks1', awsRegion: 'us-east-1', awsAssumeRole: true, awsAssumeRoleArn: 'arn:role',
      useProxy: true, proxyHost: 'proxy', proxyPort: '3128', proxyUsername: 'u', proxyPassword: '', proxyPasswordStored: true, proxyStored: true,
    })
  })

  it('readsAPodServiceAccountTarget_AndANamedProviderType', () => {
    expect(readKubernetesApiEndpoint(JSON.stringify({ UsePodServiceAccount: true }), () => undefined).state.authType).toBe('podserviceaccount')
    expect(readKubernetesApiEndpoint(JSON.stringify({ ProviderType: 'GcpGke', ResourceReferences: [{ Type: 1, ResourceId: 3 }] }), () => DeploymentAccountType.GoogleCloudAccount).state.authType).toBe('googlecloud')
  })
})
