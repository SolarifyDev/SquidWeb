import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { message } from 'antd';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Environments from './index';

const createEnvironment = vi.fn();
const updateEnvironmentProtection = vi.fn();

const environments = [
  { id: 1, spaceId: 1, name: 'Development', description: '', sortOrder: 1, isProtected: false },
  { id: 2, spaceId: 1, name: 'Production', description: 'Customer facing', sortOrder: 2, isProtected: true },
];

const machines = [
  { id: 10, name: 'web-1', environmentIds: [2], roles: ['web'], isDisabled: false, endpoint: '{}', uri: '', healthStatus: 'Healthy' },
  { id: 11, name: 'web-2', environmentIds: [2], roles: [], isDisabled: false, endpoint: '{}', uri: '', healthStatus: 'Unavailable' },
];

vi.mock('pages/apis/environment', () => ({
  getEnvironments: () => Promise.resolve({ count: 2, environments }),
  createEnvironment: (...args: unknown[]) => createEnvironment(...args),
  updateEnvironmentProtection: (...args: unknown[]) => updateEnvironmentProtection(...args),
}));
vi.mock('pages/apis/machine', async (importActual) => ({ ...(await importActual<typeof import('pages/apis/machine')>()), getMachines: () => Promise.resolve({ count: 2, machines }) }));

const renderPage = () => render(<MemoryRouter><Environments /></MemoryRouter>);

describe('Environments', () => {
  beforeEach(() => {
    createEnvironment.mockReset();
    updateEnvironmentProtection.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const rowOf = (name: string) => screen.getByRole('button', { name: new RegExp(`^(Expand|Collapse) ${name}$`) }).closest('.sq-list-row') as HTMLElement;

  const openProtection = async (name: string) => {
    await screen.findByText(name);
    fireEvent.click(screen.getByRole('button', { name: `Expand ${name}` }));
    return screen.getByRole('switch', { name: `Protected environment ${name}` });
  };

  it('shows a lock badge on protected environments only', async () => {
    renderPage();
    await screen.findByText('Production');

    expect(within(rowOf('Production')).getByText('Protected')).toBeInTheDocument();
    expect(within(rowOf('Development')).queryByText('Protected')).toBeNull();
  });

  it('saves the switch on its own through the protection endpoint and shows the new badge', async () => {
    const success = vi.spyOn(message, 'success');
    updateEnvironmentProtection.mockResolvedValue({ ...environments[0], isProtected: true });
    renderPage();
    const toggle = await openProtection('Development');

    expect(toggle).not.toBeChecked();
    expect(screen.getByText('AI agents need your confirmation in their own tool before changing anything in this environment.')).toBeInTheDocument();

    fireEvent.click(toggle);

    await waitFor(() => expect(updateEnvironmentProtection).toHaveBeenCalledWith(expect.objectContaining({ id: 1, spaceId: 1 }), true));
    await waitFor(() => expect(within(rowOf('Development')).getByText('Protected')).toBeInTheDocument());
    expect(toggle).toBeChecked();
    expect(success).toHaveBeenCalledWith('Development is now protected');
  });

  it('turns the switch back and says why when the change is refused', async () => {
    const error = vi.spyOn(message, 'error');
    updateEnvironmentProtection.mockRejectedValue(new Error('Permission denied'));
    renderPage();
    const toggle = await openProtection('Production');

    expect(toggle).toBeChecked();
    fireEvent.click(toggle);

    await waitFor(() => expect(error).toHaveBeenCalledWith('Permission denied'));
    expect(updateEnvironmentProtection).toHaveBeenCalledWith(expect.objectContaining({ id: 2, spaceId: 1 }), false);
    await waitFor(() => expect(toggle).toBeChecked());
    expect(within(rowOf('Production')).getByText('Protected')).toBeInTheDocument();
  });

  it('shows a health summary per environment and its targets when expanded', async () => {
    renderPage();

    expect(await screen.findByText('Production')).toBeInTheDocument();
    expect(screen.getByText('1 Healthy', { exact: false })).toBeInTheDocument();
    expect(screen.queryByText('web-1')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Expand Production' }));
    expect(screen.getByText('web-1').closest('a')).toHaveAttribute('href', expect.stringContaining('/deployment/targets/10'));
  });

  it('rejects a duplicate name inline and adds a new environment on Enter', async () => {
    createEnvironment.mockResolvedValue({ id: 3, name: 'Staging' });
    renderPage();
    await screen.findByText('Production');

    fireEvent.click(screen.getAllByRole('button', { name: /Add Environment/ })[0]);
    const name = await screen.findByLabelText('Name');

    fireEvent.change(name, { target: { value: 'production' } });
    expect(screen.getByText('An environment called “production” already exists.')).toBeInTheDocument();

    fireEvent.change(name, { target: { value: 'Staging' } });
    fireEvent.keyDown(name, { key: 'Enter', code: 'Enter', keyCode: 13 });

    await waitFor(() => expect(createEnvironment).toHaveBeenCalledWith(expect.objectContaining({ name: 'Staging', slug: 'staging', sortOrder: 3 })));
  });
});
