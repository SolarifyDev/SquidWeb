import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Modal } from 'antd'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ServerHttps } from 'pages/apis/serverHttps'
import DeploymentTargetDetailPage from './detail'

const api = vi.hoisted(() => ({ getServerHttps: vi.fn(), turnOnServerHttps: vi.fn(), turnOffServerHttps: vi.fn() }))
const allowed = vi.hoisted(() => ({ value: true }))
const target = vi.hoisted(() => ({ style: 'TentaclePolling' }))

vi.mock('pages/apis/serverHttps', () => api)
vi.mock('contexts/PermissionContext', () => ({ usePermissions: () => ({ hasPermission: () => allowed.value, loaded: true, permissions: [] }) }))
vi.mock('pages/apis/machine', async (importActual) => ({
  ...(await importActual<typeof import('pages/apis/machine')>()),
  getMachines: () => Promise.resolve({ count: 1, machines: [{ id: 41, name: 'web-01', isDisabled: false, roles: ['web'], environmentIds: [1], endpoint: JSON.stringify({ CommunicationStyle: target.style }), spaceId: 1, healthStatus: 'Healthy' }] }),
  getMachineUpgradeEvents: () => Promise.resolve({ machineId: 41, events: [] }),
}))
vi.mock('pages/apis/environment', () => ({ getEnvironments: () => Promise.resolve({ count: 1, environments: [{ id: 1, name: 'Production' }] }) }))
vi.mock('pages/apis/deploymentAccount', async (importActual) => ({ ...(await importActual<typeof import('pages/apis/deploymentAccount')>()), getDeploymentAccounts: () => Promise.resolve({ count: 0, deploymentAccounts: [] }) }))
vi.mock('pages/apis/targetTag', () => ({ getTargetTags: () => Promise.resolve({ targetTags: [] }) }))
vi.mock('pages/apis/events', async (importActual) => ({ ...(await importActual<typeof import('pages/apis/events')>()), getEvents: () => Promise.resolve({ events: [] }) }))

const show = (https: ServerHttps | null) => {
  api.getServerHttps.mockResolvedValue(https)

  return render(
    <MemoryRouter initialEntries={['/Spaces-1/deployment/targets/41/settings']}>
      <Routes><Route path="/Spaces-1/deployment/targets/:targetId/:tab?" element={<DeploymentTargetDetailPage />} /></Routes>
    </MemoryRouter>,
  )
}

const open = async () => fireEvent.click(await screen.findByRole('button', { name: /Https addresses/ }))
const on: ServerHttps = { state: 'on', baseDomain: 'apps.example.com', names: ['blog.apps.example.com', 'shop.apps.example.com'] }

