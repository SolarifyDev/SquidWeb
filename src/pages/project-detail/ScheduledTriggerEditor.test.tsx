import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { axiosInstance } from 'utils/request'
import ProjectTriggers from './ProjectTriggers'
import { firstPhaseEnvironmentIds, formatScheduledNextDue, getTimeZoneOptions, scheduledActions, scheduledConfiguration, scheduledFormValues, type ScheduleFields } from './scheduledTrigger'

const { canCreateRelease } = vi.hoisted(() => ({ canCreateRelease: vi.fn(() => true) }))
vi.mock('contexts/PermissionContext', () => ({
  usePermissions: () => ({ hasPermission: (permission: string) => permission === 'ReleaseCreate' ? canCreateRelease() : ['ProjectEdit', 'FeedView', 'DeploymentCreate'].includes(permission), loading: false }),
}))

const base = '/v2/project-triggers'
const originalAdapter = axiosInstance.defaults.adapter
const writes = vi.fn()
const zone = { id: 'Asia/Shanghai', displayName: '(UTC+08:00) Asia/Shanghai', standardOffsetMinutes: 480 }
const browserZone = { id: 'Asia/Tokyo', displayName: '(UTC+09:00) Asia/Tokyo', standardOffsetMinutes: 540 }
const trigger = {
  id: 31, projectId: 17, spaceId: 1, name: 'Morning deployment', description: 'Before work',
  isAvailable: true, revision: 2, isDisabled: false, triggerType: 'Scheduled', actionType: 'DeployLatestRelease',
  configuration: {
    schemaVersion: 1, timeZoneId: zone.id, channelId: 4, sourceEnvironmentId: 8, destinationEnvironmentId: 9,
    shouldRedeploy: true, schedule: { type: 'Daily', interval: 'Once', daysOfWeek: ['Monday'], startTime: '09:00:30' },
  },
}
let supportedActions = scheduledActions.map((action) => action.actionType)
let channelListCode = 200
let revision = 2
let triggerActionType = trigger.actionType
let configuration: object | null = trigger.configuration

beforeEach(() => {
  canCreateRelease.mockReturnValue(true)
  const resolved = Intl.DateTimeFormat().resolvedOptions()
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ ...resolved, timeZone: browserZone.id })
  supportedActions = scheduledActions.map((action) => action.actionType)
  channelListCode = 200
  writes.mockReset().mockReturnValue(200)
  revision = 2
  triggerActionType = trigger.actionType
  configuration = trigger.configuration
  axiosInstance.defaults.adapter = async (config) => {
    let data: unknown
    let code = 200
    switch (config.url) {
      case '/v2/projects':
        data = { totalCount: 1, items: [{ id: 17, slug: 'web', spaceId: 1, lifecycleId: 12 }] }
        break
      case base + '/types':
        data = { items: supportedActions.map((actionType) => ({ triggerType: 'Scheduled', actionType })) }
        break
      case '/v2/channels':
        code = channelListCode
        data = config.params.skip === 0
          ? { totalCount: 101, items: [{ id: 4, lifecycleId: null, name: 'Default' }] }
          : { totalCount: 101, items: [{ id: 5, lifecycleId: 13, name: 'Hotfix' }] }
        break
      case '/v2/environments':
        data = { totalCount: 2, items: [{ id: 8, name: 'Test' }, { id: 9, name: 'Production' }] }
        break
      case '/v2/lifecycles':
        data = { totalCount: 2, items: [
          { lifecycle: { id: 12 }, phases: [
            { id: 2, sortOrder: 0, automaticDeploymentTargetIds: [9] },
            { id: 1, sortOrder: 0, optionalDeploymentTargetIds: [8, 10] },
          ] },
          { lifecycle: { id: 13 }, phases: [{ id: 3, sortOrder: 1, automaticDeploymentTargetIds: [9] }] },
        ] }
        break
      case base + '/31/history':
        data = { items: [], totalCount: 0 }
        break
      case base + '/31':
        if (config.method === 'get') {
          data = { ...trigger, actionType: triggerActionType, revision, configuration }
          break
        }
        // Updates and creates return the same revision envelope.
      case base:
        code = writes(JSON.parse(config.data))
        data = { id: 31, revision: ++revision, isDisabled: false, isDeleted: false, executionUserId: 1 }
        break
      default:
        throw Error('Unexpected request ' + config.url)
    }
    return { config, status: 200, statusText: 'OK', headers: {}, data: { data, code, msg: code === 409 ? 'Revision changed' : code === 400 ? 'Validation failed' : 'Success',
      fieldErrors: code === 400 ? [{ field: 'Configuration.Schedule.RunUntil', message: 'Invalid end time for this schedule.' }] : undefined } }
  }
})

