import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ServerTaskActivityNodeDto } from 'pages/apis/serverTask';
import { LiveStepRail } from './deploymentTaskView';
import type { TaskNodeStatus } from './deploymentTaskModel';

const PILL = 200;
const SHOWN = 500;

// Every pill is 200 wide in a strip that shows 500.
function layOut() {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (!this.matches('button')) return new DOMRect(0, 0, SHOWN, 40);

    const strip = this.parentElement!;
    return new DOMRect([...strip.querySelectorAll('button')].indexOf(this as HTMLButtonElement) * PILL - strip.scrollLeft, 0, PILL, 40);
  });
}

const steps = (...statuses: TaskNodeStatus[]) =>
  statuses.map((status, i) => ({ status, name: `Step ${i + 1}`, node: { id: i + 1, startedAt: null, endedAt: null } as unknown as ServerTaskActivityNodeDto }));

const rail = (...statuses: TaskNodeStatus[]) => <LiveStepRail steps={steps(...statuses)} active paused={false} tone="running" now={0} onJump={() => {}} />;

describe('the strip of steps', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('moves to a step that starts out of sight, and stays where a person moved it until the next one starts', () => {
    layOut();
    const { container, rerender } = render(rail('Running', 'Pending', 'Pending', 'Pending'));
    const strip = container.querySelector('button')!.parentElement!;
    expect(strip.scrollLeft).toBe(0);

    rerender(rail('Success', 'Success', 'Success', 'Running'));
    expect(strip.scrollLeft).toBe(450);

    strip.scrollLeft = 0;
    rerender(rail('Success', 'Success', 'Success', 'Running'));
    expect(strip.scrollLeft).toBe(0);
  });
});
