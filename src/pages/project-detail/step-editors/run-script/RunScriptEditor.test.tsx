import { createRef } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDeploymentStep, updateDeploymentStep, type DeploymentStepDto } from 'pages/apis/deploymentProcess'
import { RunbookProcessContextProvider } from '../shared/RunbookProcessContext'
import type { StepEditorHandle } from '../shared/StepEditorTypes'
import { RunScriptEditor } from './RunScriptEditor'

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
