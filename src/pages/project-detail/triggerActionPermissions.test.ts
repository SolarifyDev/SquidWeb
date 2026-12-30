import { describe, expect, it } from 'vitest'
import { missingTriggerActionPermissions, triggerActionPermissions } from './projectTriggerUi'

describe('trigger action permissions', () => {
  it('requires ReleaseCreate and FeedView to create a release from an external feed', () => {
    expect(triggerActionPermissions('CreateRelease')).toEqual(['ReleaseCreate', 'FeedView'])
    expect(triggerActionPermissions('CreateRelease', 'ExternalFeed')).toEqual(['ReleaseCreate', 'FeedView'])
  })

  it('requires only ReleaseCreate for Git repository triggers', () => {
    expect(triggerActionPermissions('CreateRelease', 'GitRepository')).toEqual(['ReleaseCreate'])
    const canCreateReleaseOnly = (permission: string) => permission === 'ReleaseCreate'
    expect(missingTriggerActionPermissions(canCreateReleaseOnly, 'CreateRelease', 'GitRepository')).toEqual([])
  })

  it('requires DeploymentCreate for deployment actions', () => {
    for (const action of ['AutoDeploy', 'DeployLatestRelease', 'DeployLatestReleaseToEnvironment']) {
      expect(triggerActionPermissions(action)).toEqual(['DeploymentCreate'])
    }
  })

  it('requires release creation only for schedules creating a new release', () => {
    const canDeploy = (permission: string) => permission === 'DeploymentCreate'
    expect(missingTriggerActionPermissions(canDeploy, 'DeployNewRelease')).toEqual(['ReleaseCreate'])
    expect(missingTriggerActionPermissions(canDeploy, 'DeployLatestRelease')).toEqual([])
  })

  it('reports only the permissions the user is missing', () => {
    const granted = new Set(['ProjectEdit', 'ReleaseCreate'])

    expect(missingTriggerActionPermissions((permission) => granted.has(permission), 'CreateRelease')).toEqual(['FeedView'])
  })

  it('needs nothing extra for an unknown action type', () => {
    expect(triggerActionPermissions('SomethingElse')).toEqual([])
    expect(missingTriggerActionPermissions(() => false, 'SomethingElse')).toEqual([])
  })
})
