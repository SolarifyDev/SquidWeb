import { createRef } from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DeploymentActionPropertyDto, DeploymentStepDto } from 'pages/apis/deploymentProcess'
import { RunbookProcessContextProvider } from '../shared/RunbookProcessContext'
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
vi.mock('../shared/TargetTagSelect', () => ({
  TargetTagSelect: ({ onChange }: { onChange: (tags: string[]) => void }) =>
    <button onClick={() => onChange(['linux'])}>Select linux target</button>,
}))
vi.mock('@uiw/react-codemirror', () => ({
  default: ({ value, onChange }: { value: string; onChange: (text: string) => void }) =>
    <textarea aria-label="Script body" value={value} onChange={(event) => onChange(event.target.value)} />,
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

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
    getExternalFeeds.mockResolvedValue({ count: 1, externalFeeds: [{ id: 1, name: 'Archives', feedType: 'NuGet' }] })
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

    if (source === 'Package') await screen.findByText('Archives', { selector: '.ant-select-selection-item' })
    expect(screen.queryByText('This step still has package references.')).not.toBeInTheDocument()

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
    const step = { ...inlineStep, packageRequirement: 'BeforePackageAcquisition', actions: [{ ...action, properties }] }
    render(<RunScriptEditor ref={ref} step={step} processId={11} projectId={3} spaceId="1" stepIndex={0} onSave={vi.fn()} />)

    await act(async () => { await ref.current?.save() })

    expect(savedStepOf(updateDeploymentStep).packageRequirement).toBe('AfterPackageAcquisition')
    expect(propertiesOf(savedStepOf(updateDeploymentStep).actions[0].properties)).toEqual(expected)
  })

  it.each([
    { label: 'Inline', source: 'Inline' },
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

    expect(screen.getByText('This step still has package references.')).toBeVisible()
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

  it('shows and preserves existing package references when resaving a Git script', async () => {
    const ref = createRef<StepEditorHandle>()
    const properties = {
      'Squid.Action.Script.ScriptSource': 'GitRepository',
      'Squid.Action.Git.RepositoryUrl': 'https://example.com/scripts.git',
      'Squid.Action.Git.Reference': 'main',
      'Squid.Action.Script.ScriptPath': 'deploy.sh',
      'Squid.Action.Package.FeedId': '#{Feed}',
      'Squid.Action.Package.PackageId': 'tools',
      'Squid.Action.Script.ScriptFileName': 'legacy.sh',
    }
    render(<RunScriptEditor ref={ref} step={gitStep(properties)} processId={11} projectId={3} spaceId="1" stepIndex={0} onSave={vi.fn()} />)

    expect(screen.getByText('This step still has package references.')).toBeVisible()
    await act(async () => { await ref.current?.save() })
    expect(propertiesOf(savedStepOf(updateDeploymentStep).actions[0].properties)).toEqual(properties)
  })

  it('drops the package notice and old references when switching from Git to Inline', async () => {
    const ref = createRef<StepEditorHandle>()
    const step = gitStep({
      'Squid.Action.Script.ScriptSource': 'GitRepository',
      'Squid.Action.Git.RepositoryUrl': 'https://example.com/scripts.git',
      'Squid.Action.Script.ScriptPath': 'deploy.sh',
      'Squid.Action.Script.ScriptBody': 'echo hello',
      'Squid.Action.Package.FeedId': '1',
    })
    render(<RunScriptEditor ref={ref} step={step} processId={11} projectId={3} spaceId="1" stepIndex={0} onSave={vi.fn()} />)

    expect(screen.getByText('This step still has package references.')).toBeVisible()
    fireEvent.click(screen.getByRole('radio', { name: /Inline script/ }))
    expect(screen.queryByText('This step still has package references.')).not.toBeInTheDocument()
    await act(async () => { await ref.current?.save() })
    const saved = propertiesOf(savedStepOf(updateDeploymentStep).actions[0].properties)
    expect(saved['Squid.Action.Script.ScriptSource']).toBe('Inline')
    expect(saved['Squid.Action.Package.FeedId']).toBeUndefined()
  })

  it.each(['sh', 'csx', 'fsx'])('matches the engine Bash default for .%s without an override', async (extension) => {
    render(<RunScriptEditor ref={createRef<StepEditorHandle>()} step={gitStep({
      'Squid.Action.Script.ScriptSource': 'GitRepository',
      'Squid.Action.Git.RepositoryUrl': 'https://example.com/scripts.git',
      'Squid.Action.Git.Reference': 'main',
      'Squid.Action.Script.ScriptPath': `scripts/deploy.${extension}`,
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
    fireEvent.click(await screen.findByText('PowerShell', { selector: '.ant-select-item-option-content' }))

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

    expect(screen.getByText('Pwsh')).toBeInTheDocument()
    expect(screen.getByText(/engine falls back to Bash/)).toBeInTheDocument()

    await act(async () => { await ref.current?.save() })

    expect(propertiesOf(savedStepOf(updateDeploymentStep).actions[0].properties)['Squid.Action.Script.Syntax']).toBe('Pwsh')
  })

  it('replaces an unrecognized stored language only after the user picks one', async () => {
    const ref = createRef<StepEditorHandle>()
    render(<RunScriptEditor ref={ref} step={unrecognizedLanguageStep()} processId={11} projectId={3} spaceId="1" stepIndex={0} onSave={vi.fn()} />)

    const languageField = screen.getByText('Script language').closest('[data-field-id="script-language"]') as HTMLElement
    fireEvent.mouseDown(within(languageField).getByRole('combobox'))
    fireEvent.click(await screen.findByText('Bash', { selector: '.ant-select-item-option-content' }))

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

  it('does not search or save while a saved feed is loading, or search after a failed load', async () => {
    const ref = createRef<StepEditorHandle>()
    let fail!: () => void
    getExternalFeeds.mockReturnValue(new Promise((_, reject) => { fail = () => reject(new Error('Unavailable')) }))
    const step = gitStep({
      'Squid.Action.Script.ScriptSource': 'Package',
      'Squid.Action.Package.FeedId': '15',
      'Squid.Action.Package.PackageId': 'scripts',
      'Squid.Action.Script.ScriptFileName': 'deploy.sh',
    })
    render(<RunScriptEditor ref={ref} step={step} processId={11} projectId={3} spaceId="1" stepIndex={0} onSave={vi.fn()} />)
    await act(async () => { await ref.current?.save() })
    expect(updateDeploymentStep).not.toHaveBeenCalled()
    await act(async () => { fail() })
    expect(await screen.findByText(/Cannot verify this feed/)).toBeInTheDocument()
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)) })
    expect(searchExternalFeedPackages).not.toHaveBeenCalled()
  })

  it('ignores an in-flight search when the feed is refreshed and becomes unsupported', async () => {
    let finish!: (result: { packages: string[] }) => void
    searchExternalFeedPackages.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    getExternalFeeds.mockResolvedValueOnce({ externalFeeds: [{ id: 15, name: 'Archives', feedType: 'NuGet' }] })
      .mockResolvedValueOnce({ externalFeeds: [{ id: 15, name: 'Images', feedType: 'Docker' }] })
    const step = gitStep({
      'Squid.Action.Script.ScriptSource': 'Package',
      'Squid.Action.Package.FeedId': '15',
      'Squid.Action.Package.PackageId': 'scripts',
      'Squid.Action.Script.ScriptFileName': 'deploy.sh',
    })
    render(<RunScriptEditor step={step} processId={11} projectId={3} spaceId="1" stepIndex={0} onSave={vi.fn()} />)
    await vi.waitFor(() => expect(searchExternalFeedPackages).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: 'Refresh feeds' }))
    await screen.findByText('Images', { selector: '.ant-select-selection-item' })
    await act(async () => { finish({ packages: ['scripts-old'] }) })
    const packageField = screen.getByText('Package ID').closest('[data-field-id="package-id"]') as HTMLElement
    fireEvent.mouseDown(within(packageField).getByRole('combobox'))
    expect(screen.queryByText('scripts-old')).not.toBeInTheDocument()
  })

  it('preserves an unknown source instead of converting it to Git on save', async () => {
    const ref = createRef<StepEditorHandle>()
    const step = gitStep({
      'Squid.Action.Script.ScriptSource': 'ImportedSource',
      'Squid.Action.Script.ScriptPath': 'deploy.sh',
    })
    render(<RunScriptEditor ref={ref} step={step} processId={11} projectId={3} spaceId="1" stepIndex={0} onSave={vi.fn()} />)
    await act(async () => { await ref.current?.save() })
    expect(savedStepOf(updateDeploymentStep).actions[0].properties).toEqual(step.actions[0].properties)
  })

  it.each([
    { 'Squid.Action.Git.RepositoryUrl': 'https://example.com/legacy.git' },
    { 'Squid.Action.Script.ScriptPath': 'deploy.sh' },
    {
      'Squid.Action.Package.FeedId': '15',
      'Squid.Action.Package.PackageId': 'scripts',
      'Squid.Action.Script.ScriptFileName': 'deploy.sh',
    },
  ] as Record<string, string>[])('keeps a missing source Inline despite leftover fields %j', async (properties) => {
    const step = gitStep(properties)
    render(<RunScriptEditor ref={createRef<StepEditorHandle>()} step={step} processId={11} projectId={3} spaceId="1" stepIndex={0} onSave={vi.fn()} />)

    expect(screen.getByText('Inline Source Code')).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('https://github.com/your-org/your-repo.git')).not.toBeInTheDocument()
  })
})

