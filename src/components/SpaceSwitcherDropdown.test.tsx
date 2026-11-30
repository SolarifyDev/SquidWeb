import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import SpaceSwitcherDropdown from './SpaceSwitcherDropdown';

const space = (id: number, name: string) => ({ id, name, slug: name.toLowerCase(), isDefault: id === 1 });

function renderSwitcher(spaces = [space(1, 'Default')]) {
  const handlers = { onSelectSpace: vi.fn(), onAddSpace: vi.fn(), onClose: vi.fn() };
  render(<SpaceSwitcherDropdown spaces={spaces} currentSpaceId={1} {...handlers} />);
  return handlers;
}

describe('space switcher', () => {
  it('explains spaces when there is only one, and offers to add one', () => {
    const handlers = renderSwitcher();

    expect(screen.getByText('Give each team a space of its own')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Add Space/ }));
    expect(handlers.onAddSpace).toHaveBeenCalled();
  });

  it('lists spaces with the current one marked, and switches on click', () => {
    const handlers = renderSwitcher([space(1, 'Default'), space(2, 'Payments')]);

    expect(screen.getByRole('option', { name: /Default/ })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('option', { name: /Payments/ }));
    expect(handlers.onSelectSpace).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }));
  });

  it('filters a long list and closes on Escape', () => {
    const handlers = renderSwitcher(['Default', 'Alpha', 'Beta', 'Gamma', 'Delta', 'Payments'].map((name, index) => space(index + 1, name)));

    fireEvent.change(screen.getByPlaceholderText('Find a space…'), { target: { value: 'pay' } });
    expect(screen.getAllByRole('option')).toHaveLength(1);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(handlers.onClose).toHaveBeenCalled();
  });
});
