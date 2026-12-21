import { createRef } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DeploymentActionPropertyDto, DeploymentStepDto } from 'pages/apis/deploymentProcess'
import type { StepEditorHandle } from '../shared/StepEditorTypes'
import { RunScriptEditor } from './RunScriptEditor'

const createDeploymentStep = vi.fn()
const updateDeploymentStep = vi.fn()
const getExternalFeeds = vi.fn()
const searchExternalFeedPackages = vi.fn()

vi.mock('pages/apis/deploymentProcess', async (importOriginal) => ({
  ...(await importOriginal<typeof import('pages/apis/deploymentProcess')>()),
  createDeploymentStep: (...args: unknown[]) => createDeploymentStep(...args),
  updateDeploymentStep: (...args: unknown[]) => updateDeploymentStep(...args),
}))
vi.mock('pages/apis/externalFeed', async (importOriginal) => ({
  ...(await importOriginal<typeof import('pages/apis/externalFeed')>()),
  getExternalFeeds: () => getExternalFeeds(),
  searchExternalFeedPackages: (...args: unknown[]) => searchExternalFeedPackages(...args),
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
    getExternalFeeds.mockReset().mockResolvedValue({ count: 0, externalFeeds: [] })
    searchExternalFeedPackages.mockReset().mockResolvedValue({ packages: [] })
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
      'Squid.Action.Git.Reference': 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
      'Squid.Action.Script.ScriptPath': 'deploy',
    }],
    ['Package', {
      'Squid.Action.Package.FeedId': '1',
      'Squid.Action.Package.PackageId': 'scripts',
      'Squid.Action.Script.ScriptFileName': 'deploy',
    }],
  ] as const)('resaves an existing %s step without dropping or duplicating settings', async (source, sourceProperties) => {
    const ref = createRef<StepEditorHandle>()
    const expected: Record<string, string> = {
      ...sourceProperties,
      'Squid.Action.Script.ScriptSource': source,
      'Squid.Action.Script.Syntax': 'PowerShell',
    }
    const action = inlineStep.actions[0]
    const properties = Object.entries(expected).map(([propertyName, propertyValue], id) => ({
      id, actionId: action.id, propertyName, propertyValue,
    }))
    const step = {
      ...inlineStep,
      packageRequirement: 'BeforePackageAcquisition',
      actions: [{ ...action, properties }],
    }
    render(<RunScriptEditor ref={ref} step={step} processId={11} projectId={3} spaceId="1" stepIndex={0} onSave={vi.fn()} />)

    await act(async () => {
      await ref.current?.save()
    })

    expect(updateDeploymentStep).toHaveBeenCalledTimes(1)
    const saved = savedStepOf(updateDeploymentStep)
    const savedProperties = saved.actions[0].properties
    expect(propertiesOf(savedProperties)).toEqual(expected)
    expect(savedProperties).toHaveLength(Object.keys(expected).length)
    expect(saved.packageRequirement).toBe(source === 'Package' ? 'AfterPackageAcquisition' : 'BeforePackageAcquisition')
  })

  it.each([
    ['http://example.com/scripts.git', 'main', 'deploy.sh', /Enter an HTTPS repository URL/],
    ['https://example.com/scripts.git', 'refs/heads/main', 'deploy.sh', /Enter a valid branch/],
    ['https://example.com/scripts.git', 'main', '/deploy.sh', /Enter a relative script path/],
  ])('rejects invalid literal Git settings before saving %s %s %s', async (url, reference, path, error) => {
    const ref = createRef<StepEditorHandle>()
    render(<RunScriptEditor ref={ref} step={inlineStep} processId={11} projectId={3} spaceId="1" stepIndex={0} onSave={vi.fn()} />)
    fireEvent.click(screen.getByRole('radio', { name: 'Git repository' }))
    fireEvent.change(screen.getByPlaceholderText('https://github.com/your-org/your-repo.git'), { target: { value: url } })
    fireEvent.change(screen.getByPlaceholderText('main'), { target: { value: reference } })
    fireEvent.change(screen.getByPlaceholderText('scripts/deploy.sh'), { target: { value: path } })

    await act(async () => { await ref.current?.save() })

    expect(updateDeploymentStep).not.toHaveBeenCalled()
    expect(screen.getAllByText(error).length).toBeGreaterThan(0)
  })

  it('rejects saving a Package script with a registry feed', async () => {
    const ref = createRef<StepEditorHandle>()
    getExternalFeeds.mockResolvedValue({ count: 1, externalFeeds: [{ id: 15, name: 'Container images', feedType: 'Docker' }] })
    const action = inlineStep.actions[0]
    const properties = Object.entries({
      'Squid.Action.Script.ScriptSource': 'Package',
      'Squid.Action.Package.FeedId': '15',
      'Squid.Action.Package.PackageId': 'scripts',
      'Squid.Action.Script.ScriptFileName': 'deploy.sh',
    }).map(([propertyName, propertyValue], id) => ({ id, actionId: action.id, propertyName, propertyValue }))
    const step = { ...inlineStep, actions: [{ ...action, properties }] }
    render(<RunScriptEditor ref={ref} step={step} processId={11} projectId={3} spaceId="1" stepIndex={0} onSave={vi.fn()} />)
    await screen.findByText('Container images', { selector: '.ant-select-selection-item' })

    await act(async () => { await ref.current?.save() })

    expect(updateDeploymentStep).not.toHaveBeenCalled()
    expect(screen.getAllByText('Select a feed that provides package archives').length).toBeGreaterThan(0)
  })

  it('keeps a variable-driven script source and its properties on save', async () => {
    const ref = createRef<StepEditorHandle>()
    const action = inlineStep.actions[0]
    const expected = {
      ...propertiesOf(action.properties),
      'Squid.Action.Script.ScriptSource': '#{ScriptSource}',
      'Squid.Action.Git.RepositoryUrl': '#{RepositoryUrl}',
      'Squid.Action.Git.Reference': '#{GitRef}',
      'Squid.Action.Script.ScriptPath': 'scripts/deploy.sh',
      'Squid.Action.Package.FeedId': '1',
      'Squid.Action.Package.PackageId': 'scripts',
      'Squid.Action.Script.ScriptFileName': 'deploy.ps1',
    }
    const properties = Object.entries(expected).map(([propertyName, propertyValue], id) => ({ id, actionId: action.id, propertyName, propertyValue }))
    const step = { ...inlineStep, actions: [{ ...action, properties }] }
    render(<RunScriptEditor ref={ref} step={step} processId={11} projectId={3} spaceId="1" stepIndex={0} onSave={vi.fn()} />)

    await act(async () => { await ref.current?.save() })

    expect(propertiesOf(savedStepOf(updateDeploymentStep).actions[0].properties)).toEqual(expected)
  })

  it.each([
    { label: 'GitRepository', source: 'GitRepository' },
    { label: 'Package', source: 'Package' },
    { label: 'no stored source', source: undefined },
  ])('keeps the inline body and package references of a legacy step with $label', async ({ source }) => {
    const ref = createRef<StepEditorHandle>()
    const action = inlineStep.actions[0]
    const existing: Array<[string, string]> = [
      ['Squid.Action.Script.ScriptBody', 'echo legacy'],
      ['Squid.Action.Package.FeedId', '1'],
      ['Squid.Action.Package.PackageId', 'tools'],
    ]
    if (source) existing.unshift(['Squid.Action.Script.ScriptSource', source])
    const properties = existing.map(([propertyName, propertyValue], id) => ({ id, actionId: action.id, propertyName, propertyValue }))
    const step = { ...inlineStep, actions: [{ ...action, properties }] }
    render(<RunScriptEditor ref={ref} step={step} processId={11} projectId={3} spaceId="1" stepIndex={0} onSave={vi.fn()} />)

    await act(async () => { await ref.current?.save() })

    expect(propertiesOf(savedStepOf(updateDeploymentStep).actions[0].properties)).toEqual({
      'Squid.Action.Script.ScriptSource': 'Inline',
      'Squid.Action.Script.ScriptBody': 'echo legacy',
      'Squid.Action.Script.Syntax': 'Bash',
      'Squid.Action.Package.FeedId': '1',
      'Squid.Action.Package.PackageId': 'tools',
    })
  })

  function gitStep(properties: Record<string, string>) {
    const action = inlineStep.actions[0]
    const actionProperties = Object.entries(properties).map(([propertyName, propertyValue], id) => ({ id, actionId: action.id, propertyName, propertyValue }))

    return { ...inlineStep, actions: [{ ...action, properties: actionProperties }] }
  }

  it('shows the language inferred from the Git script file extension when no override is stored', async () => {
    render(<RunScriptEditor ref={createRef<StepEditorHandle>()} step={gitStep({
      'Squid.Action.Script.ScriptSource': 'GitRepository',
      'Squid.Action.Git.RepositoryUrl': 'https://example.com/scripts.git',
      'Squid.Action.Git.Reference': 'main',
      'Squid.Action.Script.ScriptPath': 'scripts/deploy.sh',
    })} processId={11} projectId={3} spaceId="1" stepIndex={0} onSave={vi.fn()} />)

    expect(await screen.findByText('Bash')).toBeInTheDocument()
    expect(screen.queryByText('PowerShell')).not.toBeInTheDocument()
  })

  it('stores the script language only when the user picks one explicitly', async () => {
    const ref = createRef<StepEditorHandle>()
    render(<RunScriptEditor ref={ref} step={null} processId={11} projectId={3} spaceId="1" stepIndex={0} onSave={vi.fn()} />)

    fireEvent.click(screen.getByRole('radio', { name: 'Run once on a worker' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Git repository' }))
    fireEvent.change(screen.getByPlaceholderText('https://github.com/your-org/your-repo.git'), { target: { value: 'https://github.com/acme/scripts.git' } })
    fireEvent.change(screen.getByPlaceholderText('scripts/deploy.sh'), { target: { value: 'deploy' } })
    const languageField = screen.getByText('Script language').closest('[data-field-id="script-language"]') as HTMLElement
    fireEvent.mouseDown(within(languageField).getByRole('combobox'))
    fireEvent.click(await screen.findByText('PowerShell'))

    await act(async () => { await ref.current?.save() })

    expect(propertiesOf(savedStepOf(createDeploymentStep).actions[0].properties)['Squid.Action.Script.Syntax']).toBe('PowerShell')
  })

  it('leaves the language to the server when Auto-detect is kept', async () => {
    const ref = createRef<StepEditorHandle>()
    render(<RunScriptEditor ref={ref} step={gitStep({
      'Squid.Action.Script.ScriptSource': 'GitRepository',
      'Squid.Action.Git.RepositoryUrl': 'https://example.com/scripts.git',
      'Squid.Action.Git.Reference': 'main',
      'Squid.Action.Script.ScriptPath': 'scripts/deploy.py',
    })} processId={11} projectId={3} spaceId="1" stepIndex={0} onSave={vi.fn()} />)

    await act(async () => { await ref.current?.save() })

    expect(propertiesOf(savedStepOf(updateDeploymentStep).actions[0].properties)['Squid.Action.Script.Syntax']).toBeUndefined()
  })

  const unrecognizedLanguageStep = () => gitStep({
    'Squid.Action.Script.ScriptSource': 'GitRepository',
    'Squid.Action.Git.RepositoryUrl': 'https://example.com/scripts.git',
    'Squid.Action.Git.Reference': 'main',
    'Squid.Action.Script.ScriptPath': 'scripts/deploy',
    'Squid.Action.Script.Syntax': 'Pwsh',
  })

  it('keeps an unrecognized stored script language verbatim on save', async () => {
    const ref = createRef<StepEditorHandle>()
    render(<RunScriptEditor ref={ref} step={unrecognizedLanguageStep()} processId={11} projectId={3} spaceId="1" stepIndex={0} onSave={vi.fn()} />)

    expect(screen.getAllByText('Pwsh').length).toBeGreaterThan(0)

    await act(async () => { await ref.current?.save() })

    expect(propertiesOf(savedStepOf(updateDeploymentStep).actions[0].properties)['Squid.Action.Script.Syntax']).toBe('Pwsh')
  })

  it('replaces an unrecognized stored language only after the user picks one', async () => {
    const ref = createRef<StepEditorHandle>()
    render(<RunScriptEditor ref={ref} step={unrecognizedLanguageStep()} processId={11} projectId={3} spaceId="1" stepIndex={0} onSave={vi.fn()} />)

    const languageField = screen.getByText('Script language').closest('[data-field-id="script-language"]') as HTMLElement
    fireEvent.mouseDown(within(languageField).getByRole('combobox'))
    fireEvent.click(await screen.findByText('Bash'))

    await act(async () => { await ref.current?.save() })

    expect(propertiesOf(savedStepOf(updateDeploymentStep).actions[0].properties)['Squid.Action.Script.Syntax']).toBe('Bash')
  })

  it('does not search packages in a feed that cannot host an archive', async () => {
    getExternalFeeds.mockResolvedValue({ count: 1, externalFeeds: [{ id: 15, name: 'Container images', feedType: 'Docker' }] })
    const step = gitStep({
      'Squid.Action.Script.ScriptSource': 'Package',
      'Squid.Action.Package.FeedId': '15',
      'Squid.Action.Package.PackageId': 'scripts',
      'Squid.Action.Script.ScriptFileName': 'deploy.sh',
    })
    render(<RunScriptEditor ref={createRef<StepEditorHandle>()} step={step} processId={11} projectId={3} spaceId="1" stepIndex={0} onSave={vi.fn()} />)

    await screen.findByText('Container images', { selector: '.ant-select-selection-item' })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)) })

    expect(searchExternalFeedPackages).not.toHaveBeenCalled()
  })

  it('opens a step with only a stray repository URL as Inline, like the server does', async () => {
    const step = gitStep({ 'Squid.Action.Git.RepositoryUrl': 'https://example.com/legacy.git' })
    render(<RunScriptEditor ref={createRef<StepEditorHandle>()} step={step} processId={11} projectId={3} spaceId="1" stepIndex={0} onSave={vi.fn()} />)

    expect(screen.getByText('Inline Source Code')).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('https://github.com/your-org/your-repo.git')).not.toBeInTheDocument()
  })
})
