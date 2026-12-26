import { expect, it } from 'vitest';
import { dispatchSummary } from './dispatchSummary';
import { sampleKitchenDisplayResponse } from '../test/fixtures/kitchenDisplay';
import { getServiceStats } from './boardStats';
import { serviceSummary } from '../foh/service';
import { defaultThresholds, orderTimers } from '../foh/timers';
import { demoBills } from '../pass/fixtures';
import type { ActiveOrderCard } from '../types/kitchenDisplay';

const now = Date.parse('2026-12-26T19:24:00Z');
const at = (minutes: number) => new Date(now + minutes * 60000).toISOString();
function order(id: string, remaining: number, takeaway = false): ActiveOrderCard {
  const dish = demoBills(now)[0].items[0];
  return {
    ...sampleKitchenDisplayResponse.activeOrders.inHouse[0],
    billId: id,
    displayRef: id,
    serviceType: takeaway ? 'takeaway' : 'dine_in',
    collectionAt: takeaway ? at(-2) : undefined,
    foodOrderedAt: at(-50),
    lastDrinkAt: at(-50),
    hasStarters: true,
    createdAt: at(-50),
    updatedAt: at(-1),
    tableCalls: [],
    items: [{ ...dish, billItemId: 'one', quantity: 2 }],
    dispatch: {
      revision: 1,
      remaining,
      remainingById: { one: remaining },
      covered: {},
      completedAt: remaining ? null : now - 60000,
      tracked: true,
      stamps: {},
    },
  };
}
it('counts joined kitchen work once, keeps occupied tables and preserves drink alerts after sending', () => {
  const active = order('1', 1);
  const done = order('2', 0);
  const data = {
    ...sampleKitchenDisplayResponse,
    activeOrders: {
      inHouse: [active, { ...active, displayRef: '3' }, done],
      takeaway: [],
      unassigned: [],
    },
  };
  const summary = dispatchSummary(data, now);
  expect(summary.inHouse).toHaveLength(1);
  expect(summary.inHouse[0].items[0].quantity).toBe(1);
  expect(summary.dishes).toBe(1);
  expect(getServiceStats(data)).toMatchObject({ activeTables: 3, kitchenCheques: 1 });
  expect(orderTimers(done, now, defaultThresholds).map((t) => t.label)).toEqual(['Drinks']);
  expect(active.items[0].quantity).toBe(2);
});
it('splits preparation and collection overdue, ignores missing times and retains delayed ready orders', () => {
  const made = { ...order('102', 0, true), delayed: true };
  const preparing = order('104', 2, true);
  const future = { ...order('105', 1, true), collectionAt: at(10) };
  const noTime = { ...order('106', 0, true), collectionAt: undefined };
  const data = {
    ...sampleKitchenDisplayResponse,
    activeOrders: { inHouse: [], takeaway: [future, made, noTime, preparing], unassigned: [] },
  };
  const counts = dispatchSummary(data, now);
  expect(counts).toMatchObject({ dishes: 3, kitchenOverdue: 1, collectionOverdue: 1 });
  expect(getServiceStats(data)).toMatchObject({ takeawayLive: 2 });
  const summary = serviceSummary(data, now);
  expect(summary.takeaway.map((o) => o.billId)).toEqual(['104', '105', '102', '106']);
  expect(summary.ready).toEqual([made, noTime]);
  expect(summary.overdue).toEqual([preparing]);
});
