import { describe, expect, it } from 'vitest';
import type { ServerTaskDetailsDto } from 'pages/apis/serverTask';
import { applyAnswer, applyUpdate, hold, isOver, isStillChanging, type TaskUpdate } from './liveTask';

const step = (id: number, parentId: number | null, status = 1) => ({ id, parentId, name: `node ${id}`, nodeType: 1, status, startedAt: '2026-01-01T00:00:00Z', endedAt: null, sortOrder: id });
const line = (n: number, activityNodeId: number | null) => ({ id: n, sequenceNumber: n, category: 0, messageText: `line ${n}`, detail: null, source: null, occurredAt: `2026-01-01T00:00:${String(n).padStart(2, '0')}Z`, activityNodeId });
const details = () => ({
  task: { id: 42, state: 'Executing', isImported: false },
  activityLogs: [{ ...step(1, null), logElements: [], children: [{ ...step(2, 1), logElements: [line(2, 2), line(1, 2)], children: [] }, { ...step(3, 1), logElements: [], children: [] }] }],
  lastSequenceNumber: 2,
}) as unknown as ServerTaskDetailsDto;
const root = (held: ReturnType<typeof hold>) => held.details.activityLogs[0];
const texts = (node: { logElements: { messageText: string }[] }) => node.logElements.map((l) => l.messageText);

