import { expect, it } from 'vitest';
import { demoBills } from './fixtures';
import { dispatch, courseView } from './dispatch';
import { laneBills, recentBills, runnerCalls } from './passLayout';
import { timer } from './passTimers';

const now = Date.parse('2026-12-26T19:24:00Z');
const [table, four, seven, nine] = demoBills(now);
const bag = demoBills(now).find((bill) => bill.displayRef === '104')!;

it('previews separate courses but enforces sequence on the original cheque', () => {
  expect(courseView(table, 'starters').remaining).toBe(2);
  expect(courseView(table, 'mains').remaining).toBe(4);
  expect(courseView(table, 'desserts').remaining).toBe(1);
  expect(courseView(table, 'mains').courses[0].locked).toBe(true);
  expect(courseView(table, 'mains').canSendAll).toBe(false);
  expect(courseView(table, 'starters').canSendAll).toBe(true);
  const started = dispatch(table, 'starters', 'send', now);
  expect(courseView(started, 'mains').courses[0].locked).toBe(false);
  expect(courseView(started, 'desserts').courses[0].locked).toBe(true);
  expect(timer(started, now, undefined, 'mains').label).toBe('Awaiting call');
  expect(timer(started, now, undefined, 'desserts').label).toBe('Waiting for mains');
  expect(timer(started, now, undefined, 'starters').label).toBe('Sent 0s');
  expect(courseView(dispatch(started, 'all', 'send', now), 'desserts').remaining).toBe(0);
});
it('keeps independent ordering, one takeaway and no lost unmapped lines', () => {
  const mixed = [table, seven, bag, four, nine];
  expect(laneBills(mixed, 'starters', now)).toEqual([table, nine]);
  expect(laneBills(mixed, 'mains', now)).toEqual([four, seven, nine, table]);
  expect(laneBills(mixed, 'desserts', now)).toEqual([table]);
  expect(laneBills(mixed, 'takeaway', now)).toEqual([bag]);
  const unknown = { ...table, items: [{ ...table.items[0], course: null }] };
  expect(laneBills([unknown], 'mains', now)).toEqual([unknown]);
  expect(courseView(unknown, 'mains').canSendAll).toBe(true);
});
it('retires individual sent courses at five minutes and keeps the entire open cheque for repeat calls', () => {
  const sent = dispatch(table, 'starters', 'send', now);
  const repeat = dispatch(sent, 'starters', 'repeat', now + 295000);
  expect(laneBills([repeat], 'starters', now + 299999)).toEqual([repeat]);
  expect(laneBills([repeat], 'starters', now + 300000)).toEqual([]);
  expect(laneBills([repeat], 'mains', now + 300000)).toEqual([repeat]);
  expect(recentBills([four, seven, repeat]).map((row) => row.bill)).toEqual([repeat, four]);
  expect(recentBills([seven])).toEqual([]);
});

it('keeps the last call per course for five minutes, with one destination for all ready', () => {
  const started = dispatch(table, 'starters', 'send', now);
  const mains = dispatch(started, 'mains', 'send', now + 40000);
  const packed = dispatch(bag, 'takeaway', 'send', now + 60000);
  const repeated = dispatch(mains, 'starters', 'repeat', now + 295000);
  const calls = (offset: number) =>
    runnerCalls([repeated, packed], now + offset).map(({ title }) => title);
  expect(calls(300000)).toEqual(['Starters', 'Takeaway', 'Mains']);
  expect(calls(340000)).toEqual(['Starters', 'Takeaway']);
  expect(calls(594999)).toEqual(['Starters']);
  expect(calls(595000)).toEqual([]);
  const together = dispatch(table, 'all', 'send', now);
  expect(runnerCalls([together], now).map(({ title }) => title)).toEqual(['All food']);
  expect(runnerCalls([table, seven], now)).toEqual([]);
});
