import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Modal } from 'antd'
import { ApiError } from 'utils/request'
import CertificatesPage from './index'

const deleteCertificates = vi.fn()

vi.mock('pages/apis/certificate', () => ({
  getCertificates: () => Promise.resolve({ count: 1, certificates: [{ id: 3, name: 'cluster-ca', notes: '', certificateDataFormat: 1, thumbprint: 'AB', subjectCommonName: 'ca', subjectDistinguishedName: 'CN=ca', environmentIds: [], subjectAlternativeNames: [], notAfter: '2030-01-01', notBefore: '2020-01-01' }] }),
  createCertificate: vi.fn(),
  deleteCertificates: (...args: unknown[]) => deleteCertificates(...args),
}))
vi.mock('pages/apis/environment', () => ({ getEnvironments: () => Promise.resolve({ count: 0, environments: [] }) }))

async function deleteTheCertificate() {
  render(<MemoryRouter><CertificatesPage /></MemoryRouter>)

  fireEvent.click(await screen.findByText('cluster-ca'))
  fireEvent.click(await screen.findByRole('button', { name: 'Overflow Menu Button' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Delete' }))
}

describe('delete certificate', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    Modal.destroyAll()
    document.body.innerHTML = ''
  })

  it('inUse_ShowsTheServersMessageInADialog', async () => {
    deleteCertificates.mockRejectedValue(new ApiError("Cannot delete: Certificate 3 is used by deployment target 'k8s-prod' (ID 12). Remove or change those references first.", 409, 200))

    await deleteTheCertificate()

    expect((await screen.findAllByText('Still in use — not deleted')).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Certificate 3 is used by deployment target 'k8s-prod'/).length).toBeGreaterThan(0)
  })

  it('notInUse_DeletesIt', async () => {
    deleteCertificates.mockResolvedValue({ failIds: [] })

    await deleteTheCertificate()

    await waitFor(() => expect(deleteCertificates).toHaveBeenCalledWith({ ids: [3] }))
    expect(screen.queryByText('Still in use — not deleted')).toBeNull()
  })
})
