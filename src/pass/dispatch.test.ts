import { workload } from './workload';
import { timer } from './passTimers';
import { describe, expect, it } from 'vitest';
import { dispatch, project, inPass, activeCalls, type PassBill } from './dispatch';
import { demoBills } from './fixtures';

const now = Date.parse('2026-12-26T19:24:00Z');
const table = demoBills(now)[0];
const sent = (bill: PassBill, target: 'starters' | 'mains' | 'all' | 'takeaway', time = now) =>
  dispatch(bill, target, 'send', time);

describe('pass dispatch', () => {
  it('sends by course, locks later courses and allows a late starter without relocking', () => {
    expect(sent(table, 'mains')).toBe(table);
    const starters = sent(table, 'starters');
    expect(project(starters).courses.find((c) => c.key === 'mains')?.locked).toBe(false);
    const extra = {
      ...starters,
      items: [...starters.items, { ...table.items[0], billItemId: 'extra' }],
    };
    expect(project(extra).courses[0].outstanding).toHaveLength(1);
    expect(sent(extra, 'mains')).not.toBe(extra);
    expect(project(sent(extra, 'all')).remaining).toBe(0);
  });
  it('keeps completion on repeat, removing at 5:00, strip expires at 90 seconds', () => {
    const all = sent(table, 'all');
    const repeat = dispatch(all, 'mains', 'repeat', now + 60000);
    expect(project(repeat).completedAt).toBe(now);
    expect(inPass(repeat, now + 299999)).toBe(true);
    expect(inPass(repeat, now + 300000)).toBe(false);
    expect(activeCalls([repeat], now + 149999)).toHaveLength(1);
    expect(activeCalls([repeat], now + 150000)).toHaveLength(0);
    expect(sent(all, 'all')).toBe(all);
  });
  it('only completes a takeaway as a single unit and reopens after an addition', () => {
    const bag = demoBills(now).find((b) => b.serviceType === 'takeaway')!;
    expect(sent(bag, 'mains')).toBe(bag);
    const made = sent(bag, 'takeaway');
    expect(project(made).completedAt).toBe(now);
    const reopened = {
      ...made,
      items: [...made.items, { ...bag.items[0], billItemId: 'extra', quantity: 1 }],
    };
    expect(project(reopened)).toMatchObject({ remaining: 1, completedAt: null });
    expect(project(sent(reopened, 'takeaway', now + 60000)).completedAt).toBe(now + 60000);
  });
  it('keeps unknown categories until buzz all, and handles voids', () => {
    const bill = { ...table, items: [{ ...table.items[0], course: null }] };
    expect(project(bill).canSendAll).toBe(true);
    expect(project(sent(bill, 'all')).remaining).toBe(0);
    expect(inPass({ ...bill, items: [] }, now)).toBe(false);
  });
});

it('splits kitchen and collection overdue, deduplicates bills and preserves ready until paid', () => {
  const bill = demoBills(now).find((b) => b.displayRef === '104')!;
  const later = now + 7 * 60000;
  expect(workload([bill, table, table], later)).toMatchObject({
    kitchenOverdue: 1,
    collectionOverdue: 0,
    kitchenCheques: 1,
    dishes: 13,
  });
  const made = sent(bill, 'takeaway');
  expect(workload([made], later)).toMatchObject({
    kitchenOverdue: 0,
    collectionOverdue: 1,
    dishes: 0,
  });
  expect(workload([{ ...made, collectionAt: undefined }], later).collectionOverdue).toBe(0);
  expect(workload([], later).ready).toEqual([]);
});
it('uses the first relevant mains call, not later calls or order age', () => {
  const mains = sent(table, 'starters');
  expect(timer(mains, now).label).toBe('Awaiting call');
  const tableCalls = [1, 12, 21].map((minutes) => ({
    id: String(minutes),
    displayRef: '12',
    calledAt: new Date(now - minutes * 60000).toISOString(),
  }));
  expect(timer({ ...mains, tableCalls }, now).label).toBe('Called 12m');
});

it('counts only the remaining quantity when the till increases a line already sent', () => {
  const line = { ...table.items[0], quantity: 3 };
  const bill = { ...table, items: [line], remainingById: { [line.billItemId]: 1 } };
  expect(project(bill).remaining).toBe(1);
  expect(project(bill).courses[0].items[0].quantity).toBe(3);
  expect(project(sent(bill, 'starters')).remaining).toBe(0);
});
