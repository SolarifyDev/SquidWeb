import { act, render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { LoadingStats } from 'utils/loadingProgress'
import TopProgressBar from './TopProgressBar'

const requests = vi.hoisted(() => ({ report: (_stats: { inFlight: number; started: number; settled: number }) => {} }))

vi.mock('utils/request', () => ({
  subscribeInFlight: (listener: (stats: LoadingStats) => void) => { requests.report = listener; return () => {} },
}))

function setup() {
  const { container } = render(<MemoryRouter><TopProgressBar /></MemoryRouter>)
  const track = container.querySelector<HTMLElement>('.sq-progress-track')!
  const beam = container.querySelector<HTMLElement>('.sq-progress-beam')!

  return { track, filled: () => Number(/scaleX\(([\d.]+)\)/.exec(beam.style.transform)?.[1]) }
}

const report = (stats: LoadingStats) => act(() => requests.report(stats))
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })

describe('TopProgressBar', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] }) })
  afterEach(() => { vi.useRealTimers() })

  it('stays hidden for a request that answers at once', () => {
    const { track } = setup()
    report({ inFlight: 1, started: 1, settled: 0 })
    wait(100)
    report({ inFlight: 0, started: 1, settled: 1 })
    wait(1000)

    expect(track.style.opacity).toBe('0')
  })

  it('keeps moving while a request takes long, and leaves once it is answered', () => {
    const { track, filled } = setup()
    report({ inFlight: 1, started: 1, settled: 0 })
    wait(600)
    const early = filled()
    expect(track.style.opacity).toBe('1')

    wait(600)
    expect(filled()).toBeGreaterThan(early)

    report({ inFlight: 0, started: 1, settled: 1 })
    wait(400)
    expect(filled()).toBe(1)

    wait(400)
    expect(track.style.opacity).toBe('0')

    wait(400)
    expect(filled()).toBe(0)
  })

  it('does nothing while the app is idle', () => {
    setup()
    wait(2000)

    expect(vi.getTimerCount()).toBe(0)
  })
})