describe('https addresses of a server', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    allowed.value = true
    target.style = 'TentaclePolling'
    api.turnOnServerHttps.mockResolvedValue({ state: 'starting' })
    api.turnOffServerHttps.mockResolvedValue({ state: 'stopping' })
  })

  // A dialog that closes stays in the page for a moment.
  afterEach(() => {
    act(() => Modal.destroyAll())
    cleanup()
    document.body.replaceChildren()
  })

  it.each([
    ['TentaclePolling', null, 1],
    ['KubernetesAgent', { state: 'off' } as ServerHttps, 0],
  ])('AnOlderSquid_OrATargetWithoutApps_ShowsNothing (%s)', async (style, answer, asked) => {
    target.style = style
    show(answer)

    await screen.findByText('Container Options')
    await waitFor(() => expect(api.getServerHttps).toHaveBeenCalledTimes(asked))

    expect(screen.queryByText('Https addresses')).not.toBeInTheDocument()
  })

  it('TurningOn_NeedsTheYes_AndSendsTheDomain', async () => {
    show({ state: 'off' })
    await open()

    fireEvent.change(screen.getByLabelText('Domain for the apps'), { target: { value: ' apps.example.com ' } })
    expect(screen.getByRole('button', { name: 'Turn on' })).toBeDisabled()
    expect(screen.getByText(/Docker opens them also where ufw closes them/)).toBeInTheDocument()
    expect(screen.getByText(/public certificate logs for good/)).toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('I agree to this'))
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }))

    await waitFor(() => expect(api.turnOnServerHttps).toHaveBeenCalledWith(41, { baseDomain: 'apps.example.com', accepted: true }))
    await waitFor(() => expect(api.getServerHttps).toHaveBeenCalledTimes(2))
  })

  it('WithTheIpAddress_ItSaysWhoseServiceThatIs', async () => {
    show({ state: 'off' })
    await open()

    fireEvent.click(screen.getByLabelText('Use the server’s IP address'))
    fireEvent.change(screen.getByLabelText('Public IP address of this server'), { target: { value: '198.12.34.56' } })
    expect(screen.getByText(/depend on sslip.io, a service of somebody else/)).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('I agree to this'))
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }))

    await waitFor(() => expect(api.turnOnServerHttps).toHaveBeenCalledWith(41, { publicIp: '198.12.34.56', accepted: true }))
  })

  it('WhatTheServerRefuses_IsSaid_AndTheFormStays', async () => {
    api.turnOnServerHttps.mockRejectedValue(new Error('no'))
    show({ state: 'off' })
    await open()

    fireEvent.change(screen.getByLabelText('Domain for the apps'), { target: { value: 'x' } })
    fireEvent.click(screen.getByLabelText('I agree to this'))
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }))

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByLabelText('Domain for the apps')).toHaveValue('x')
  })

  it('AServerThatCannotHaveItNow_SaysWhy', async () => {
    show({ state: 'off', refusal: 'Squid cannot reach it.' })
    await open()

    expect(screen.getByText('It cannot be turned on now. Squid cannot reach it.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Turn on' })).not.toBeInTheDocument()
  })

  it('WhileItIsWorking_ItAsksAgain_UntilItIsDone', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      show({ state: 'starting', baseDomain: 'apps.example.com' })
      await open()
      expect(screen.getByRole('status')).toHaveTextContent('Squid is setting it up on web-01')

      api.getServerHttps.mockResolvedValue(on)
      await act(() => vi.advanceTimersByTimeAsync(3_100))
      expect(await screen.findByText('shop.apps.example.com')).toHaveAttribute('href', 'https://shop.apps.example.com')

      const asked = api.getServerHttps.mock.calls.length
      await act(() => vi.advanceTimersByTimeAsync(10_000))
      expect(api.getServerHttps).toHaveBeenCalledTimes(asked)
    } finally {
      vi.useRealTimers()
    }
  })

  it('AfterAFailure_ItSaysWhatHelps_AndTriesTheSameDomainAgain', async () => {
    show({ state: 'failed', baseDomain: 'apps.example.com', message: 'Port 80 on the server is already used by nginx.' })
    await open()

    expect(screen.getByRole('alert')).toHaveTextContent('already used by nginx')
    expect(screen.getByLabelText('Domain for the apps')).toHaveValue('apps.example.com')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Give back ports 80 and 443' })).toBeEnabled()
  })

  it.each([
    [{ ...on, message: 'The web server does not run.' }, 'On, with a problem', 'Try again', false],
    [{ ...on, hasNewerWebServer: true }, 'On, under apps.example.com', 'Change to the newer version', true],
    [{ ...on, message: 'The newer web server did not start.', hasNewerWebServer: true }, 'On, with a problem', 'Try again', true],
  ])('WhileItIsOn_AProblemOrANewerVersion_IsSaid_AndOneClickIsEnough (%#)', async (https, summary, button, newer) => {
    show(https)
    expect(await screen.findByText(summary)).toBeInTheDocument()
    await open()

    if (https.message) expect(screen.getByRole('alert')).toHaveTextContent(https.message)
    else expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText(/do not answer for some seconds/) !== null).toBe(newer)
    expect(screen.queryByLabelText('Domain for the apps')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: button }))
    await waitFor(() => expect(api.turnOnServerHttps).toHaveBeenCalledWith(41, { baseDomain: 'apps.example.com', accepted: true }))
    await waitFor(() => expect(api.getServerHttps).toHaveBeenCalledTimes(2))
  })

  it.each([
    [on, true],
    [{ ...on, hasNewerWebServer: true }, false],
    [{ ...on, hasNewerWebServer: true, refusal: 'Squid cannot reach it.' }, true],
  ])('ThereIsNothingToClick_WhenAllIsWell_OrTheyMayNot_OrTheServerCannot (%#)', async (https, mayEdit) => {
    allowed.value = mayEdit
    show(https)
    await open()

    expect(screen.queryByRole('button', { name: /Try again|Change to the newer version/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/Squid cannot reach it/) !== null).toBe('refusal' in https)
  })

  it('WhenSquidLastLooked_IsSaid', async () => {
    show({ ...on, checkedDate: new Date(Date.now() - 20 * 60_000).toISOString() })
    await open()

    expect(screen.getByText(/Squid last looked at it 20 min/)).toBeInTheDocument()
  })

  it('GivingBackThePorts_NamesWhatStops_BeforeAnythingHappens', async () => {
    show(on)
    await open()

    fireEvent.click(screen.getByRole('button', { name: 'Give back ports 80 and 443' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('shop.apps.example.com')).toBeInTheDocument()
    expect(within(dialog).getByText('blog.apps.example.com')).toBeInTheDocument()
    expect(api.turnOffServerHttps).not.toHaveBeenCalled()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Give back the ports' }))
    await waitFor(() => expect(api.turnOffServerHttps).toHaveBeenCalledWith(41))
  })

  it('WhoMayNotEditTheServer_SeesTheNames_AndNoButton', async () => {
    allowed.value = false
    show(on)
    await open()

    expect(screen.getByText('shop.apps.example.com')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Give back ports 80 and 443' })).not.toBeInTheDocument()
  })

  it.each([
    [on, true],
    [{ state: 'off' } as ServerHttps, false],
    [null, false],
  ])('DeletingTheServer_SaysThatTheWebServerStays (%#)', async (https, said) => {
    show(https)
    fireEvent.click(await screen.findByRole('button', { name: /more|actions/i }))
    fireEvent.click(await screen.findByText('Delete'))

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Deployments and runbooks will no longer run on it.')
    expect(dialog.textContent?.includes('keeps ports 80 and 443')).toBe(said)
  })
})
