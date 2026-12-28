import { useState } from 'react'
import { Modal } from 'antd'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearAllReadCaches } from 'utils/readCache'
import { updateProject, type ProjectDto } from 'pages/apis/project'
import { getLifecycles } from 'pages/apis/lifecycle'
import { getProjectProgression } from 'pages/apis/projectProgression'
import {
  deleteDeploymentSteps,
  getDeploymentSteps,
  reorderDeploymentSteps,
  updateDeploymentStep,
  type DeploymentStepDto,
} from 'pages/apis/deploymentProcess'
import { ProjectContext } from './ProjectContext'
import DeploymentProcess from './DeploymentProcess'

vi.mock('pages/apis/project', async (importOriginal) => {
  const original = await importOriginal<typeof import('pages/apis/project')>()
  return {
    ...original,
    getProjects: vi.fn(),
    updateProject: vi.fn(),
  }
})
vi.mock('pages/apis/lifecycle', () => ({
  getLifecycles: vi.fn(),
}))
vi.mock('pages/apis/projectProgression', () => ({
  getProjectProgression: vi.fn(),
}))
vi.mock('pages/apis/deploymentProcess', () => ({
  getDeploymentSteps: vi.fn(),
  deleteDeploymentSteps: vi.fn(),
  updateDeploymentStep: vi.fn(),
  reorderDeploymentSteps: vi.fn(),
}))
vi.mock('pages/apis/runbook', async (importOriginal) => {
  const original = await importOriginal<typeof import('pages/apis/runbook')>()
  return {
    ...original,
    getAllRunbookEnvironments: vi.fn().mockResolvedValue([]),
  }
})
vi.mock('./step-editors/run-script/RunScriptEditor', () => ({
  RunScriptEditor: () => <div>RunScriptEditor stub</div>,
}))

const PROJECT: ProjectDto = {
  id: 7,
  spaceId: 1,
  name: 'Checkout',
  slug: 'checkout',
  isDisabled: false,
  variableSetId: 10,
  deploymentProcessId: 100,
  projectGroupId: 2,
  lifecycleId: 1,
  autoCreateRelease: false,
  json: '',
  discreteChannelRelease: false,
  includedLibraryVariableSetIds: [],
  allowIgnoreChannelRules: false,
  clonedFromProjectId: null,
  lastModified: '',
}

const LIFECYCLES: Awaited<ReturnType<typeof getLifecycles>>['lifecycles'] = [
  {
    id: 1,
    spaceId: 1,
    name: 'Default Lifecycle',
    slug: 'default-lifecycle',
    description: '',
    json: '',
    lastModifiedOn: null,
    lastModifiedBy: '',
    phases: [{
      id: 10,
      lifecycleId: 1,
      name: 'Dev',
      sortOrder: 0,
      isOptionalPhase: false,
      isPriorityPhase: false,
      minimumEnvironmentsBeforePromotion: 0,
      optionalDeploymentTargetIds: [],
      automaticDeploymentTargetIds: [],
    }],
    lifecycle: {
      id: 1,
      name: 'Default Lifecycle',
      description: '',
      spaceId: 1,
      slug: 'default-lifecycle',
      releaseRetentionUnit: 0,
      releaseRetentionQuantity: 0,
      releaseRetentionKeepForever: true,
      tentacleRetentionUnit: 0,
      tentacleRetentionQuantity: 0,
      tentacleRetentionKeepForever: true,
    },
  },
  {
    id: 2,
    spaceId: 1,
    name: 'Fast Track',
    slug: 'fast-track',
    description: '',
    json: '',
    lastModifiedOn: null,
    lastModifiedBy: '',
    phases: [{
      id: 20,
      lifecycleId: 2,
      name: 'Production',
      sortOrder: 0,
      isOptionalPhase: false,
      isPriorityPhase: false,
      minimumEnvironmentsBeforePromotion: 0,
      optionalDeploymentTargetIds: [],
      automaticDeploymentTargetIds: [],
    }],
    lifecycle: {
      id: 2,
      name: 'Fast Track',
      description: '',
      spaceId: 1,
      slug: 'fast-track',
      releaseRetentionUnit: 0,
      releaseRetentionQuantity: 0,
      releaseRetentionKeepForever: true,
      tentacleRetentionUnit: 0,
      tentacleRetentionQuantity: 0,
      tentacleRetentionKeepForever: true,
    },
  },
]

