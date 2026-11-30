import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import Lifecycles from './index'

vi.mock('pages/apis/environment', () => ({
  getEnvironments: () => Promise.resolve({ environments: [{ id: 1, name: 'Test' }, { id: 2, name: 'Production' }] }),
}))

vi.mock('pages/apis/lifecycle', () => ({
  getLifecycles: () => Promise.resolve({
    count: 1,
    lifecycles: [{
      id: 7, name: 'Release Train', slug: 'release-train', description: 'Main path', spaceId: 1, json: '', lastModifiedOn: null, lastModifiedBy: '',
      lifecycle: { id: 7, name: 'Release Train', slug: 'release-train', spaceId: 1, releaseRetentionUnit: 4, releaseRetentionQuantity: 3, releaseRetentionKeepForever: false, tentacleRetentionUnit: 0, tentacleRetentionQuantity: 0, tentacleRetentionKeepForever: true },
      phases: [
        { id: 2, lifecycleId: 7, name: 'PRD', sortOrder: 2, automaticDeploymentTargetIds: [], optionalDeploymentTargetIds: [2], minimumEnvironmentsBeforePromotion: 0, isOptionalPhase: false, isPriorityPhase: false },
        { id: 1, lifecycleId: 7, name: 'TEST', sortOrder: 1, automaticDeploymentTargetIds: [1], optionalDeploymentTargetIds: [], minimumEnvironmentsBeforePromotion: 0, isOptionalPhase: false, isPriorityPhase: false },
      ],
    }],
  }),
  createLifecycle: vi.fn(),
  updateLifecycle: vi.fn(),
  deleteLifecycles: vi.fn(),
}))

describe('Lifecycles', () => {
  it('list_ShowsPhaseChainInOrder_AndLinksToTheLifecycle', async () => {
    render(<MemoryRouter><Lifecycles /></MemoryRouter>)

    const row = (await screen.findByText('Release Train')).closest('a') as HTMLElement

    expect(row.getAttribute('href')).toBe('/Spaces-1/lifecycles?lifecycleId=7')
    expect(row.textContent).toMatch(/TEST→PRD/)
    expect(row.querySelector('.anticon-more')).not.toBeNull()
  })

  it('edit_SaveStaysGreyUntilSomethingChanges', async () => {
    render(<MemoryRouter initialEntries={['/Spaces-1/lifecycles?lifecycleId=7']}><Lifecycles /></MemoryRouter>)

    const save = await screen.findByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    expect(screen.getByText('Keep 3 releases')).toBeInTheDocument()

    fireEvent.click(screen.getAllByRole('button', { name: 'Move phase down' })[0])
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
  })

  it('new_OpensCreateForm', async () => {
    render(<MemoryRouter initialEntries={['/Spaces-1/lifecycles?new']}><Lifecycles /></MemoryRouter>)

    expect(await screen.findByRole('button', { name: 'Create' })).toBeDisabled()
    expect(screen.getByText('Uses default conventions')).toBeInTheDocument()
  })
})
