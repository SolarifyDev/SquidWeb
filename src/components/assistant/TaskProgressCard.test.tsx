import { act, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getServerTaskDetails, type ServerTaskDetailsDto } from 'pages/apis/serverTask'
import { followLive, type FollowLiveRequest } from 'utils/followLive'
import ThreadView from './ThreadView'
import type { ThreadEntry } from './thread'

vi.mock('pages/apis/serverTask', () => ({ getServerTaskDetails: vi.fn(), serverTaskEventsPath: (id: number) => `/v2/tasks/${id}/events` }))
vi.mock('utils/followLive', () => ({ followLive: vi.fn(), pause: () => new Promise(() => {}) }))

const node = (id: number, status: number, more: object = {}) => ({ id, parentId: 1, name: `Step name ${id}`, nodeType: 1, status, startedAt: '2026-01-01T00:00:00Z', endedAt: status === 1 ? null : '2026-01-01T00:00:05Z', sortOrder: id - 1, logElements: [], children: [], ...more })
const line = (n: number, activityNodeId: number, messageText = `line ${n}`) => ({ id: n, sequenceNumber: n, category: 0, messageText, detail: null, source: null, occurredAt: '2026-01-01T00:00:01Z', activityNodeId })
const details = (state: string, children: object[]) => ({
  task: { id: 42, name: 'Deploy Shop release 1.2.0 to Production', state, isImported: false, startTime: '2026-01-01T00:00:00Z', completedTime: state === 'Executing' ? null : '2026-01-01T00:00:09Z' },
  activityLogs: [{ ...node(1, 1), parentId: null, nodeType: 0, children }],
  lastSequenceNumber: 1,
}) as unknown as ServerTaskDetailsDto

const waitCall = (key: string, taskId?: number): ThreadEntry => ({ key, kind: 'tool', name: 'squid_wait_task', status: 'running', taskId })
const show = (entries: ThreadEntry[]) => render(<ThreadView entries={entries} working={false} />)
const card = () => screen.findByTestId('task-card')

let streams: FollowLiveRequest[]
const send = (name: 'change' | 'finished', data: object) => act(async () => streams[0].onEvent(name, data))

describe('TaskProgressCard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    streams = []
    vi.mocked(getServerTaskDetails).mockResolvedValue(details('Executing', [node(2, 2), node(3, 1)]))
    vi.mocked(followLive).mockImplementation((request) => new Promise(() => { streams.push(request) }))
  })

  it('follows the task a call waits for, step by step, down to its newest line', async () => {
    show([waitCall('a', 42)])
    const shown = await card()

    expect(shown).toHaveAccessibleName('Deploy Shop release 1.2.0 to Production')
    expect(within(shown).getAllByRole('listitem').map((item) => item.dataset.status)).toEqual(['Success', 'Running'])
    await waitFor(() => expect(streams).toHaveLength(1))

    await send('change', { steps: [node(3, 2), node(4, 1)], lines: [line(2, 3, 'older'), line(3, 4, '<b>newest</b>')] })

    expect(within(shown).getAllByRole('listitem').map((item) => item.dataset.status)).toEqual(['Success', 'Success', 'Running'])
    expect(within(shown).getByText('<b>newest</b>')).toBeInTheDocument()
    expect(within(shown).queryByText('older')).toBeNull()

    await send('finished', { state: { state: 'Success', completedTime: '2026-01-01T00:00:09Z' }, steps: [node(4, 2)] })

    expect(shown).toHaveAttribute('data-tone', 'success')
    expect(within(shown).queryByText('<b>newest</b>')).toBeNull()
    expect(getServerTaskDetails).toHaveBeenCalledTimes(1)
  })

  it('shows no step as running once the deployment failed', async () => {
    show([waitCall('a', 42)])
    const shown = await card()
    await waitFor(() => expect(streams).toHaveLength(1))

    await send('finished', { state: { state: 'Failed', completedTime: '2026-01-01T00:00:09Z' } })

    expect(within(shown).getAllByRole('listitem').map((item) => item.dataset.status)).toEqual(['Success', 'Failed'])
  })

  it('shows a task once, however often it is waited for, and no card for a call that waits for none', async () => {
    show([waitCall('a', 42), waitCall('b', 42), { key: 'm', kind: 'assistant', text: 'Still running.' }, waitCall('c', 42), waitCall('d')])

    await card()

    expect(screen.getAllByTestId('task-card')).toHaveLength(1)
    expect(getServerTaskDetails).toHaveBeenCalledTimes(1)
  })

  it('keeps a long deployment short: the latest steps, and how many came before', async () => {
    vi.mocked(getServerTaskDetails).mockResolvedValue(details('Executing', [2, 3, 4, 5, 6, 7].map((id) => node(id, id === 7 ? 1 : 2))))
    show([waitCall('a', 42)])

    const items = within(await card()).getAllByRole('listitem')

    expect(items).toHaveLength(5)
    expect(items[0]).toHaveTextContent('2 earlier steps')
    expect(items[4]).toHaveTextContent('Step name 7')
  })

  it('leaves the conversation without a card when the task cannot be read', async () => {
    vi.mocked(getServerTaskDetails).mockRejectedValue(new Error('403'))
    show([waitCall('a', 42), { key: 'm', kind: 'assistant', text: 'It is running.' }])

    await waitFor(() => expect(getServerTaskDetails).toHaveBeenCalled())
    await act(async () => {})

    expect(screen.queryByTestId('task-card')).toBeNull()
    expect(screen.getByText('It is running.')).toBeInTheDocument()
  })

  it('stays in sight as it grows, unless the person scrolled up', async () => {
    const toEnd = vi.fn()
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(toEnd)
    const scroller = document.createElement('div')
    Object.defineProperties(scroller, { scrollHeight: { value: 1000 }, clientHeight: { value: 200 } })
    scroller.scrollTop = 800

    render(<ThreadView entries={[waitCall('a', 42)]} working={false} scrollRef={{ current: scroller }} />)
    await card()
    await waitFor(() => expect(streams).toHaveLength(1))

    toEnd.mockClear()
    await send('change', { steps: [node(4, 1)] })
    expect(toEnd).toHaveBeenCalledTimes(1)

    act(() => { scroller.scrollTop = 100; scroller.dispatchEvent(new Event('scroll')) })
    toEnd.mockClear()
    await send('change', { steps: [node(5, 1)] })
    expect(toEnd).not.toHaveBeenCalled()
  })
})