const makeStep = (id: number, name: string, stepOrder: number, processId = 100): DeploymentStepDto => ({
  id,
  processId,
  stepOrder,
  name,
  stepType: 'RunScript',
  condition: 'Success',
  startTrigger: 'StartAfterPrevious',
  packageRequirement: 'LetSquidDecide',
  isDisabled: false,
  isRequired: true,
  createdAt: '',
  properties: [],
  actions: [{
    id: id * 10,
    stepId: id,
    actionOrder: 1,
    name,
    actionType: 'Squid.Script',
    workerPoolId: null,
    isDisabled: false,
    isRequired: true,
    canBeUsedForProjectVersioning: false,
    createdAt: '',
    properties: [],
    environments: [],
    excludedEnvironments: [],
    channels: [],
  }],
})

afterEach(() => {
  Modal.destroyAll()
  cleanup()
  document.querySelectorAll('.ant-modal-root').forEach((node) => node.parentElement?.remove())
  clearAllReadCaches()
  vi.clearAllMocks()
})

describe('DeploymentProcess', () => {
  function renderDeployment(steps: DeploymentStepDto[]) {
    vi.mocked(getDeploymentSteps).mockResolvedValue({ count: steps.length, steps })
    vi.mocked(getLifecycles).mockResolvedValue({
      count: LIFECYCLES.length,
      lifecycles: LIFECYCLES,
    })
    vi.mocked(getProjectProgression).mockResolvedValue({
      environments: [{ id: 1, name: 'Development' }],
      releases: [],
      channelEnvironments: {},
    } as Awaited<ReturnType<typeof getProjectProgression>>)

    function Harness() {
      const [project, setProject] = useState<ProjectDto>(PROJECT)
      vi.mocked(updateProject).mockImplementation(async ({ project: next }) => {
        const updated = { ...next }
        setProject(updated)
        return updated
      })
      return (
        <ProjectContext.Provider value={{ project, projectGroup: null }}>
          <MemoryRouter
            initialEntries={['/Spaces-1/projects/checkout/deployments/process']}
            future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
          >
            <Routes>
              <Route path="/:spaceId/projects/:projectName/deployments/process/*" element={<DeploymentProcess />} />
            </Routes>
          </MemoryRouter>
        </ProjectContext.Provider>
      )
    }

    render(<Harness />)
  }

  async function swapSteps() {
    fireEvent.click(screen.getByRole('button', { name: 'Reorder steps' }))
    const reorderDialog = within(await screen.findByRole('dialog'))
    const items = reorderDialog.getAllByRole('listitem')
    const dataTransfer = { effectAllowed: '', setData: vi.fn() }
    fireEvent.dragStart(items[0], { dataTransfer })
    fireEvent.dragOver(items[1], { dataTransfer })
    fireEvent.drop(items[1], { dataTransfer })
    fireEvent.click(reorderDialog.getByRole('button', { name: 'Done' }))
  }

  async function deleteFirstStep() {
    const optionButtons = screen.getAllByRole('button', { name: 'Step options' })
    fireEvent.click(optionButtons[0])
    fireEvent.click(await screen.findByRole('button', { name: 'Delete step' }))
    const deleteButton = await waitFor(() => {
      const dialogs = screen.getAllByRole('dialog')
      const confirm = dialogs.find((dialog) => within(dialog).queryByText(/Are you sure you want to delete/))
      expect(confirm).toBeTruthy()
      return within(confirm!).getByRole('button', { name: 'Delete' })
    })
    fireEvent.click(deleteButton)
  }

  it('loads deployment mode and changes lifecycle without reloading the page when ProjectContext updates the same project', async () => {
    renderDeployment([makeStep(1, 'Deploy API', 1)])

    expect(await screen.findByText('Deploy API')).toBeInTheDocument()
    expect(screen.getByText('Default Lifecycle')).toBeInTheDocument()
    expect(getDeploymentSteps).toHaveBeenCalledTimes(1)
    expect(getLifecycles).toHaveBeenCalledTimes(1)
    expect(getProjectProgression).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.mouseDown(dialog.getByRole('combobox'))
    fireEvent.click(await screen.findByText('Fast Track'))
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(updateProject).toHaveBeenCalledWith({
      id: 7,
      project: expect.objectContaining({ id: 7, lifecycleId: 2 }),
    }))
    await waitFor(() => expect(screen.getByRole('link', { name: 'Fast Track' })).toBeInTheDocument())

    expect(getDeploymentSteps).toHaveBeenCalledTimes(1)
    expect(getLifecycles).toHaveBeenCalledTimes(1)
    expect(getProjectProgression).toHaveBeenCalledTimes(1)
  })

  it('updates a deployment step without Runbook scope even when the project has a space', async () => {
    vi.mocked(updateDeploymentStep).mockImplementation(async ({ step }) => step)
    renderDeployment([makeStep(11, 'Deploy API', 1)])
    fireEvent.click(await screen.findByText('Deploy API'))
    fireEvent.click(await screen.findByRole('button', { name: 'Step options' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Disable step' }))

    await waitFor(() => expect(updateDeploymentStep).toHaveBeenCalledOnce())
    const [request] = vi.mocked(updateDeploymentStep).mock.calls[0]
    expect(request).not.toHaveProperty('spaceId')
    expect(request).toEqual({
      id: 11, projectId: 7, runbookId: undefined,
      step: expect.objectContaining({ id: 11, isDisabled: true }),
    })
  })

  it('reorders deployment steps without Runbook scope', async () => {
    const first = makeStep(11, 'Deploy API', 1)
    const second = makeStep(12, 'Deploy Web', 2)
    vi.mocked(reorderDeploymentSteps).mockResolvedValue([
      { ...second, stepOrder: 1 },
      { ...first, stepOrder: 2 },
    ])
    renderDeployment([first, second])
    fireEvent.click(await screen.findByText('Deploy API'))
    await screen.findByText('RunScriptEditor stub')
    await swapSteps()

    await waitFor(() => expect(reorderDeploymentSteps).toHaveBeenCalledOnce())
    const [request] = vi.mocked(reorderDeploymentSteps).mock.calls[0]
    expect(request).not.toHaveProperty('spaceId')
    expect(request).toEqual({
      processId: 100, projectId: 7, runbookId: undefined,
      stepOrders: [{ stepId: 12, stepOrder: 1 }, { stepId: 11, stepOrder: 2 }],
    })
  })

  it('deletes a deployment step without Runbook scope', async () => {
    vi.mocked(deleteDeploymentSteps).mockResolvedValue({ failIds: [] })
    renderDeployment([makeStep(11, 'Deploy API', 1), makeStep(12, 'Deploy Web', 2)])
    fireEvent.click(await screen.findByText('Deploy API'))
    await screen.findByText('RunScriptEditor stub')
    await deleteFirstStep()

    await waitFor(() => expect(deleteDeploymentSteps).toHaveBeenCalledOnce())
    expect(vi.mocked(deleteDeploymentSteps).mock.calls[0][2]).not.toHaveProperty('spaceId')
    expect(deleteDeploymentSteps).toHaveBeenCalledWith(100, [11], { projectId: 7, runbookId: undefined })
  })

  it('forwards runbookId when deleting and reordering Runbook process steps', async () => {
    const first = makeStep(11, 'Prepare backup', 1, 200)
    const second = makeStep(12, 'Upload archive', 2, 200)
    vi.mocked(getDeploymentSteps).mockResolvedValue({
      count: 2,
      steps: [first, second],
    })
    vi.mocked(reorderDeploymentSteps).mockResolvedValue([
      { ...second, stepOrder: 1 },
      { ...first, stepOrder: 2 },
    ])
    vi.mocked(deleteDeploymentSteps).mockResolvedValue({ failIds: [] })
    const onProcessChanged = vi.fn()

    render(
      <MemoryRouter
        initialEntries={['/Spaces-1/projects/checkout/operations/runbooks/5/process']}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        <Routes>
          <Route
            path="/:spaceId/projects/:projectName/operations/runbooks/:runbookId/process/*"
            element={(
              <DeploymentProcess
                runbookContext={{
                  runbookId: 5,
                  projectId: 7,
                  processId: 200,
                  spaceId: 1,
                  runbookName: 'Backup',
                  project: PROJECT,
                  canEdit: true,
                  onProcessChanged,
                  onEditDenied: vi.fn(),
                }}
              />
            )}
          />
        </Routes>
      </MemoryRouter>,
    )

    fireEvent.click(await screen.findByText('Prepare backup'))
    expect(await screen.findByText('RunScriptEditor stub')).toBeInTheDocument()

    // Reorder steps and verify runbookId is sent
    await swapSteps()

    await waitFor(() => expect(reorderDeploymentSteps).toHaveBeenCalledWith({
      processId: 200,
      projectId: 7,
      runbookId: 5,
      spaceId: 1,
      stepOrders: [
        { stepId: 12, stepOrder: 1 },
        { stepId: 11, stepOrder: 2 },
      ],
    }))

    // Delete a step and verify runbookId is sent
    await deleteFirstStep()

    await waitFor(() => expect(deleteDeploymentSteps).toHaveBeenCalledWith(200, [12], {
      projectId: 7,
      runbookId: 5,
      spaceId: 1,
    }))
    expect(onProcessChanged).toHaveBeenCalledTimes(2)
  })

  it('rolls back optimistic step reordering when reorderDeploymentSteps fails', async () => {
    const first = makeStep(11, 'First step', 1, 200)
    const second = makeStep(12, 'Second step', 2, 200)
    vi.mocked(getDeploymentSteps).mockResolvedValue({
      count: 2,
      steps: [first, second],
    })
    vi.mocked(reorderDeploymentSteps).mockRejectedValueOnce(new Error('Server error'))

    render(
      <MemoryRouter
        initialEntries={['/Spaces-1/projects/checkout/operations/runbooks/5/process']}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        <Routes>
          <Route
            path="/:spaceId/projects/:projectName/operations/runbooks/:runbookId/process/*"
            element={(
              <DeploymentProcess
                runbookContext={{
                  runbookId: 5,
                  projectId: 7,
                  processId: 200,
                  spaceId: 1,
                  runbookName: 'Backup',
                  project: PROJECT,
                  canEdit: true,
                  onProcessChanged: vi.fn(),
                  onEditDenied: vi.fn(),
                }}
              />
            )}
          />
        </Routes>
      </MemoryRouter>,
    )

    fireEvent.click(await screen.findByText('First step'))
    expect(await screen.findByText('RunScriptEditor stub')).toBeInTheDocument()

    await swapSteps()

    await waitFor(() => expect(reorderDeploymentSteps).toHaveBeenCalledTimes(1))
    await waitFor(() => {
      const stepLabels = screen.getAllByText(/First step|Second step/)
        .filter((el) => el.tagName === 'SPAN' && el.className.includes('leading-snug'))
        .map((el) => el.textContent)
      expect(stepLabels).toEqual(['First step', 'Second step'])
    })
  })

  it('allows retrying when loading Runbook steps fails initially', async () => {
    vi.mocked(getDeploymentSteps)
      .mockRejectedValueOnce(new Error('Temporary outage'))
      .mockResolvedValueOnce({
        count: 1,
        steps: [makeStep(21, 'Recovered step', 1, 200)],
      })

    render(
      <MemoryRouter
        initialEntries={['/Spaces-1/projects/checkout/operations/runbooks/5/process']}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        <Routes>
          <Route
            path="/:spaceId/projects/:projectName/operations/runbooks/:runbookId/process/*"
            element={(
              <DeploymentProcess
                runbookContext={{
                  runbookId: 5,
                  projectId: 7,
                  processId: 200,
                  spaceId: 1,
                  runbookName: 'Backup',
                  project: PROJECT,
                  canEdit: true,
                  onProcessChanged: vi.fn(),
                  onEditDenied: vi.fn(),
                }}
              />
            )}
          />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText('Temporary outage')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Recovered step')).toBeInTheDocument()
  })
})
