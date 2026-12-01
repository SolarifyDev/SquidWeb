import { describe, expect, it } from 'vitest'
import { DeploymentAccountType } from 'pages/apis/deploymentAccount'
import { credentialFieldsFor } from './accountCredentials'
import { authMethodsFor, buildCreateCommand, canCreateType, createFormErrors, credentialRowSummary, emptyCreateForm, environmentSummary, readKeyFile, secretSummary, unmatchedAccountErrors, updateHasChanges } from './accountFormModel'

const field = (accountType: number, key: string) => credentialFieldsFor(accountType).find((item) => item.key === key)!

describe('account form model', () => {
  it.each([
    [DeploymentAccountType.AmazonWebServicesAccount, [DeploymentAccountType.AmazonWebServicesAccount, DeploymentAccountType.AmazonWebServicesOidcAccount]],
    [DeploymentAccountType.AzureServicePrincipal, [DeploymentAccountType.AzureServicePrincipal, DeploymentAccountType.AzureSubscription, DeploymentAccountType.AzureOidc]],
    [DeploymentAccountType.Token, []],
  ])('authMethodsFor(%s) offers the account types that page can save as', (pageType, expected) => {
    expect(authMethodsFor(pageType).map((method) => method.accountType)).toEqual(expected)
  })

  it.each([
    [DeploymentAccountType.Token, true],
    [DeploymentAccountType.OpenClawGateway, true],
    [DeploymentAccountType.AzureSubscription, false],
    [999, false],
  ])('canCreateType(%s) = %s', (accountType, expected) => {
    expect(canCreateType(accountType)).toBe(expected)
  })

  it.each([
    ['', {}, ['Name', 'Credentials.token']],
    ['ci', {}, ['Credentials.token']],
    ['ci', { token: '  ' }, ['Credentials.token']],
    ['ci', { token: 'abc' }, []],
  ])('createFormErrors(name=%j, %j) flags %j', (name, credentials, expected) => {
    const errors = createFormErrors({ ...emptyCreateForm(DeploymentAccountType.Token), name, credentials })

    expect(errors.map((error) => error.field)).toEqual(expected)
  })

  it('buildCreateCommand trims, drops blank credentials and an empty description', () => {
    const form = { ...emptyCreateForm(DeploymentAccountType.SshKeyPair), name: ' ssh ', description: '  ', credentials: { username: 'deploy', privateKeyFile: 'KEY', privateKeyPassphrase: '' }, environmentIds: [2] }

    expect(buildCreateCommand(form, 1)).toEqual({ spaceId: 1, name: 'ssh', accountType: DeploymentAccountType.SshKeyPair, credentials: { username: 'deploy', privateKeyFile: 'KEY' }, environmentIds: [2], description: undefined })
  })

  it.each([
    [{ id: 1, spaceId: 1 }, false],
    [{ id: 1, spaceId: 1, name: 'x' }, true],
    [{ id: 1, spaceId: 1, clearCredentialFields: ['token'] }, true],
  ])('updateHasChanges(%j) = %s', (command, expected) => {
    expect(updateHasChanges(command)).toBe(expected)
  })

  it('unmatchedAccountErrors keeps only errors no field shows', () => {
    const errors = [{ field: 'Name', message: 'a' }, { field: 'Credentials.token', message: 'b' }, { field: 'ClearCredentialFields', message: 'c' }]

    expect(unmatchedAccountErrors(DeploymentAccountType.Token, errors)).toEqual([{ field: 'ClearCredentialFields', message: 'c' }])
  })

  it.each([
    [{ typed: false, stored: false, cleared: false }, 'Not set'],
    [{ typed: false, stored: true, cleared: false }, 'Set (hidden)'],
    [{ typed: true, stored: false, cleared: false }, 'Set (hidden)'],
    [{ typed: true, stored: true, cleared: false }, 'Changed (hidden)'],
    [{ typed: false, stored: true, cleared: true }, 'Will be cleared when you save'],
  ])('secretSummary(%j) = %s', (state, expected) => {
    expect(secretSummary(state)).toBe(expected)
  })

  it.each([
    ['username', '', 'Not set'],
    ['username', 'deploy', 'deploy'],
    ['privateKeyFile', 'KEY', 'Set (hidden)'],
    ['privateKeyPassphrase', '', 'Not set (optional)'],
  ])('credentialRowSummary(%s, %j) = %s', (key, value, expected) => {
    expect(credentialRowSummary(field(DeploymentAccountType.SshKeyPair, key), value, { stored: false, cleared: false })).toBe(expected)
  })

  it.each([
    [[], 'Any environment (default)'],
    [[1, 2], 'Production, Staging'],
    [[9], 'Environment 9'],
  ])('environmentSummary(%j) = %s', (ids, expected) => {
    expect(environmentSummary(ids, new Map([[1, 'Production'], [2, 'Staging']]))).toBe(expected)
  })

  it.each([
    ['  ', {}, { error: 'The file is empty.' }],
    [' KEY \n', {}, { value: 'KEY' }],
    ['not json', { json: true }, { error: 'The file is not valid JSON. Upload the service account’s JSON key file.' }],
    ['{"type":"service_account"}', { json: true }, { value: '{"type":"service_account"}' }],
  ])('readKeyFile(%j, %j)', (text, upload, expected) => {
    expect(readKeyFile(text, upload)).toEqual(expected)
  })
})
