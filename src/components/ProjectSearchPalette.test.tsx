import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UnsavedChangesProvider, useUnsavedChangesGuard } from 'contexts/UnsavedChangesContext';
import ProjectSearchPalette from './ProjectSearchPalette';

const getProjects = vi.fn();

vi.mock('pages/apis/project', () => ({ getProjects: (...args: unknown[]) => getProjects(...args) }));
vi.mock('pages/apis/projectGroup', () => ({ getProjectGroups: () => Promise.resolve({ projectGroups: [{ id: 10, name: 'Solar' }] }) }));
vi.mock('./search/searchSources', () => ({ loadResourceEntries: () => Promise.resolve([{ key: 'environment:1', kind: 'environment', title: 'Production', subtitle: 'Environment', path: '/Spaces-1/environments' }]) }));
vi.mock('utils/recentProjects', () => ({ getRecentProjects: () => [{ name: 'Checkout Service', group: 'Solar' }, { name: 'Gone Project', group: 'Old' }], addRecentProject: vi.fn() }));

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

function renderSearch() {
  render(<MemoryRouter initialEntries={['/Spaces-1/projects']}><ProjectSearchPalette /><Where /></MemoryRouter>);
  return screen.getByRole('combobox', { name: 'Search' });
}

describe('global search', () => {
  beforeEach(() => {
    getProjects.mockImplementation(({ keyword }: { keyword?: string }) => {
      const all = [{ id: 1, name: 'Checkout Service', slug: 'checkout-service', projectGroupId: 10 }, { id: 2, name: 'Squid Engine', slug: 'squid', projectGroupId: 10 }];
      const projects = keyword ? all.filter((project) => project.name.toLowerCase().includes(keyword.toLowerCase())) : all;
      return Promise.resolve({ projects, count: projects.length });
    });
  });

  it('opens on the Projects tab with recent projects that still exist', async () => {
    fireEvent.focus(renderSearch());

    expect(await screen.findByText('Recently viewed')).toBeInTheDocument();
    expect(await screen.findAllByText('Squid Engine')).toHaveLength(1);
    expect(screen.queryByText('Gone Project')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Projects/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps an unsaved trigger open when search navigation is cancelled', async () => {
    function DirtyPage() {
      useUnsavedChangesGuard(true);
      return <ProjectSearchPalette />;
    }
    render(<MemoryRouter initialEntries={['/Spaces-1/projects/web/triggers/31']}>
      <UnsavedChangesProvider><DirtyPage /><Where /></UnsavedChangesProvider>
    </MemoryRouter>);
    const input = screen.getByRole('combobox', { name: 'Search' });
    fireEvent.focus(input);
    await screen.findByText('Squid Engine');
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('button', { name: 'Continue Editing' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/Spaces-1/projects/web/triggers/31');
  });

  it('searches everything after Tab and opens the highlighted result with Enter', async () => {
    const input = renderSearch();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'prod' } });
    fireEvent.keyDown(input, { key: 'Tab' });

    expect(await screen.findByText('Environment')).toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(screen.getByTestId('where')).toHaveTextContent('/Spaces-1/environments');
    expect(screen.queryByRole('dialog', { name: 'Search' })).not.toBeInTheDocument();
  });

  it('closes on Escape', async () => {
    const input = renderSearch();
    fireEvent.focus(input);
    expect(await screen.findByRole('dialog', { name: 'Search' })).toBeInTheDocument();

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Search' })).not.toBeInTheDocument();
  });
});
