import { describe, expect, it } from 'vitest'
import { applyContextToMessage, humanizeSlug, parsePageContext } from './pageContext'

const SPACE = { id: 1, slug: 'Spaces-1', name: 'Default' }

describe('humanizeSlug', () => {
  it.each([
    ['web-shop', 'Web Shop'],
    ['billing_api', 'Billing Api'],
    ['my-service-2', 'My Service 2'],
    ['Web Shop', 'Web Shop'],
  ])('formats %s as %s', (input, expected) => {
    expect(humanizeSlug(input)).toBe(expected)
  })
})

describe('parsePageContext', () => {
  it('recognizesAProjectPage', () => {
    const ctx = parsePageContext('/Spaces-1/projects/web-shop/deployments', '', SPACE)

    expect(ctx).toMatchObject({
      kind: 'project',
      projectSlug: 'web-shop',
      projectName: 'Web Shop',
      chipLabel: 'Web Shop',
      chipKindLabel: 'Project',
    })
  })

  it('recognizesAReleasePage', () => {
    const ctx = parsePageContext('/Spaces-1/projects/web-shop/releases/1.1.0', '', SPACE)

    expect(ctx).toMatchObject({
      kind: 'release',
      projectSlug: 'web-shop',
      projectName: 'Web Shop',
      releaseVersion: '1.1.0',
      chipLabel: 'Web Shop · 1.1.0',
      chipKindLabel: 'Release',
    })
  })

  it('recognizesADeploymentDetailPageWithOptionalTaskQuery', () => {
    const ctx = parsePageContext('/Spaces-1/projects/web-shop/releases/1.1.0/deployments/42', '?taskId=99', SPACE)

    expect(ctx).toMatchObject({
      kind: 'deployment',
      projectSlug: 'web-shop',
      projectName: 'Web Shop',
      releaseVersion: '1.1.0',
      deploymentId: '42',
      taskId: '99',
      chipLabel: 'Web Shop · 1.1.0 · #42',
      chipKindLabel: 'Deployment',
    })
  })

  it('recognizesEnvironmentsTargetsAndTasksPages', () => {
    expect(parsePageContext('/Spaces-1/environments', '', SPACE)).toMatchObject({ kind: 'environments', chipLabel: 'Environments' })
    expect(parsePageContext('/Spaces-1/deployment/targets', '', SPACE)).toMatchObject({ kind: 'targets', chipLabel: 'Deployment targets' })
    expect(parsePageContext('/Spaces-1/deployment/targets/7/settings', '', SPACE)).toMatchObject({ kind: 'target', targetId: '7', chipLabel: 'Target #7' })
    expect(parsePageContext('/tasks', '', SPACE)).toMatchObject({ kind: 'tasks', chipLabel: 'Tasks' })
    expect(parsePageContext('/Spaces-1/projects/web-shop/tasks', '', SPACE)).toMatchObject({ kind: 'project-tasks', projectName: 'Web Shop', chipLabel: 'Web Shop · Tasks' })
  })

  it('doesNotAttachAChipOnGenericOrImportRoutes', () => {
    expect(parsePageContext('/', '', SPACE)).toMatchObject({ kind: 'space', chipLabel: null })
    expect(parsePageContext('/Spaces-1/projects', '', SPACE)).toMatchObject({ kind: 'projects', chipLabel: null })
    expect(parsePageContext('/Spaces-1/projects/import', '', SPACE)).toMatchObject({ kind: 'space', chipLabel: null })
  })
})

describe('applyContextToMessage', () => {
  it('prependsAnHonestVisibleContextPrefixWhenActive', () => {
    const ctx = parsePageContext('/Spaces-1/projects/web-shop/deployments', '', SPACE)

    expect(applyContextToMessage('What is deployed right now?', ctx)).toBe('[Context: Project "Web Shop"] What is deployed right now?')
  })

  it('includesReleaseAndDeploymentInTheVisiblePrefix', () => {
    const release = parsePageContext('/Spaces-1/projects/web-shop/releases/1.1.0', '', SPACE)
    const deployment = parsePageContext('/Spaces-1/projects/web-shop/releases/1.1.0/deployments/42', '?taskId=99', SPACE)

    expect(applyContextToMessage('Deploy this to Development', release)).toBe('[Context: Project "Web Shop", Release "1.1.0"] Deploy this to Development')
    expect(applyContextToMessage('Show the log', deployment)).toBe('[Context: Project "Web Shop", Release "1.1.0", Deployment #42, Task #99] Show the log')
  })

  it('avoidsDuplicatingContextWhenTheMessageAlreadyNamesIt', () => {
    const project = parsePageContext('/Spaces-1/projects/web-shop/deployments', '', SPACE)
    const release = parsePageContext('/Spaces-1/projects/web-shop/releases/1.1.0', '', SPACE)

    expect(applyContextToMessage('Deploy Web Shop 1.1.0 to Development', project)).toBe('Deploy Web Shop 1.1.0 to Development')
    expect(applyContextToMessage('Deploy Web Shop 1.1.0 to Development', release)).toBe('Deploy Web Shop 1.1.0 to Development')
    expect(applyContextToMessage('Where is Web Shop deployed?', release)).toBe('[Context: Project "Web Shop", Release "1.1.0"] Where is Web Shop deployed?')
  })

  it('leavesMessageUntouchedWhenContextHasNoPrefixOrIsNull', () => {
    const generic = parsePageContext('/', '', SPACE)

    expect(applyContextToMessage('hi', generic)).toBe('hi')
    expect(applyContextToMessage('hi', null)).toBe('hi')
  })
})