afterEach(() => {
  axiosInstance.defaults.adapter = originalAdapter
  vi.restoreAllMocks()
})

function openPage(path: string) {
  return render(<MemoryRouter initialEntries={['/Spaces-1/projects/web/triggers/' + path]}>
    <Routes><Route path="/:spaceId/projects/:projectName/triggers/*" element={<ProjectTriggers />} /></Routes>
  </MemoryRouter>)
}

async function select(label: string, value: string, search?: string) {
  const input = await screen.findByRole('combobox', { name: label })
  fireEvent.mouseDown(input)
  if (search) fireEvent.change(input, { target: { value: search } })
  const dropdown = input.getAttribute('aria-controls')
  const list = document.getElementById(dropdown!)!.closest('.ant-select-dropdown') as HTMLElement
  fireEvent.click(within(list).getByText(value, { selector: '.ant-select-item-option-content' }))
}

it('shows the saved schedule on the details page and opens it for editing', async () => {
  openPage('31')
  expect(await screen.findByRole('heading', { name: trigger.name })).toBeInTheDocument()
  expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'Triggers' }))
    .toHaveAttribute('href', '/Spaces-1/projects/web/triggers')
  expect(within(screen.getByRole('region', { name: 'Overview' })).getByText(trigger.description)).toBeVisible()
  expect(within(screen.getByRole('region', { name: 'Configuration' })).getByText(zone.id)).toBeVisible()
  expect(within(screen.getByRole('region', { name: 'Run history' })).getByRole('button', { name: 'Refresh history' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  expect(await screen.findByRole('heading', { name: `Edit ${trigger.name}` })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('link', { name: 'Trigger details' }))
  expect(await screen.findByRole('heading', { name: trigger.name })).toBeInTheDocument()
})

it('allows deployment-only schedules without granting release creation', async () => {
  canCreateRelease.mockReturnValue(false)
  supportedActions = ['DeployNewRelease', 'DeployLatestReleaseToEnvironment']
  openPage('new/scheduled')
  expect(await screen.findByRole('radio', { name: 'Deploy latest release to environment' })).toBeChecked()
  expect(screen.queryByRole('radio', { name: 'Deploy new release' })).toBeNull()
})

it('creates a scheduled deployment with first-phase targets and clears an invalid target on channel change', async () => {
  openPage('new')
  expect(await screen.findByRole('radio', { name: 'Scheduled' })).toBeChecked()
  fireEvent.click(screen.getByRole('link', { name: 'Configure trigger' }))
  const submit = await screen.findByRole('button', { name: 'Create Trigger' })
  await waitFor(() => expect(submit).toBeEnabled())
  fireEvent.change(screen.getByLabelText('Name', { selector: 'input' }), { target: { value: 'Weekday deployment' } })
  fireEvent.click(screen.getByRole('radio', { name: 'Deploy latest release to environment' }))
  await select('Channel', 'Default')
  await select('Destination environment', 'Test')
  await select('Channel', 'Hotfix')
  fireEvent.click(submit)
  expect(await screen.findByText('Select a destination environment.')).toBeInTheDocument()
  expect(writes).not.toHaveBeenCalled()
  await select('Destination environment', 'Production')
  expect(screen.getByText(browserZone.displayName)).toBeVisible()
  fireEvent.click(screen.getByRole('radio', { name: 'Cron expression' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Cron expression' }), { target: { value: '30 0 9 * * MON-FRI' } })
  fireEvent.click(submit)
  await waitFor(() => expect(writes).toHaveBeenCalledWith({
    projectId: 17, spaceId: 1, name: 'Weekday deployment', description: null, isDisabled: false,
    triggerType: 'Scheduled', actionType: 'DeployLatestReleaseToEnvironment',
    configuration: { schemaVersion: 1, channelId: 5, destinationEnvironmentId: 9, shouldRedeploy: false,
      timeZoneId: browserZone.id, schedule: { type: 'CronExpression', expression: '30 0 9 * * MON-FRI' } },
  }))
})

it('initializes the form with an available action when only one is supported', async () => {
  supportedActions = ['DeployNewRelease']
  openPage('new/scheduled')
  const submit = await screen.findByRole('button', { name: 'Create Trigger' })
  await waitFor(() => expect(submit).toBeEnabled())
  expect(screen.getByText('Deploy new release')).toBeVisible()
  expect(screen.queryByRole('combobox', { name: 'Source environment' })).toBeNull()
  fireEvent.click(screen.getByRole('link', { name: 'Choose a type' }))
  expect(await screen.findByRole('radio', { name: 'Scheduled' })).toBeChecked()
})

it('preserves local edits after a conflict and submits only the selected action and schedule fields', async () => {
  writes.mockReturnValueOnce(409)
  openPage('31/edit')
  const submit = await screen.findByRole('button', { name: 'Save changes' })
  await waitFor(() => expect(submit).toBeEnabled())
  expect(screen.getByLabelText('Start time')).toHaveValue('09:00:30')
  fireEvent.click(screen.getByRole('radio', { name: 'Deploy new release' }))
  fireEvent.click(screen.getByRole('radio', { name: 'Days per month' }))
  fireEvent.click(screen.getByRole('radio', { name: 'Ordinal weekday' }))
  await select('Occurrence', 'Last')
  await select('Weekday', 'Friday')
  fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '18:00' } })
  fireEvent.click(submit)
  expect(await screen.findByText('Review revision 3 before saving your edits.')).toBeVisible()
  expect(screen.getByLabelText('Start time')).toHaveValue('18:00')
  expect(writes).toHaveBeenCalledTimes(1)
  fireEvent.click(submit)
  await waitFor(() => expect(writes).toHaveBeenLastCalledWith({
    projectId: 17, spaceId: 1, name: trigger.name, description: trigger.description, expectedRevision: 3,
    triggerType: 'Scheduled', actionType: 'DeployNewRelease',
    configuration: { schemaVersion: 1, channelId: 4, destinationEnvironmentId: 9, timeZoneId: zone.id,
      schedule: { type: 'DaysPerMonth', on: 'SpecificDayOfWeek', dayOfWeekOrdinal: 'Last', dayOfWeek: 'Friday', startTime: '18:00' } },
  }))
})

it('keeps the stored execution configuration when only the name changes', async () => {
  configuration = {
    schemaVersion: 1, timeZoneId: zone.id, sourceEnvironmentId: 8, destinationEnvironmentId: 9,
    schedule: { type: 'Daily', daysOfWeek: ['Monday'], interval: 'Hours', runAfter: '08:00', runUntil: '12:00' },
  }
  openPage('31/edit')
  const submit = await screen.findByRole('button', { name: 'Save changes' })
  await waitFor(() => expect(submit).toBeEnabled())
  fireEvent.change(screen.getByLabelText('Name', { selector: 'input' }), { target: { value: 'Monday deployment' } })
  fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }))
  expect(screen.getByRole('button', { name: 'Expand Trigger schedule' })).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(screen.getByRole('button', { name: 'Expand all' }))
  expect(screen.getByRole('button', { name: 'Collapse Trigger schedule' })).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Monday deployment')
  fireEvent.click(submit)
  await waitFor(() => expect(writes).toHaveBeenCalledWith(expect.objectContaining({ name: 'Monday deployment', configuration })))
})

