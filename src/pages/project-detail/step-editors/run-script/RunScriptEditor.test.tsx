import { createRef } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DeploymentActionPropertyDto, DeploymentStepDto } from 'pages/apis/deploymentProcess'
import type { StepEditorHandle } from '../shared/StepEditorTypes'
import { RunScriptEditor } from './RunScriptEditor'

const createDeploymentStep = vi.fn()
const updateDeploymentStep = vi.fn()

vi.mock('pages/apis/deploymentProcess', async (importOriginal) => ({
  ...(await importOriginal<typeof import('pages/apis/deploymentProcess')>()),
  createDeploymentStep: (...args: unknown[]) => createDeploymentStep(...args),
  updateDeploymentStep: (...args: unknown[]) => updateDeploymentStep(...args),
}))
vi.mock('pages/apis/externalFeed', async (importOriginal) => ({
  ...(await importOriginal<typeof import('pages/apis/externalFeed')>()),
  getExternalFeeds: () => Promise.resolve({ count: 0, externalFeeds: [] }),
  searchExternalFeedPackages: () => Promise.resolve({ packages: [] }),
}))
vi.mock('pages/apis/channel', async (importOriginal) => ({
  ...(await importOriginal<typeof import('pages/apis/channel')>()),
  getChannels: () => Promise.resolve({ count: 0, channels: [] }),
}))
vi.mock('pages/apis/environment', async (importOriginal) => ({
  ...(await importOriginal<typeof import('pages/apis/environment')>()),
  getEnvironments: () => Promise.resolve({ count: 0, environments: [] }),
}))
vi.mock('../shared/TargetTagSelect', () => ({ TargetTagSelect: () => null }))

const propertiesOf = (properties: DeploymentActionPropertyDto[]) => (
  Object.fromEntries(properties.map((property) => [property.propertyName, property.propertyValue]))
)

const savedStepOf = (mock: ReturnType<typeof vi.fn>): DeploymentStepDto => {
  const [command] = mock.mock.calls[0] as [{ step: DeploymentStepDto }]
  return command.step
}

const inlineStep = {
  id: 4,
  processId: 11,
  stepOrder: 1,
  name: 'Run a Script',
  stepType: 'RunScript',
  condition: 'Success',
  startTrigger: 'StartAfterPrevious',
  packageRequirement: 'LetSquidDecide',
  isDisabled: false,
  isRequired: false,
  createdAt: '2026-01-01T00:00:00Z',
  properties: [
    { id: 0, stepId: 4, propertyName: 'Squid.Action.RunOnServer', propertyValue: 'true' },
  ],
  actions: [
    {
      id: 7,
      stepId: 4,
      actionOrder: 0,
      name: 'Run a Script',
      actionType: 'Squid.Script',
      workerPoolId: null,
      isDisabled: false,
      isRequired: false,
      canBeUsedForProjectVersioning: false,
      createdAt: '2026-01-01T00:00:00Z',
      properties: [
        { id: 0, actionId: 7, propertyName: 'Squid.Action.Script.ScriptSource', propertyValue: 'Inline' },
        { id: 0, actionId: 7, propertyName: 'Squid.Action.Script.ScriptBody', propertyValue: 'echo hello' },
        { id: 0, actionId: 7, propertyName: 'Squid.Action.Script.Syntax', propertyValue: 'Bash' },
      ],
      environments: [],
      excludedEnvironments: [],
      channels: [],
    },
  ],
} as DeploymentStepDto

describe('RunScriptEditor save payload', () => {
  beforeEach(() => {
    createDeploymentStep.mockReset()
    updateDeploymentStep.mockReset()
    createDeploymentStep.mockImplementation((command: { step: DeploymentStepDto }) => Promise.resolve(command.step))
    updateDeploymentStep.mockImplementation((command: { step: DeploymentStepDto }) => Promise.resolve(command.step))
  })

  it('persists the Git repository configuration instead of dropping it on save', async () => {
    const ref = createRef<StepEditorHandle>()
    render(<RunScriptEditor ref={ref} step={null} processId={11} projectId={3} spaceId="1" stepIndex={0} onSave={vi.fn()} />)

    fireEvent.click(screen.getByRole('radio', { name: 'Run once on a worker' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Git repository' }))
    fireEvent.change(screen.getByPlaceholderText('https://github.com/your-org/your-repo.git'), { target: { value: 'https://github.com/acme/scripts.git' } })
    fireEvent.change(screen.getByPlaceholderText('scripts/deploy.sh'), { target: { value: 'scripts/deploy.sh' } })

    await act(async () => {
      await ref.current?.save()
    })

    expect(createDeploymentStep).toHaveBeenCalledTimes(1)
    const properties = propertiesOf(savedStepOf(createDeploymentStep).actions[0].properties)
    expect(properties).toMatchObject({
      'Squid.Action.Script.ScriptSource': 'GitRepository',
      'Squid.Action.Git.RepositoryUrl': 'https://github.com/acme/scripts.git',
      'Squid.Action.Git.Reference': 'main',
      'Squid.Action.Script.ScriptPath': 'scripts/deploy.sh',
    })
    expect(properties['Squid.Action.Script.ScriptBody']).toBeUndefined()
  })

  it.each([
    ['GitRepository', {
      'Squid.Action.Git.RepositoryUrl': 'https://example.com/scripts.git',
      'Squid.Action.Git.Reference': 'main',
      'Squid.Action.Script.ScriptPath': 'deploy',
    }],
    ['Package', {
      'Squid.Action.Package.FeedId': '1',
      'Squid.Action.Package.PackageId': 'scripts',
      'Squid.Action.Script.ScriptFileName': 'deploy',
    }],
  ])('preserves the source configuration and explicit syntax when editing %s', async (source, sourceProperties) => {
    const ref = createRef<StepEditorHandle>()
    const expected = {
      ...sourceProperties,
      'Squid.Action.Script.ScriptSource': source,
      'Squid.Action.Script.Syntax': 'PowerShell',
    }
    const properties = Object.entries(expected).map(([propertyName, propertyValue], id) => ({
      id, actionId: 7, propertyName, propertyValue: propertyValue!,
    }))
    const step = { ...inlineStep, actions: [{ ...inlineStep.actions[0], properties }] }
    render(<RunScriptEditor ref={ref} step={step} processId={11} projectId={3} spaceId="1" stepIndex={0} onSave={vi.fn()} />)

    await act(async () => {
      await ref.current?.save()
    })

    expect(updateDeploymentStep).toHaveBeenCalledTimes(1)
    expect(propertiesOf(savedStepOf(updateDeploymentStep).actions[0].properties)).toMatchObject(expected)
  })

  it('keeps the inline script and syntax when the source stays inline', async () => {
    const ref = createRef<StepEditorHandle>()
    render(<RunScriptEditor ref={ref} step={inlineStep} processId={11} projectId={3} spaceId="1" stepIndex={0} onSave={vi.fn()} />)

    await act(async () => {
      await ref.current?.save()
    })

    expect(updateDeploymentStep).toHaveBeenCalledTimes(1)
    expect(propertiesOf(savedStepOf(updateDeploymentStep).actions[0].properties)).toMatchObject({
      'Squid.Action.Script.ScriptSource': 'Inline',
      'Squid.Action.Script.ScriptBody': 'echo hello',
      'Squid.Action.Script.Syntax': 'Bash',
    })
  })
})
