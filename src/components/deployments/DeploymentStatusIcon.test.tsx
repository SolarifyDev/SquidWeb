import { render, screen } from '@testing-library/react';
import { DeploymentStatusIcon, deploymentStatusTone } from './DeploymentStatusIcon';

describe('deploymentStatusTone', () => {
  it.each([
    ['Success', {}, 'success'],
    ['Success', { hasWarnings: true }, 'warning'],
    ['Failed', {}, 'failed'],
    ['TimedOut', {}, 'failed'],
    ['Executing', {}, 'running'],
    ['Cancelling', {}, 'running'],
    ['Executing', { hasPendingInterruptions: true }, 'paused'],
    ['Paused', {}, 'paused'],
    ['Pending', {}, 'queued'],
    ['Queued', {}, 'queued'],
    ['Cancelled', {}, 'cancelled'],
    ['Skipped', {}, 'cancelled'],
    [null, {}, 'unknown'],
  ] as const)('maps %s %o to %s', (state, options, expected) => {
    expect(deploymentStatusTone(state, options)).toBe(expected);
  });
});

describe('DeploymentStatusIcon', () => {
  it('labels itself for assistive tech', () => {
    render(<DeploymentStatusIcon tone="paused" />);

    expect(screen.getByRole('img', { name: 'Waiting for intervention' })).toBeInTheDocument();
  });
});
