import type { GetProjectSummariesResponseData, ProjectDashboardItem } from 'pages/apis/project';
import { activeFilterCount, buildProjectGroups, cellTimeLabel, deploymentsByCell, hasDeploymentsInFlight, pageGroups, projectCount, projectInitials, projectNameProblem, projectTone } from './projectsModel';

const item = (projectId: number, environmentId: number, state: string, completedTime: string | null, releaseVersion = '1.0.0'): ProjectDashboardItem => ({ projectId, environmentId, state, completedTime, releaseVersion, hasWarningsOrErrors: false, deploymentId: 1 });

const project = (id: number, name: string, projectGroupId: number) => ({ id, name, slug: name.toLowerCase().replace(/\s+/g, '-'), isDisabled: false, projectGroupId });

const data: GetProjectSummariesResponseData = {
  environments: [{ id: 1, name: 'TEST' }, { id: 2, name: 'PRD' }],
  groups: [
    { id: 10, name: 'Solar', description: '', slug: 'solar', environmentIds: [1, 2], projects: [project(1, 'Squid Engine', 10), project(2, 'Checkout Service', 10)] },
    { id: 20, name: 'Payments', description: '', slug: 'payments', environmentIds: [2], projects: [project(3, 'Ledger', 20)] },
    { id: 30, name: 'Empty', description: '', slug: 'empty', environmentIds: [1], projects: [] },
  ],
  items: [item(1, 1, 'Success', '2026-11-01T00:00:00Z', '1.0.0'), item(1, 1, 'Failed', '2026-11-02T00:00:00Z', '1.0.1'), item(2, 2, 'Executing', null, '2.0.0')],
};

const noFilter = { query: '', groupIds: [], environmentIds: [] };

describe('deploymentsByCell', () => {
  it('orders each cell newest first, with running deployments on top', () => {
    const cells = deploymentsByCell([...data.items, item(1, 1, 'Executing', null, '1.0.2')]);

    expect(cells.get('1-1')?.map((entry) => entry.releaseVersion)).toEqual(['1.0.2', '1.0.1', '1.0.0']);
  });
})

describe('buildProjectGroups', () => {
  it('builds one row per project with a cell per group environment', () => {
    const groups = buildProjectGroups(data, noFilter);

    expect(groups.map((group) => group.name)).toEqual(['Solar', 'Payments', 'Empty']);
    expect(groups[0].environments.map((environment) => environment.name)).toEqual(['TEST', 'PRD']);
    expect(groups[0].rows[0].cells[1].map((entry) => entry.releaseVersion)).toEqual(['1.0.1', '1.0.0']);
    expect(groups[1].rows[0].cells).toEqual({ 2: [] });
  });

  it.each([
    ['checkout', ['Solar'], [['Checkout Service']]],
    ['payments', ['Payments'], [['Ledger']]],
    ['nothing', [], []],
  ])('query %s → groups %j', (query, groupNames, rowNames) => {
    const groups = buildProjectGroups(data, { ...noFilter, query });

    expect(groups.map((group) => group.name)).toEqual(groupNames);
    expect(groups.map((group) => group.rows.map((row) => row.name))).toEqual(rowNames);
  });

  it('limits groups and environment columns', () => {
    const groups = buildProjectGroups(data, { query: '', groupIds: [10], environmentIds: [2] });

    expect(groups.map((group) => group.name)).toEqual(['Solar']);
    expect(groups[0].environments.map((environment) => environment.name)).toEqual(['PRD']);
  });
});

describe('pageGroups', () => {
  const groups = buildProjectGroups(data, noFilter);

  it.each([
    [1, 2, [['Solar', 2]]],
    [2, 2, [['Payments', 1], ['Empty', 0]]],
    [1, 50, [['Solar', 2], ['Payments', 1], ['Empty', 0]]],
  ])('page %s of size %s', (page, size, expected) => {
    expect(pageGroups(groups, page, size).map((group) => [group.name, group.rows.length])).toEqual(expected);
  });

  it('splits a group across pages', () => {
    expect(pageGroups(groups, 2, 1).map((group) => group.rows.map((row) => row.name))).toEqual([['Checkout Service']]);
    expect(projectCount(groups)).toBe(3);
  });
});

describe('helpers', () => {
  it.each([
    ['Checkout Service', 'CS'],
    ['squid', 'SQ'],
    ['my_api-server', 'MA'],
    ['  ', '?'],
  ])('initials of %j → %s', (name, expected) => {
    expect(projectInitials(name)).toBe(expected);
  });

  it('gives a project the same colour every time', () => {
    expect(projectTone('Checkout Service')).toBe(projectTone('Checkout Service'));
  });

  it.each([
    ['Pending', null, 'Queued'],
    ['Executing', null, 'Deploying…'],
    ['Cancelling', null, 'Cancelling…'],
    ['Paused', null, 'Waiting for response'],
    ['Success', '2026-11-01T00:00:00Z', 'rel:2026-11-01T00:00:00Z'],
  ])('%s → %s', (state, completed, expected) => {
    expect(cellTimeLabel(item(1, 1, state, completed), (iso) => `rel:${iso}`)).toBe(expected);
  });

  it('detects deployments in flight and counts active filters', () => {
    expect(hasDeploymentsInFlight(data.items)).toBe(true);
    expect(hasDeploymentsInFlight([data.items[0]])).toBe(false);
    expect(hasDeploymentsInFlight([item(1, 1, 'Paused', null)])).toBe(true);
    expect(activeFilterCount({ query: 'x', groupIds: [1], environmentIds: [] })).toBe(1);
  });

  it.each([
    ['', 'Give the project a name.'],
    ['checkout service', 'A project named “checkout service” already exists.'],
    ['New one', null],
  ])('name %j → %s', (name, expected) => {
    expect(projectNameProblem(name, ['Checkout Service'])).toBe(expected);
  });
});
