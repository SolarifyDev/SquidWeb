import { describe, expect, it } from 'vitest'
import { DeploymentAccountType } from 'pages/apis/deploymentAccount'
import { buildCredentialEdit, credentialSummaryRows, initialCredentialValues, missingRequiredFields } from './accountCredentials'

const ssh = { accountType: DeploymentAccountType.SshKeyPair, credentials: { username: 'deploy', privateKeyFileHasValue: true, passphraseHasValue: true } } as never

describe('account credential edits', () => {
  it('startsSecretsEmpty_AndPlainFieldsAsStored', () => {
    expect(initialCredentialValues(ssh)).toEqual({ username: 'deploy', privateKeyFile: '', privateKeyPassphrase: '' })
  })

  it('aBlankSecretIsNotSent_SoTheStoredOneIsKept', () => {
    const initial = initialCredentialValues(ssh)

    expect(buildCredentialEdit(DeploymentAccountType.SshKeyPair, initial, initial, new Set())).toEqual({})
  })

  it('aTypedSecretIsSent_AndOnlyChangedPlainFields', () => {
    const initial = initialCredentialValues(ssh)
    const edit = buildCredentialEdit(DeploymentAccountType.SshKeyPair, initial, { ...initial, username: 'ops', privateKeyFile: 'NEW KEY' }, new Set())

    expect(edit).toEqual({ credentials: { username: 'ops', privateKeyFile: 'NEW KEY' } })
  })

  it('aClearedSecretGoesToClearCredentialFields_AndIsNeverSentAsAValue', () => {
    const initial = initialCredentialValues(ssh)
    const edit = buildCredentialEdit(DeploymentAccountType.SshKeyPair, initial, { ...initial, privateKeyPassphrase: 'typed then cleared' }, new Set(['privateKeyPassphrase']))

    expect(edit).toEqual({ clearCredentialFields: ['privateKeyPassphrase'] })
  })

  it('aStoredRequiredSecretLeftBlankIsNotMissing_UnlessCleared', () => {
    const initial = initialCredentialValues(ssh)

    expect(missingRequiredFields(DeploymentAccountType.SshKeyPair, initial, new Set(), ssh)).toEqual([])
    expect(missingRequiredFields(DeploymentAccountType.SshKeyPair, initial, new Set(['privateKeyFile']), ssh).map((f) => f.key)).toEqual(['privateKeyFile'])
  })
})

describe('credential summaries', () => {
  it('awsRoleAccount_ShowsItsAccessKeyRoleAndExternalId', () => {
    const rows = credentialSummaryRows({ accountType: DeploymentAccountType.AmazonWebServicesRoleAccount, credentials: { accessKey: 'AKIA1', secretKeyHasValue: true, roleArn: 'arn:aws:iam::1:role/deploy', sessionDuration: '3600', externalIdHasValue: true } as never })

    expect(rows).toEqual([
      { label: 'Access Key', value: 'AKIA1', isSet: true },
      { label: 'Secret Key', value: 'Set (hidden)', isSet: true },
      { label: 'Role ARN', value: 'arn:aws:iam::1:role/deploy', isSet: true },
      { label: 'Session Duration (seconds)', value: '3600', isSet: true },
      { label: 'External ID', value: 'Set (hidden)', isSet: true },
    ])
  })

  it('awsOidcAccount_ShowsItsRole_NotAMissingAccessKey', () => {
    const rows = credentialSummaryRows({ accountType: DeploymentAccountType.AmazonWebServicesOidcAccount, credentials: { roleArn: 'arn:aws:iam::1:role/oidc', webIdentityTokenHasValue: false } as never })

    expect(rows).toEqual([
      { label: 'Role ARN', value: 'arn:aws:iam::1:role/oidc', isSet: true },
      { label: 'Web Identity Token', value: 'Not set', isSet: false },
    ])
  })
})
