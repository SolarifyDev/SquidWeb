import { createRef } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DeployPackageEditor } from './DeployPackageEditor'
import type { StepEditorHandle } from '../shared/StepEditorTypes'

const getExternalFeeds = vi.fn()

vi.mock('pages/apis/externalFeed', async (importOriginal) => ({
  ...(await importOriginal<typeof import('pages/apis/externalFeed')>()),
  getExternalFeeds: (...args: unknown[]) => getExternalFeeds(...args),
  searchExternalFeedPackages: () => Promise.resolve({ packages: [] }),
}))
vi.mock('pages/apis/channel', async (importOriginal) => ({ ...(await importOriginal<typeof import('pages/apis/channel')>()), getChannels: () => Promise.resolve({ count: 0, channels: [] }) }))
vi.mock('pages/apis/environment', async (importOriginal) => ({ ...(await importOriginal<typeof import('pages/apis/environment')>()), getEnvironments: () => Promise.resolve({ count: 0, environments: [] }) }))
vi.mock('../shared/TargetTagSelect', () => ({ TargetTagSelect: () => null }))

const feed = (id: number, feedType: string, name: string) => ({ id, feedType, feedUri: '', username: '', name, slug: name, packageAcquisitionLocationOptions: [], spaceId: 1 })

describe('deploy package feed picker', () => {
  beforeEach(() => {
    getExternalFeeds.mockResolvedValue({ count: 2, externalFeeds: [feed(1, 'BuiltIn', 'Built-in feed'), feed(2, 'NuGet', 'NuGet Feed')] })
  })

  it('stillOffersTheBuiltInFeed_EvenThoughTheExternalFeedsPageHidesIt', async () => {
    render(<DeployPackageEditor ref={createRef<StepEditorHandle>()} step={null} processId={11} projectId={3} spaceId="1" stepIndex={0} onSave={vi.fn()} />)
    await waitFor(() => expect(getExternalFeeds).toHaveBeenCalled())

    const section = screen.getByText('Package feed').parentElement as HTMLElement
    fireEvent.mouseDown(within(section).getByRole('combobox'))

    expect(await screen.findByText('Built-in feed')).toBeInTheDocument()
    expect(screen.getByText('NuGet Feed')).toBeInTheDocument()
  })
})