describe('a task that is followed', () => {
  it('is held in the order it is shown, from the cursor the server gave', () => {
    const held = hold(details());

    expect(texts(root(held).children[0])).toEqual(['line 1', 'line 2']);
    expect(held.cursor).toBe(2);
    expect(hold({ ...details(), lastSequenceNumber: undefined }).cursor).toBe(0);
  });

  it('takes a changed step, a new one below another new one, and new lines at their steps', () => {
    const update = { state: { state: 'Success' }, steps: [step(2, 1, 2), step(4, 1), step(5, 4)], lines: [line(3, 2), line(4, 5), line(5, null)] } as unknown as TaskUpdate;
    const next = applyUpdate(hold(details()), update);

    expect(next.details.task).toMatchObject({ id: 42, state: 'Success', isImported: false });
    expect(root(next).children.map((c) => [c.id, c.status])).toEqual([[2, 2], [3, 1], [4, 1]]);
    expect(texts(root(next).children[0])).toEqual(['line 1', 'line 2', 'line 3']);
    expect(texts(root(next).children[2].children[0])).toEqual(['line 4']);
    expect(texts(root(next))).toEqual(['line 5']);
    expect(next.cursor).toBe(5);
  });

  it('leaves what did not change as it was, so it is not drawn again', () => {
    const held = hold(details());

    expect(root(applyUpdate(held, { lines: [line(3, 2)] } as TaskUpdate)).children[1]).toBe(root(held).children[1]);
    expect(applyUpdate(held, { state: { state: 'Paused' } }).details.activityLogs).toBe(held.details.activityLogs);
  });

  it('keeps a line until its step is seen, whether it names one or none', () => {
    const empty = hold({ ...details(), activityLogs: [], lastSequenceNumber: undefined });
    const early = applyUpdate(empty, { lines: [line(1, null), line(2, 9)] } as TaskUpdate);
    const later = applyUpdate(early, { steps: [step(1, null), step(9, 1)] } as TaskUpdate);

    expect(early.details.activityLogs).toEqual([]);
    expect(texts(root(later))).toEqual(['line 1']);
    expect(texts(root(later).children[0])).toEqual(['line 2']);
    expect(later.waiting).toEqual([]);
  });

  it('takes a line that was stored late once, and never a line twice', () => {
    const held = applyUpdate(hold(details()), { lines: [{ ...line(2, 2), id: 99 }, line(2, 2)] } as TaskUpdate);

    expect(root(held).children[0].logElements.map((l) => l.id)).toEqual([1, 2, 99]);
  });

  it('takes a line once and puts it in its place, also when the times and the numbers of the lines disagree', () => {
    const early = { ...line(9, 2), occurredAt: '2026-01-01T00:00:00Z' };
    const read = details();
    read.activityLogs[0].children[0].logElements.push(early);
    const sorted = hold(read);
    expect(root(sorted).children[0].logElements.map((l) => l.id)).toEqual([9, 1, 2]);

    // 9 is held but is not the last one shown; 5 is new and belongs before the lines after it.
    const next = applyUpdate(sorted, { lines: [{ ...line(5, 2), occurredAt: '2026-01-01T00:00:01.500Z' }, early] } as TaskUpdate);
    expect(root(next).children[0].logElements.map((l) => l.id)).toEqual([9, 1, 5, 2]);
  });

  describe('and read again', () => {
    const answer = (lines: number[], last: number, more: object = {}) => ({ ...details(), task: { id: 42, state: 'Cancelling' }, activityLogs: [{ ...step(1, null), logElements: [], children: [{ ...step(2, 1, 3), logElements: lines.map((n) => line(n, 2)), children: [] }] }], lastSequenceNumber: last, ...more }) as unknown as ServerTaskDetailsDto;
    const streamed = () => applyUpdate(hold(details()), { lines: [line(3, 2), line(4, 2)] } as TaskUpdate);

    it('keeps the lines it has and takes the steps and the state from the answer', () => {
      const next = applyAnswer(streamed(), answer([4, 5], 5), 2);

      expect(texts(root(next).children[0])).toEqual(['line 1', 'line 2', 'line 3', 'line 4', 'line 5']);
      expect(root(next).children[0].status).toBe(3);
      expect(next.details.task.state).toBe('Cancelling');
      expect(next.cursor).toBe(5);
    });

    it.each([['the lines between are missing', 2, 4], ['the answer had room for more', 3, 9]])('goes on from the right line when %s', (_, tail, cursor) => {
      expect(applyAnswer(streamed(), answer([8, 9], 9), tail).cursor).toBe(cursor);
    });

    it('keeps the lines of a step the answer does not know yet until the step is seen again', () => {
      const ahead = applyUpdate(streamed(), { steps: [step(4, 1)], lines: [line(5, 4)] } as unknown as TaskUpdate);
      const next = applyAnswer(ahead, answer([4], 4), 50);

      expect(root(next).children.map((c) => c.id)).toEqual([2]);
      expect(texts(root(applyUpdate(next, { steps: [step(4, 1)] } as TaskUpdate)).children[1])).toEqual(['line 5']);
    });
  });

  it('tells when a person was asked, took it on or answered', () => {
    const keys = [
      { id: 7, isPending: true, lastModifiedDate: 'a' }, { id: 7, isPending: true, lastModifiedDate: 'b' }, { id: 7, isPending: false, lastModifiedDate: 'c' },
    ].reduce((held, item) => [...held, applyUpdate(held.at(-1)!, { interruptions: [item] })], [hold(details())]).map((held) => held.interruptionsKey);

    expect(new Set(keys).size).toBe(4);
    expect(applyUpdate(hold(details()), {}).interruptionsKey).toBe('');
  });

  it.each([
    ['Executing', false, 2, false], ['Success', false, 1, false], ['Success', false, 'Running', false], ['Success', false, 2, true], ['Failed', false, 'Failed', true], ['Executing', true, 1, true],
  ])('%s (imported: %s) with its own node at %s is over: %s', (state, isImported, status, expected) => {
    expect(isOver({ task: { state, isImported }, activityLogs: [{ status }] } as never)).toBe(expected);
  });

  it.each([['Executing', false, true], ['Paused', false, true], ['Success', false, false], ['TimedOut', false, false], ['Executing', true, false]])('%s (imported: %s) is still changing: %s', (state, isImported, expected) => {
    expect(isStillChanging({ state, isImported } as never)).toBe(expected);
  });
});