it('allows deployment across channels when channel lookup is forbidden', async () => {
  channelListCode = 403
  openPage('new/scheduled')
  const submit = await screen.findByRole('button', { name: 'Create Trigger' })
  await waitFor(() => expect(submit).toBeEnabled())
  fireEvent.change(screen.getByLabelText('Name', { selector: 'input' }), { target: { value: 'Promote across channels' } })
  await select('Source environment', 'Test')
  await select('Destination environment', 'Production')
  await select('Time zone', zone.displayName, zone.id)
  fireEvent.click(screen.getByRole('radio', { name: 'Deploy new release' }))
  expect(submit).toBeDisabled()
  fireEvent.click(screen.getByRole('radio', { name: 'Deploy latest release' }))
  fireEvent.click(submit)
  await waitFor(() => expect(writes).toHaveBeenCalledWith(expect.objectContaining({
    configuration: {
      schemaVersion: 1, timeZoneId: zone.id, sourceEnvironmentId: 8, destinationEnvironmentId: 9, shouldRedeploy: false,
      schedule: { type: 'Daily', daysOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], interval: 'Once', startTime: '09:00' },
    },
  })))
})

it('validates daily windows and displays server field errors while keeping local times', async () => {
  writes.mockReturnValue(400)
  openPage('31/edit')
  const submit = await screen.findByRole('button', { name: 'Save changes' })
  await waitFor(() => expect(submit).toBeEnabled())
  fireEvent.click(screen.getByRole('radio', { name: 'Hours' }))
  const end = screen.getByLabelText('Run until')
  fireEvent.change(screen.getByLabelText('Run after'), { target: { value: '09:00:01' } })
  fireEvent.change(end, { target: { value: '09:00' } })
  fireEvent.click(submit)
  expect(await screen.findByText('The end of the window must be at or after its start.')).toBeInTheDocument()
  expect(writes).not.toHaveBeenCalled()
  fireEvent.change(end, { target: { value: '09:00:01' } })
  fireEvent.click(submit)
  expect(await screen.findByText('Invalid end time for this schedule.')).toBeInTheDocument()
  expect(end).toHaveValue('09:00:01')
  expect(writes).toHaveBeenCalledWith(expect.objectContaining({
    configuration: { ...trigger.configuration, schedule: {
      type: 'Daily', daysOfWeek: ['Monday'], interval: 'Hours', every: 1, runAfter: '09:00:01', runUntil: '09:00:01',
    } },
  }))
})