describe('RunScriptEditor', () => {
  it('marks missing step names and package feeds as Required in deployment mode', async () => {
    const editor = createRef<StepEditorHandle>()
    render(<RunScriptEditor ref={editor} step={null} processId={9} projectId={7} spaceId="Spaces-1" stepIndex={null} onSave={vi.fn()} />)
    fireEvent.change(screen.getByPlaceholderText('Run a Script'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Package' }))
    await act(async () => editor.current?.save())

    expect(screen.getByRole('button', { name: /^Step Name/, expanded: true })).toHaveTextContent('Required')
    expect(screen.getByRole('button', { name: /^Script Package/, expanded: true })).toHaveTextContent('Required')
    expect(createDeploymentStep).not.toHaveBeenCalled()
  })

  it.each(['echo #{DatabaseName}', ''])('allows saving a disabled Runbook draft script (%j)', async (scriptBody) => {
    const editor = createRef<StepEditorHandle>()
    vi.mocked(createDeploymentStep).mockImplementation(async ({ step }) => step)
    await act(async () => { render(
      <RunbookProcessContextProvider value={{ runbookId: 5, projectId: 7, processId: 9, runbookName: 'Backup' }}>
        <RunScriptEditor ref={editor} step={null} processId={9} projectId={7} spaceId="Spaces-1" stepIndex={null} onSave={vi.fn()} />
      </RunbookProcessContextProvider>,
    ) })
    fireEvent.change(screen.getByRole('textbox', { name: 'Script body' }), { target: { value: scriptBody } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Disable this step' }))

    await act(async () => editor.current?.save())

    expect(createDeploymentStep).toHaveBeenCalledWith(expect.objectContaining({
      runbookId: 5,
      step: expect.objectContaining({
        isDisabled: true,
        actions: [expect.objectContaining({
          isDisabled: true,
          properties: expect.arrayContaining([
            expect.objectContaining({ propertyName: 'Squid.Action.Script.ScriptBody', propertyValue: scriptBody }),
          ]),
        })],
      }),
    }))
  })

  it.each(['GitRepository', 'Package'])('preserves the configuration of a disabled %s Runbook draft', async (source) => {
    const editor = createRef<StepEditorHandle>()
    const properties = {
      'Squid.Action.Script.ScriptSource': source,
      'Squid.Action.Script.Syntax': 'PowerShell',
      'Squid.Action.Script.ExecutionLocation': 'WorkerPool',
      ...(source === 'GitRepository' ? {
        'Squid.Action.Git.RepositoryUrl': 'https://example.com/scripts.git',
        'Squid.Action.Git.Reference': 'backup',
        'Squid.Action.Script.ScriptPath': 'scripts/backup.ps1',
      } : {
        'Squid.Action.Package.FeedId': '3',
        'Squid.Action.Package.PackageId': 'backup-scripts',
        'Squid.Action.Script.ScriptFileName': 'backup.ps1',
      }),
    }
    const step: DeploymentStepDto = {
      id: 11, processId: 9, stepOrder: 1, name: 'Disabled draft', stepType: 'Action',
      condition: 'Success', startTrigger: 'StartAfterPrevious', packageRequirement: 'LetSquidDecide',
      isDisabled: true, isRequired: false, createdAt: '', properties: [],
      actions: [{
        id: 12, stepId: 11, actionOrder: 1, name: 'Disabled draft', actionType: 'Squid.Script',
        workerPoolId: 13, isDisabled: true, isRequired: false, canBeUsedForProjectVersioning: true,
        createdAt: '', environments: [2], excludedEnvironments: [], channels: [4],
        properties: Object.entries(properties).map(([propertyName, propertyValue]) => ({
          id: 0, actionId: 12, propertyName, propertyValue,
        })),
      }],
    }
    vi.mocked(updateDeploymentStep).mockImplementation(async ({ step: saved }) => saved)
    await act(async () => { render(
      <RunbookProcessContextProvider value={{ runbookId: 5, projectId: 7, processId: 9, runbookName: 'Backup' }}>
        <RunScriptEditor ref={editor} step={step} processId={9} projectId={7} spaceId="Spaces-1" stepIndex={0} onSave={vi.fn()} />
      </RunbookProcessContextProvider>,
    ) })
    await act(async () => editor.current?.save())

    expect(updateDeploymentStep).toHaveBeenCalledWith(expect.objectContaining({
      runbookId: 5,
      step: expect.objectContaining({
        isDisabled: true,
        actions: [expect.objectContaining({
          isDisabled: true, workerPoolId: 13, channels: [4], environments: [2], canBeUsedForProjectVersioning: true,
          properties: expect.arrayContaining(Object.entries(properties).map(([propertyName, propertyValue]) =>
            expect.objectContaining({ propertyName, propertyValue }))),
        })],
      }),
    }))

    fireEvent.click(screen.getByRole('checkbox', { name: 'Disable this step' }))
    await act(async () => editor.current?.save())
    expect(updateDeploymentStep).toHaveBeenCalledTimes(1)
  })

  it.each(['echo #{DatabaseName}', ''])('still validates an enabled Runbook draft script (%j)', async (scriptBody) => {
    const editor = createRef<StepEditorHandle>()
    await act(async () => { render(
      <RunbookProcessContextProvider value={{ runbookId: 5, projectId: 7, processId: 9, runbookName: 'Backup' }}>
        <RunScriptEditor ref={editor} step={null} processId={9} projectId={7} spaceId="Spaces-1" stepIndex={null} onSave={vi.fn()} />
      </RunbookProcessContextProvider>,
    ) })
    fireEvent.click(screen.getByRole('button', { name: 'Select linux target' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Script body' }), { target: { value: scriptBody } })
    await act(async () => editor.current?.save())
    expect(createDeploymentStep).not.toHaveBeenCalled()
  })

  it('creates a required sequential Bash action scoped to the Runbook', async () => {
    const editor = createRef<StepEditorHandle>()
    vi.mocked(createDeploymentStep).mockImplementation(async ({ step }) => step)
    const onSave = vi.fn()
    await act(async () => { render(
      <RunbookProcessContextProvider value={{ runbookId: 5, projectId: 7, processId: 9, runbookName: 'Backup' }}>
        <RunScriptEditor ref={editor} step={null} processId={9} projectId={7} spaceId="Spaces-1" stepIndex={null} onSave={onSave} />
      </RunbookProcessContextProvider>,
    ) })

    expect(screen.getByRole('radio', { name: 'Run once on a worker' })).toBeDisabled()
    expect(screen.getByRole('radio', { name: /on a worker on behalf/ })).toBeDisabled()
    expect(screen.getByRole('radio', { name: 'Git repository' })).toBeDisabled()
    expect(screen.getByRole('radio', { name: /run in parallel/i })).toBeDisabled()
    expect(screen.getByRole('radio', { name: 'Run on each deployment target' }).closest('label')).toHaveClass('ant-radio-wrapper-checked')
    fireEvent.click(screen.getByRole('button', { name: 'Select linux target' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Script body' }), { target: { value: 'echo backup' } })
    await act(async () => editor.current?.save())

    expect(createDeploymentStep).toHaveBeenCalledWith(expect.objectContaining({
      runbookId: 5, projectId: 7, processId: 9,
      step: expect.objectContaining({
        isRequired: true, condition: 'Success', startTrigger: 'StartAfterPrevious',
        actions: [expect.objectContaining({
          isRequired: true,
          workerPoolId: null,
          properties: expect.arrayContaining([
            expect.objectContaining({ propertyName: 'Squid.Action.Script.Syntax', propertyValue: 'Bash' }),
            expect.objectContaining({ propertyName: 'Squid.Action.Script.ExecutionLocation', propertyValue: 'DeploymentTarget' }),
          ]),
        })],
      }),
    }))
    expect(onSave).toHaveBeenCalledOnce()
  })

  it('still offers worker and external-source options to Deployment editors', async () => {
    render(<RunScriptEditor step={null} processId={9} projectId={7} spaceId="Spaces-1" stepIndex={null} onSave={vi.fn()} />)
    expect(await screen.findByRole('radio', { name: 'Run once on a worker' })).toBeEnabled()
    expect(screen.getByRole('radio', { name: 'Git repository' })).toBeEnabled()
  })
})
