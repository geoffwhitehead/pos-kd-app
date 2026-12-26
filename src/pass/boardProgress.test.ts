import { expect, it } from 'vitest';
import { project } from './dispatch';
import { demoBills } from './fixtures';
import { passBill } from './boardProgress';
import type { DispatchProgress } from '../types/kitchenDisplay';
import type { QueueEntry } from './dispatchQueue';

const now = Date.now();
const table = demoBills(now)[0];
const soup = table.items[0];
const order = {
  ...table,
  items: [soup],
  dispatch: {
    tracked: true,
    revision: 0,
    remainingById: { [soup.billItemId]: soup.quantity },
    covered: {},
    stamps: {},
    completedAt: null,
    remaining: soup.quantity,
  },
};
const accepted: DispatchProgress = {
  ...order.dispatch,
  revision: 1,
  covered: { [soup.billItemId]: now },
  remainingById: { [soup.billItemId]: 0 },
  completedAt: now,
  remaining: 0,
  stamps: { starters: { first: now, last: now, completed: now, count: 1 } },
};
const ready: QueueEntry = {
  phase: 'ready',
  command: {
    billId: table.billId,
    displayRef: table.displayRef,
    action: 'send',
    billItemIds: [soup.billItemId],
    target: 'starters',
    occurredAt: new Date(now).toISOString(),
    requestId: 'one',
  },
};
it('projects confirmed offline work only on the intended cheque and exact lines', () => {
  const late = { ...order, items: [soup, { ...soup, billItemId: 'late' }] };
  expect(project(passBill(order, [ready])!).remaining).toBe(0);
  expect(project(passBill(late, [ready])!).remaining).toBe(soup.quantity);
  expect(project(passBill(order, [{ ...ready, phase: 'check' }])!).remaining).toBe(soup.quantity);
  expect(project(passBill({ ...order, billId: 'new' }, [ready])!).remaining).toBe(soup.quantity);
  expect(passBill({ ...order, dispatch: undefined }, [ready])).toBeNull();
});
it('keeps acknowledged progress over a stale poll but honours a newer undo', () => {
  const receipt = { billId: table.billId, dispatch: accepted };
  expect(project(passBill(order, [], receipt)!).completedAt).toBe(now);
  expect(
    project(passBill({ ...order, dispatch: { ...order.dispatch, revision: 2 } }, [], receipt)!)
      .completedAt
  ).toBeNull();
  expect(project(passBill({ ...order, billId: 'another' }, [], receipt)!).completedAt).toBeNull();
});
