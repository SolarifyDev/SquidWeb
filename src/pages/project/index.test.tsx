import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProjectsPage from './index';

const getProjectSummaries = vi.fn();
const createProject = vi.fn();
const getAllProjectGroups = vi.fn();
const createProjectGroup = vi.fn();

vi.mock('pages/apis/project', () => ({
  getProjectSummaries: (...args: unknown[]) => getProjectSummaries(...args),
  createProject: (...args: unknown[]) => createProject(...args),
}));
vi.mock('pages/apis/lifecycle', () => ({ getLifecycles: () => Promise.resolve({ count: 1, lifecycles: [{ id: 4, name: 'Default', phases: [{ id: 1, name: 'TEST', sortOrder: 0, isOptionalPhase: false }] }] }) }));
vi.mock('pages/apis/projectGroup', () => ({
  getAllProjectGroups: (...args: unknown[]) => getAllProjectGroups(...args),
  createProjectGroup: (...args: unknown[]) => createProjectGroup(...args),
}));

const summaries = {
  environments: [{ id: 1, name: 'TEST' }, { id: 2, name: 'PRD' }],
  groups: [
    { id: 10, name: 'Solar', description: '', slug: 'solar', environmentIds: [1, 2], projects: [{ id: 1, name: 'Squid Engine', slug: 'squid', isDisabled: false, projectGroupId: 10 }, { id: 2, name: 'Checkout Service', slug: 'checkout-service', isDisabled: false, projectGroupId: 10 }] },
  ],
  items: [{ projectId: 1, environmentId: 1, releaseVersion: '1.0.6', deploymentId: 8, channelId: 1, channelName: 'Default', state: 'Success', completedTime: '2026-11-12T09:02:00Z', hasWarningsOrErrors: false }],
};

