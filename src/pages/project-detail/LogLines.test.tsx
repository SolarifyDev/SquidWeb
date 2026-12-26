import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerTaskLogElementDto } from 'pages/apis/serverTask';
import { BLOCK_LINES, LogLines } from './LogLines';
import { SETTLE_MS, useFollowEnd } from './useFollowEnd';

const line = (n: number, more: Partial<ServerTaskLogElementDto> = {}) => ({ id: n, sequenceNumber: n, category: 0, messageText: `line ${n}`, detail: null, source: null, occurredAt: '2026-01-01T00:00:00Z', ...more }) as ServerTaskLogElementDto;
const log = (count: number) => Array.from({ length: count }, (_, i) => line(i + 1));
const all = { depth: 1, verbose: false, issuesOnly: false, query: '' };

describe('LogLines', () => {
  let near: Map<Element, (isNear: boolean) => void>;

  beforeEach(() => {
    near = new Map();
    vi.stubGlobal('IntersectionObserver', class {
      constructor(private tell: (entries: { isIntersecting: boolean; boundingClientRect: { height: number } }[]) => void) {}
      observe(element: Element) { near.set(element, (isIntersecting) => this.tell([{ isIntersecting, boundingClientRect: { height: 3456 } }])); }
      disconnect() {}
    });
  });

  afterEach(() => { vi.unstubAllGlobals(); });

  const drawn = (container: HTMLElement) => container.querySelectorAll('.sq-task-line').length;

  it('draws only the blocks near the part in sight of a log of 100,000 lines, and holds the place of the others', () => {
    const { container } = render(<LogLines lines={log(100_000)} {...all} />);
    const blocks = [...container.children] as HTMLElement[];

    expect(blocks).toHaveLength(100_000 / BLOCK_LINES);
    expect(drawn(container)).toBe(0);
    expect(parseInt(blocks[0].style.height)).toBeGreaterThan(0);

    act(() => near.get(blocks[500])!(true));
    expect(drawn(container)).toBe(BLOCK_LINES);
    expect(blocks[500].style.height).toBe('');
    expect(blocks[500].querySelector('.sq-task-line-no')!.textContent).toBe(String(500 * BLOCK_LINES + 1));

    act(() => near.get(blocks[500])!(false));
    expect(drawn(container)).toBe(0);
    expect(blocks[500].style.height).toBe('3456px');
  });

  it('keeps the drawn lines as they are when new ones arrive', () => {
    const lines = log(BLOCK_LINES + 1);
    const { container, rerender } = render(<LogLines lines={lines} {...all} />);
    act(() => near.forEach((tell) => tell(true)));
    const first = container.querySelector('.sq-task-line');

    rerender(<LogLines lines={[...lines, line(500)]} {...all} />);
    expect(container.querySelector('.sq-task-line')).toBe(first);
    expect(drawn(container)).toBe(BLOCK_LINES + 2);
  });

  it.each([
    ['a word', { query: 'needle' }, ['2', '3']],
    ['problems', { issuesOnly: true }, ['3', '4']],
    ['both', { issuesOnly: true, query: 'needle' }, ['3']],
    ['a word in the details, once they are shown', { query: 'hidden', verbose: true }, ['1']],
    ['a word in the details, while they are not', { query: 'hidden' }, []],
  ])('shows the lines with %s under their own numbers', (_, filter, numbers) => {
    const lines = [line(1, { detail: 'hidden' }), line(2, { messageText: 'a Needle' }), line(3, { messageText: 'needle', category: 1 }), line(4, { category: 2 })];
    const { container } = render(<LogLines lines={lines} {...all} {...filter} />);
    act(() => near.forEach((tell) => tell(true)));

    expect([...container.querySelectorAll('.sq-task-line-no')].map((e) => e.textContent)).toEqual(numbers);
  });
});

describe('useFollowEnd', () => {
  let grow: () => void;

  function Page({ active }: { active: boolean }) {
    const ref = useRef<HTMLDivElement>(null);
    const { following, follow } = useFollowEnd(ref, active);
    return (
      <div data-testid="scroller" style={{ overflowY: 'auto' }}>
        <button type="button" onClick={() => follow(!following)}>{following ? 'Following' : 'Follow'}</button>
        <div ref={ref} />
      </div>
    );
  }

  const open = (active = true) => {
    const view = render(<Page active={active} />);
    const scroller = view.getByTestId('scroller');
    const size = { height: 1000 };
    Object.defineProperty(scroller, 'clientHeight', { value: 200 });
    Object.defineProperty(scroller, 'scrollHeight', { get: () => size.height });
    const scrollTo = (top: number) => act(() => { scroller.scrollTop = top; scroller.dispatchEvent(new Event('scroll')); });
    const add = () => act(() => { size.height += 500; grow(); });
    const setActive = (next: boolean) => view.rerender(<Page active={next} />);
    return { scroller, scrollTo, add, setActive, button: view.getByRole('button') };
  };

  beforeEach(() => {
    grow = () => {};
    vi.stubGlobal('ResizeObserver', class {
      constructor(private tell: () => void) {}
      observe() { grow = this.tell; }
      disconnect() { grow = () => {}; }
    });
  });

  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('keeps the end in sight, stops when the person scrolls up, and goes on at the end', () => {
    const { scroller, scrollTo, add, button } = open();

    add();
    expect(scroller.scrollTop).toBe(1500);
    scrollTo(1300);
    scrollTo(700);
    expect(button.textContent).toBe('Follow');
    add();
    expect(scroller.scrollTop).toBe(700);

    scrollTo(1800);
    expect(button.textContent).toBe('Following');
    add();
    expect(scroller.scrollTop).toBe(2500);
  });

  it('is switched by the button, which brings the end back at once', () => {
    const { scroller, add, button } = open();

    act(() => button.click());
    add();
    expect(scroller.scrollTop).toBe(0);
    act(() => button.click());
    expect(scroller.scrollTop).toBe(1500);
  });

  // The last lines are drawn once they are near, and may turn out higher than the place held for them.
  it('goes to the end once more when the log is over, and leaves it alone when its last lines are drawn', () => {
    vi.useFakeTimers();
    const { scroller, add, setActive } = open();

    setActive(false);
    expect(scroller.scrollTop).toBe(1000);
    add();
    expect(scroller.scrollTop).toBe(1500);
    vi.advanceTimersByTime(SETTLE_MS);
    add();
    expect(scroller.scrollTop).toBe(1500);
  });

  it('stays where the person is reading when the log is over', () => {
    const { scroller, scrollTo, add, setActive } = open();

    scrollTo(800);
    scrollTo(300);
    setActive(false);
    add();
    expect(scroller.scrollTop).toBe(300);
  });

  it('leaves a finished log alone', () => {
    const { scroller, add } = open(false);

    add();
    expect(scroller.scrollTop).toBe(0);
  });
});