it('keeps a missing configuration read-only on a direct edit link', async () => {
  configuration = null
  openPage('31/edit')
  expect(await screen.findByText('The trigger configuration is unavailable for editing.')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull()
})

it.each([
  [{ type: 'Daily', interval: 'Hours', every: 2 }, { type: 'Daily', daysOfWeek: ['Monday'], interval: 'Hours', every: 2, runAfter: '09:00', runUntil: '17:00' }],
  [{ type: 'Daily', interval: 'Minutes' }, { type: 'Daily', daysOfWeek: ['Monday'], interval: 'Minutes', every: 1, runAfter: '09:00', runUntil: '17:00' }],
  [{ type: 'DaysPerMonth', on: 'SpecificDate', date: 'Last' }, { type: 'DaysPerMonth', on: 'SpecificDate', date: 'Last', startTime: '09:00' }],
] as [Partial<ScheduleFields>, object][])('serializes the active schedule for %o', (mode, schedule) => {
  const values = { ...scheduledFormValues('DeployLatestRelease'), daysOfWeek: ['Monday', 'Monday'], timeZoneId: zone.id, sourceEnvironmentId: 8, destinationEnvironmentId: 9, ...mode }
  expect(scheduledConfiguration(values)).toEqual({
    schemaVersion: 1, timeZoneId: zone.id, sourceEnvironmentId: 8, destinationEnvironmentId: 9, shouldRedeploy: false, schedule,
  })
})

it('handles unrecognized time zones, formats backend nextDueAt, and includes phases after optional first phases', () => {
  const options = getTimeZoneOptions(['Eastern Standard Time'])
  expect(options).toContainEqual({ id: 'Eastern Standard Time', displayName: 'Eastern Standard Time' })

  expect(formatScheduledNextDue('2026-12-31T09:00:00Z', 'UTC')).toContain('Dec 31, 2026')
  expect(formatScheduledNextDue('2026-12-31T09:00:00Z', 'Eastern Standard Time')).toBeDefined()
  expect(formatScheduledNextDue(null, 'UTC')).toBeUndefined()

  const eligible = firstPhaseEnvironmentIds([
    { id: 1, lifecycleId: 12, name: 'Dev', sortOrder: 0, automaticDeploymentTargetIds: [8], optionalDeploymentTargetIds: [], minimumEnvironmentsBeforePromotion: 0, isOptionalPhase: true, isPriorityPhase: false },
    { id: 2, lifecycleId: 12, name: 'Test', sortOrder: 1, automaticDeploymentTargetIds: [], optionalDeploymentTargetIds: [9], minimumEnvironmentsBeforePromotion: 1, isOptionalPhase: false, isPriorityPhase: false },
    { id: 3, lifecycleId: 12, name: 'Prod', sortOrder: 2, automaticDeploymentTargetIds: [10], optionalDeploymentTargetIds: [], minimumEnvironmentsBeforePromotion: 1, isOptionalPhase: false, isPriorityPhase: false },
  ])
  expect([...eligible]).toEqual([8, 9])
})

it('preserves useDefaultReleaseVersioning only for DeployNewRelease and strips it when switching actions', () => {
  const base = {
    ...scheduledFormValues('DeployNewRelease'),
    daysOfWeek: ['Monday'],
    timeZoneId: zone.id,
    channelId: 4,
    destinationEnvironmentId: 9,
  }
  const withoutFlag = scheduledConfiguration(base)
  expect('useDefaultReleaseVersioning' in withoutFlag).toBe(false)

  const withFlag = scheduledConfiguration({ ...base, useDefaultReleaseVersioning: true })
  expect(withFlag).toMatchObject({ useDefaultReleaseVersioning: true })

  const deployLatest = scheduledConfiguration({
    ...base,
    actionType: 'DeployLatestRelease',
    sourceEnvironmentId: 8,
    useDefaultReleaseVersioning: true,
  })
  expect('useDefaultReleaseVersioning' in deployLatest).toBe(false)

  const deployLatestToEnv = scheduledConfiguration({
    ...base,
    actionType: 'DeployLatestReleaseToEnvironment',
    useDefaultReleaseVersioning: true,
  })
  expect('useDefaultReleaseVersioning' in deployLatestToEnv).toBe(false)
})

it('echoes and preserves useDefaultReleaseVersioning when editing a DeployNewRelease trigger', async () => {
  triggerActionType = 'DeployNewRelease'
  configuration = {
    schemaVersion: 1,
    timeZoneId: zone.id,
    channelId: 4,
    destinationEnvironmentId: 9,
    useDefaultReleaseVersioning: true,
    schedule: { type: 'Daily', interval: 'Once', daysOfWeek: ['Monday'], startTime: '09:00' },
  }
  openPage('31/edit')
  const submit = await screen.findByRole('button', { name: 'Save changes' })
  await waitFor(() => expect(submit).toBeEnabled())

  const toggle = screen.getByRole('switch', { name: 'Use default Squid release versioning' })
  expect(toggle).toBeChecked()

  fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '10:00' } })
  fireEvent.click(submit)
  await waitFor(() => expect(writes).toHaveBeenCalledWith(expect.objectContaining({
    actionType: 'DeployNewRelease',
    configuration: expect.objectContaining({ useDefaultReleaseVersioning: true }),
  })))
})

it('removes useDefaultReleaseVersioning when switching away from DeployNewRelease', async () => {
  triggerActionType = 'DeployNewRelease'
  configuration = {
    schemaVersion: 1,
    timeZoneId: zone.id,
    channelId: 4,
    destinationEnvironmentId: 9,
    useDefaultReleaseVersioning: true,
    schedule: { type: 'Daily', interval: 'Once', daysOfWeek: ['Monday'], startTime: '09:00' },
  }
  openPage('31/edit')
  const submit = await screen.findByRole('button', { name: 'Save changes' })
  await waitFor(() => expect(submit).toBeEnabled())
  fireEvent.click(screen.getByRole('radio', { name: 'Deploy latest release to environment' }))
  expect(screen.queryByRole('switch', { name: 'Use default Squid release versioning' })).toBeNull()
  await select('Destination environment', 'Test')
  fireEvent.click(submit)
  await waitFor(() => expect(writes).toHaveBeenCalledTimes(1))
  const payload = writes.mock.calls[0][0] as { actionType: string; configuration: Record<string, unknown> }
  expect(payload.actionType).toBe('DeployLatestReleaseToEnvironment')
  expect('useDefaultReleaseVersioning' in payload.configuration).toBe(false)
})
