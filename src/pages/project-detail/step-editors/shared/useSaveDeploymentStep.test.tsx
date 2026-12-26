import { createRef } from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDeploymentStep, updateDeploymentStep, type DeploymentStepDto } from 'pages/apis/deploymentProcess'
import { ApiError } from 'utils/request'
import { HelmChartUpgradeEditor } from '../helm-chart/HelmChartUpgradeEditor'
import { RunbookProcessContextProvider } from './RunbookProcessContext'
import type { StepEditorHandle } from './StepEditorTypes'
import { useSaveDeploymentStep } from './useSaveDeploymentStep'

vi.mock('pages/apis/deploymentProcess', () => ({
  createDeploymentStep: vi.fn(),
  getTargetRoles: () => [],
  updateDeploymentStep: vi.fn(),
}))
vi.mock('pages/apis/environment', () => ({
  getEnvironments: async () => ({ environments: [] }),
}))
vi.mock('pages/apis/channel', () => ({
  getChannels: async () => ({ channels: [] }),
}))
vi.mock('pages/apis/externalFeed', () => ({
  getExternalFeeds: async () => ({ externalFeeds: [] }),
  searchExternalFeedPackages: async () => ({ packages: [] }),
}))
vi.mock('./TargetTagSelect', () => ({
  TargetTagSelect: () => null,
}))

const STEP: DeploymentStepDto = {
  id: 14,
  processId: 9,
  stepOrder: 1,
  name: 'Upgrade chart',
  stepType: 'Action',
  condition: 'Success',
  startTrigger: 'StartAfterPrevious',
  packageRequirement: 'LetSquidDecide',
  isDisabled: false,
  isRequired: false,
  createdAt: '',
  properties: [],
  actions: [{
    id: 24,
    stepId: 14,
    actionOrder: 1,
    name: 'Upgrade chart',
    actionType: 'Squid.HelmChartUpgrade',
    workerPoolId: null,
    isDisabled: false,
    isRequired: false,
    canBeUsedForProjectVersioning: false,
    createdAt: '',
    properties: [],
    environments: [],
    excludedEnvironments: [],
    channels: [],
  }],
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function HookHarness({
  step,
  onSave,
  onPermissionDenied,
  onReady,
}: {
  step?: DeploymentStepDto | null
  onSave: (saved: DeploymentStepDto) => void
  onPermissionDenied?: (message: string) => void
  onReady: (saveStep: (next: DeploymentStepDto) => Promise<boolean>) => void
}) {
  const saveStep = useSaveDeploymentStep({ processId: 9, projectId: 7, step, onSave, onPermissionDenied })
  onReady(saveStep)
  return null
}

describe('useSaveDeploymentStep', () => {
  it('forwards runbookId and spaceId from RunbookProcessContext for both create and update', async () => {
    const onSave = vi.fn()
    vi.mocked(createDeploymentStep).mockResolvedValue(STEP)
    vi.mocked(updateDeploymentStep).mockResolvedValue(STEP)

    let saveNew!: (next: DeploymentStepDto) => Promise<boolean>
    const first = render(
      <RunbookProcessContextProvider value={{ runbookId: 5, projectId: 7, processId: 9, runbookName: 'Backup', spaceId: 2 }}>
        <HookHarness step={null} onSave={onSave} onReady={(fn) => { saveNew = fn }} />
      </RunbookProcessContextProvider>,
    )
    let created = false
    await act(async () => {
      created = await saveNew(STEP)
    })
    expect(created).toBe(true)
    expect(createDeploymentStep).toHaveBeenCalledWith({ processId: 9, projectId: 7, runbookId: 5, spaceId: 2, step: STEP })
    first.unmount()

    let saveExisting!: (next: DeploymentStepDto) => Promise<boolean>
    render(
      <RunbookProcessContextProvider value={{ runbookId: 5, projectId: 7, processId: 9, runbookName: 'Backup', spaceId: 2 }}>
        <HookHarness step={STEP} onSave={onSave} onReady={(fn) => { saveExisting = fn }} />
      </RunbookProcessContextProvider>,
    )
    let updated = false
    await act(async () => {
      updated = await saveExisting(STEP)
    })
    expect(updated).toBe(true)
    expect(updateDeploymentStep).toHaveBeenCalledWith({ id: 14, projectId: 7, runbookId: 5, spaceId: 2, step: STEP })
    expect(onSave).toHaveBeenCalledTimes(2)
  })

  it('updates ordinary deployment steps without Runbook or space scope', async () => {
    const onSave = vi.fn()
    vi.mocked(updateDeploymentStep).mockResolvedValue(STEP)
    let saveStep!: (next: DeploymentStepDto) => Promise<boolean>
    render(<HookHarness step={STEP} onSave={onSave} onReady={(fn) => { saveStep = fn }} />)

    await act(async () => { await saveStep(STEP) })
    expect(updateDeploymentStep).toHaveBeenCalledWith({ id: 14, projectId: 7, runbookId: undefined, step: STEP })
    expect(vi.mocked(updateDeploymentStep).mock.calls[0][0]).not.toHaveProperty('spaceId')
    expect(onSave).toHaveBeenCalledWith(STEP)
  })

  it('omits runbookId outside RunbookProcessContext and notifies onPermissionDenied on 403', async () => {
    const onSave = vi.fn()
    const onPermissionDenied = vi.fn()
    vi.mocked(createDeploymentStep).mockRejectedValueOnce(new ApiError('RunbookEdit required', 403, 403))

    let saveStep!: (next: DeploymentStepDto) => Promise<boolean>
    render(<HookHarness step={null} onSave={onSave} onPermissionDenied={onPermissionDenied} onReady={(fn) => { saveStep = fn }} />)

    let saved = true
    await act(async () => {
      saved = await saveStep(STEP)
    })
    expect(saved).toBe(false)
    expect(createDeploymentStep).toHaveBeenCalledWith({ processId: 9, projectId: 7, runbookId: undefined, step: STEP })
    expect(onPermissionDenied).toHaveBeenCalledWith('RunbookEdit required')
    expect(onSave).not.toHaveBeenCalled()
  })

  it('sends runbookId when HelmChartUpgradeEditor saves inside a Runbook context', async () => {
    const editor = createRef<StepEditorHandle>()
    const onSave = vi.fn()
    vi.mocked(createDeploymentStep).mockImplementation(async ({ step }) => step)

    await act(async () => {
      render(
        <RunbookProcessContextProvider value={{ runbookId: 5, projectId: 7, processId: 9, runbookName: 'Backup', spaceId: 2 }}>
          <HelmChartUpgradeEditor ref={editor} step={null} processId={9} projectId={7} spaceId="Spaces-2" stepIndex={null} onSave={onSave} />
        </RunbookProcessContextProvider>,
      )
    })

    await act(async () => editor.current?.save())

    expect(createDeploymentStep).toHaveBeenCalledWith(expect.objectContaining({
      processId: 9,
      projectId: 7,
      runbookId: 5,
      spaceId: 2,
    }))
    expect(onSave).toHaveBeenCalledOnce()
  })
})
