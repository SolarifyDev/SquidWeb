import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Environments from './index';

const createEnvironment = vi.fn();

const environments = [
  { id: 1, name: 'Development', description: '', sortOrder: 1 },
  { id: 2, name: 'Production', description: 'Customer facing', sortOrder: 2 },
];

const machines = [
  { id: 10, name: 'web-1', environmentIds: [2], roles: ['web'], isDisabled: false, endpoint: '{}', uri: '', healthStatus: 'Healthy' },
  { id: 11, name: 'web-2', environmentIds: [2], roles: [], isDisabled: false, endpoint: '{}', uri: '', healthStatus: 'Unavailable' },
];

vi.mock('pages/apis/environment', () => ({
  getEnvironments: () => Promise.resolve({ count: 2, environments }),
  createEnvironment: (...args: unknown[]) => createEnvironment(...args),
}));
vi.mock('pages/apis/machine', async (importActual) => ({ ...(await importActual<typeof import('pages/apis/machine')>()), getMachines: () => Promise.resolve({ count: 2, machines }) }));

const renderPage = () => render(<MemoryRouter><Environments /></MemoryRouter>);

describe('Environments', () => {
  beforeEach(() => createEnvironment.mockReset());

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
