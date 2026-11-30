import React from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createDefaultMachinePolicy } from './machinePolicyModel'
import MachinePolicyDetail from './detail'

const savePolicy = vi.fn()
const getPolicy = vi.fn()

vi.mock('pages/apis/machinePolicy', async (importActual) => ({
  ...(await importActual<typeof import('pages/apis/machinePolicy')>()),
  getMachinePolicy: (...args: unknown[]) => getPolicy(...args),
  saveMachinePolicy: (...args: unknown[]) => savePolicy(...args),
  deleteMachinePolicy: () => Promise.resolve(),
}))
vi.mock('pages/apis/machine', async (importActual) => ({ ...(await importActual<typeof import('pages/apis/machine')>()), getMachines: () => Promise.resolve({ count: 0, machines: [] }) }))
vi.mock('pages/apis/deploymentAccount', async (importActual) => ({ ...(await importActual<typeof import('pages/apis/deploymentAccount')>()), getDeploymentAccounts: () => Promise.resolve({ count: 0, deploymentAccounts: [] }) }))

const renderAt = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/:space/infrastructure/machinepolicies/:policyId/:tab?" element={<MachinePolicyDetail />} />
    </Routes>
  </MemoryRouter>,
)

describe('MachinePolicyDetail', () => {
  beforeEach(() => {
    savePolicy.mockReset()
    getPolicy.mockReset()
  })

  it('keeps Save disabled until something changes, then saves the edit', async () => {
    const saved = { ...createDefaultMachinePolicy(1), id: 5, name: 'Cloud' }
    getPolicy.mockResolvedValue(saved)
    savePolicy.mockResolvedValue({ ...saved, name: 'Cloud VMs' })
    renderAt('/Spaces-1/infrastructure/machinepolicies/MachinePolicies-5')

    const save = await screen.findByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    expect(screen.getByText('Every 1 hour', { exact: false })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^Name/ }))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Cloud VMs' } })
    expect(save).toBeEnabled()

    fireEvent.click(save)
    await waitFor(() => expect(savePolicy).toHaveBeenCalledWith({ machinePolicy: expect.objectContaining({ id: 5, name: 'Cloud VMs' }) }))
  })

  it('hides Delete for the default policy', async () => {
    getPolicy.mockResolvedValue({ ...createDefaultMachinePolicy(1), id: 1, name: 'Default Machine Policy', isDefault: true })
    renderAt('/Spaces-1/infrastructure/machinepolicies/MachinePolicies-1')

    await screen.findByText('Default')
    expect(screen.queryByLabelText('More actions')).not.toBeInTheDocument()
  })

  it('shows an inline name error instead of saving a nameless new policy', async () => {
    renderAt('/Spaces-1/infrastructure/machinepolicies/new')

    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('Give the policy a name.')).toBeInTheDocument()
    expect(savePolicy).not.toHaveBeenCalled()
  })
})
