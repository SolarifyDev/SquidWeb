import { act, renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { MachineDto } from 'pages/apis/machine'
import { useTentacleUpgrade } from './useTargetDetail'

const getInfo = vi.fn()
vi.mock('pages/apis/machine', async (importActual) => ({ ...(await importActual<typeof import('pages/apis/machine')>()), getMachineUpgradeInfo: () => getInfo() }))

const machine = { id: 12, endpoint: JSON.stringify({ CommunicationStyle: 'TentaclePolling' }) } as MachineDto
const deps = (active: boolean) => ({ machine, refreshMachine: vi.fn(), checkHealth: vi.fn(), showEvents: vi.fn(), events: { active, start: vi.fn(), stop: vi.fn(), setTargetVersion: vi.fn() } })

it('offersTheUpgradeAgain_AfterOneThatWentBack', async () => {
  getInfo.mockResolvedValue({ currentVersion: '1.9.15', canUpgrade: false })
  const { result, rerender } = renderHook((props: ReturnType<typeof deps>) => useTentacleUpgrade(props), { initialProps: deps(true) })
  await act(async () => {})
  expect(result.current.info?.canUpgrade).toBe(false)

  getInfo.mockResolvedValue({ currentVersion: '1.9.14', canUpgrade: true })
  rerender(deps(false))
  await act(async () => {})

  expect(result.current.info?.canUpgrade).toBe(true)
})
