import { createRef } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDeploymentStep } from 'pages/apis/deploymentProcess'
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
