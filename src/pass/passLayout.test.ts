import { expect, it } from 'vitest';
import { demoBills } from './fixtures';
import { dispatch, inPass } from './dispatch';
import { activity, arrangeLane, layout } from './passLayout';

const now = Date.parse('2026-12-26T19:24:00Z');
const [table, four] = demoBills(now);
const minute = 60000;

it('stacks the most recent food changes, ignoring reminders and retaining a stable tie order', () => {
  const starters = dispatch(table, 'starters', 'send', now - minute);
  const repeated = dispatch(starters, 'starters', 'repeat', now);
  expect(activity(repeated, now)).toEqual({ label: 'Starters sent', at: now - minute });
  expect(activity(four, now)).toEqual({ label: 'Mains called', at: now - 12 * minute });
  const added = {
    ...table,
    items: [
      ...table.items,
      { ...table.items[0], billItemId: 'new', addedAt: new Date(now).toISOString() },
    ],
  };
  expect(activity(added, now)).toEqual({ label: 'Added', at: now });
  expect(arrangeLane([table, four], now)).toEqual([table, four]);
  expect(arrangeLane([repeated, four], now)).toEqual([four, repeated]);
  expect(arrangeLane([repeated, four], now, (bill) => bill === repeated)).toEqual([repeated, four]);
  const other = { ...table, billId: 'other' };
  expect(arrangeLane([other, table], now)).toEqual(arrangeLane([table, other], now));
});
it('keeps late takeaways first and moves made cheques behind outstanding ones', () => {
  const bags = demoBills(now).filter((bill) => bill.serviceType === 'takeaway');
  const [first, second] = bags;
  const made = dispatch(first, 'takeaway', 'send', now);
  const noTime = { ...second, billId: 'missing', collectionAt: undefined };
  expect(arrangeLane([second, noTime, first], now)).toEqual([first, second, noTime]);
  expect(arrangeLane([made, second, noTime], now)).toEqual([second, noTime, made]);
});
it('keeps the priority receipts open and uses stacks only when space runs out', () => {
  expect(layout(8, 8, 8)).toEqual({ full: 8, stacks: 0 });
  expect(layout(16, 8, 8)).toEqual({ full: 6, stacks: 2 });
  expect(layout(16, 5, 8)).toEqual({ full: 3, stacks: 2 });
  expect(layout(9, 8, 4)).toEqual({ full: 7, stacks: 1 });
  expect(layout(9, 1, 4)).toEqual({ full: 0, stacks: 1 });
  expect(layout(1, 1, 4)).toEqual({ full: 1, stacks: 0 });
});
it('opens a busy service with 16 eat-in and 9 takeaway cheques plus history', () => {
  const bills = demoBills(now, true);
  const visible = bills.filter((bill) => inPass(bill, now));
  expect(new Set(bills.map((bill) => bill.billId)).size).toBe(bills.length);
  expect(visible.filter((bill) => bill.serviceType === 'dine_in')).toHaveLength(16);
  expect(visible.filter((bill) => bill.serviceType === 'takeaway')).toHaveLength(9);
  expect(bills.length).toBeGreaterThan(visible.length);
});