function renderPage(url = '/Spaces-1/projects') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/Spaces-1/projects" element={<ProjectsPage />} />
        <Route path="/Spaces-1/projects/:name/*" element={<div>project page</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('Projects page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage?.clear?.();
    getProjectSummaries.mockResolvedValue(summaries);
    getAllProjectGroups.mockResolvedValue([{ id: 10, name: 'Solar', description: '', slug: 'solar', spaceId: 1 }]);
  });

  it('shows each group as a project × environment grid with links to deployments', async () => {
    renderPage();

    expect(await screen.findByText('Squid Engine')).toBeInTheDocument();
    expect(screen.getByText('1.0.6').closest('a')?.getAttribute('href')).toBe('/Spaces-1/projects/squid/releases/1.0.6/deployments/8');
    expect(screen.getByText('Checkout Service').closest('a')?.getAttribute('href')).toBe('/Spaces-1/projects/checkout-service');
    expect(screen.getAllByText('Not deployed')).toHaveLength(3);
    expect(screen.getByText('2 projects')).toBeInTheDocument();
  });

  it('filters from the URL query and offers to clear a filter that matches nothing', async () => {
    renderPage('/Spaces-1/projects?q=zzz');

    expect(await screen.findByText('Nothing matches “zzz”')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Clear filter'));
    expect(await screen.findByText('Squid Engine')).toBeInTheDocument();
  });

  it('explains what a project is when there are none', async () => {
    getProjectSummaries.mockResolvedValue({ environments: [], groups: [], items: [] });
    renderPage();

    expect(await screen.findByText('No projects yet')).toBeInTheDocument();
  });

  it.each([false, true])('offers a newly created empty group when summaries omit it (refresh fails: %s)', async (refreshFails) => {
    const group = { id: 20, name: 'Payments', description: '', slug: 'payments', spaceId: 1 };
    createProjectGroup.mockResolvedValue(group);
    if (refreshFails) getAllProjectGroups.mockRejectedValue(new Error('Offline'));
    else getAllProjectGroups.mockResolvedValue([{ id: 10, name: 'Solar', description: '', slug: 'solar', spaceId: 1 }, group]);
    createProject.mockResolvedValue({ id: 9, name: 'Billing API', slug: 'billing-api' });
    renderPage();
    await screen.findByText('Squid Engine');

    fireEvent.click(screen.getByRole('button', { name: 'Add Project Group' }));
    fireEvent.change(await screen.findByPlaceholderText('For example Payments'), { target: { value: 'Payments' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Group' }));
    await waitFor(() => expect(createProjectGroup).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(getProjectSummaries).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByRole('button', { name: /^(plus )?Add Project$/ }));
    const dialog = (await screen.findByText('Add New Project')).closest('[role="dialog"]') as HTMLElement;
    const groupField = within(dialog).getByText('Project group').closest('label')!;
    await waitFor(() => expect(within(groupField).getByText('Solar')).toBeInTheDocument());
    fireEvent.mouseDown(within(groupField).getByRole('combobox'));
    fireEvent.click(await screen.findByText('Payments'));
    fireEvent.change(within(dialog).getByPlaceholderText('For example Checkout Service'), { target: { value: 'Billing API' } });
    await waitFor(() => expect(within(dialog).getByText('TEST')).toBeInTheDocument());
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create Project' }));

    expect(await screen.findByText('project page')).toBeInTheDocument();
    expect(getAllProjectGroups).toHaveBeenCalledWith(1, { noCache: true });
    expect(createProject.mock.calls[0][0].project).toMatchObject({ projectGroupId: 20 });
  });

  it('selects a valid group after loading when summaries contain no groups', async () => {
    getProjectSummaries.mockResolvedValue({ environments: [], groups: [], items: [] });
    getAllProjectGroups.mockResolvedValue([{ id: 20, name: 'Payments' }]);
    createProject.mockResolvedValue({ id: 9, name: 'Billing API', slug: 'billing-api' });
    renderPage();
    await screen.findByText('No projects yet');
    fireEvent.click(screen.getAllByRole('button', { name: /^(plus )?Add Project$/ })[0]);
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Payments');
    fireEvent.change(within(dialog).getByPlaceholderText('For example Checkout Service'), { target: { value: 'Billing API' } });
    await waitFor(() => expect(within(dialog).getByText('TEST')).toBeInTheDocument());
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create Project' }));

    expect(await screen.findByText('project page')).toBeInTheDocument();
    expect(createProject.mock.calls[0][0].project).toMatchObject({ projectGroupId: 20 });
  });

  it('keeps existing groups usable when refreshing fails', async () => {
    getAllProjectGroups.mockRejectedValue(new Error('Offline'));
    createProject.mockResolvedValue({ id: 9, slug: 'billing-api' });
    renderPage();
    await screen.findByText('Squid Engine');
    fireEvent.click(screen.getByRole('button', { name: /^(plus )?Add Project$/ }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('alert');
    expect(within(dialog).getByText('Solar')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByPlaceholderText('For example Checkout Service'), { target: { value: 'Billing API' } });
    await within(dialog).findByText('TEST');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create Project' }));
    expect(await screen.findByText('project page')).toBeInTheDocument();
    expect(createProject.mock.calls[0][0].project.projectGroupId).toBe(10);
  });

  it('retries failed group loading without losing the project draft', async () => {
    getProjectSummaries.mockResolvedValue({ environments: [], groups: [], items: [] });
    getAllProjectGroups.mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValue([{ id: 20, name: 'Payments' }]);
    renderPage();
    await screen.findByText('No projects yet');
    fireEvent.click(screen.getAllByRole('button', { name: /^(plus )?Add Project$/ })[0]);
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('alert');
    fireEvent.change(within(dialog).getByPlaceholderText('For example Checkout Service'), { target: { value: 'Billing API' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create Project' }));
    expect(createProject).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Retry loading groups' }));
    await within(dialog).findByText('Payments');
    expect(within(dialog).getByPlaceholderText('For example Checkout Service')).toHaveValue('Billing API');
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(getAllProjectGroups).toHaveBeenCalledTimes(2);
  });

  it('keeps the selected group when the refreshed list still contains it', async () => {
    getAllProjectGroups.mockResolvedValue([
      ...Array.from({ length: 1000 }, (_, index) => ({ id: index + 100, name: `Group ${index}`, description: '', slug: `group-${index}`, spaceId: 1 })),
      { id: 10, name: 'Solar', description: '', slug: 'solar', spaceId: 1 },
    ]);
    createProject.mockResolvedValue({ id: 9, slug: 'billing-api' });
    renderPage();
    await screen.findByText('Squid Engine');
    fireEvent.click(screen.getByRole('button', { name: /^(plus )?Add Project$/ }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(getAllProjectGroups).toHaveBeenCalledTimes(1));
    expect(within(dialog).getByText('Solar')).toBeInTheDocument();
    expect(within(dialog).queryByText('The selected group is no longer available. Choose a group.')).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByPlaceholderText('For example Checkout Service'), { target: { value: 'Billing API' } });
    await within(dialog).findByText('TEST');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create Project' }));
    expect(await screen.findByText('project page')).toBeInTheDocument();
    expect(createProject.mock.calls[0][0].project.projectGroupId).toBe(10);
  });

  it('asks for a project group when the space has none', async () => {
    getProjectSummaries.mockResolvedValue({ environments: [], groups: [], items: [] });
    getAllProjectGroups.mockResolvedValue([]);
    renderPage();
    await screen.findByText('No projects yet');
    fireEvent.click(screen.getAllByRole('button', { name: /^(plus )?Add Project$/ })[0]);
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(/This space has no project groups yet/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Create Project' })).toBeDisabled();
  });

  it('clears a group the authoritative list no longer contains instead of offering it', async () => {
    getAllProjectGroups.mockResolvedValue([{ id: 20, name: 'Payments', description: '', slug: 'payments', spaceId: 1 }]);
    createProject.mockResolvedValue({ id: 9, name: 'Billing API', slug: 'billing-api' });
    renderPage();
    await screen.findByText('Squid Engine');
    fireEvent.click(screen.getByRole('button', { name: /^(plus )?Add Project$/ }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(getAllProjectGroups).toHaveBeenCalledTimes(1));

    expect(await within(dialog).findByText('The selected group is no longer available. Choose a group.')).toBeInTheDocument();
    const groupField = within(dialog).getByText('Project group').closest('label')!;
    fireEvent.mouseDown(within(groupField).getByRole('combobox'));
    const dropdown = document.querySelector('.ant-select-dropdown') as HTMLElement;
    await waitFor(() => expect(within(dropdown).getByText('Payments')).toBeInTheDocument());
    expect(within(dropdown).queryByText('Solar')).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create Project' }));
    expect(createProject).not.toHaveBeenCalled();
  });

  it('creates a project and opens it', async () => {
    createProject.mockResolvedValue({ id: 9, name: 'Billing API', slug: 'billing-api' });
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: /^(plus )?Add Project$/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByPlaceholderText('For example Checkout Service'), { target: { value: 'squid engine' } });
    expect(within(dialog).getByText('A project named “squid engine” already exists.')).toBeInTheDocument();

    fireEvent.change(within(dialog).getByPlaceholderText('For example Checkout Service'), { target: { value: 'Billing API' } });
    await waitFor(() => expect(within(dialog).getByText('TEST')).toBeInTheDocument());
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create Project' }));

    expect(await screen.findByText('project page')).toBeInTheDocument();
    expect(createProject.mock.calls[0][0].project).toMatchObject({ name: 'Billing API', projectGroupId: 10, lifecycleId: 4 });
  });
});
