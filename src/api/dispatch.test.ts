import { afterEach, expect, it, vi } from 'vitest';
import { normalizeKitchenDisplayResponse } from './fetchKitchenDisplay';
import { postDispatch } from './dispatch';
import { refreshSession } from './refreshSession';
vi.mock('./refreshSession', () => ({ refreshSession: vi.fn() }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
const at = '2026-12-26T13:00:00Z';
const dispatch = {
  remaining: 1,
  remainingById: { one: 1 },
  covered: {},
  revision: 2,
  completedAt: null,
  stamps: {},
  tracked: true,
};
const item = {
  id: 'one',
  quantity: 1,
  name: 'Curry',
  groupLabel: 'Food',
  modifiers: [],
  printerGroup: { name: 'Kitchen', id: 'k' },
  course: 'takeaway' as const,
};
const takeaway = {
  billId: 'b',
  billRef: 'B104',
  displayRef: '104',
  serviceType: 'takeaway' as const,
  hasOpenBill: true,
  updatedAt: at,
  collectionAt: at,
  takeawayName: 'Guest',
  items: [item, { ...item, id: 'two', course: null, printerGroup: { name: 'Bar', id: 'd' } }],
  dispatch,
};
const payload = {
  source: 'diary' as const,
  warnings: [],
  freshness: { bookingsLastSuccessAt: at, redisBacked: true },
  boardRows: [],
  activeOrders: { inHouse: [], takeaway: [takeaway] },
};
const session = { accessToken: 'access', refreshToken: 'refresh' };
const command = {
  action: 'send' as const,
  target: 'takeaway' as const,
  billId: 'b',
  displayRef: '104',
  requestId: 'gesture',
  occurredAt: at,
  billItemIds: ['one'],
};
it('keeps food, reference and collection time on Pass, limits names and preserves FOH drinks', () => {
  const pass = normalizeKitchenDisplayResponse(payload, false, Date.parse(at), true).activeOrders
    .takeaway[0];
  expect(pass).toMatchObject({
    billRef: 'B104',
    partyName: 'Guest',
    collectionAt: at,
    dispatch,
    items: [{ course: 'takeaway' }],
  });
  const kitchen = normalizeKitchenDisplayResponse(payload, false).activeOrders.takeaway[0];
  expect(kitchen.partyName).toBeNull();
  expect(kitchen.dispatch).toEqual(dispatch);
  expect(
    normalizeKitchenDisplayResponse(payload, true).activeOrders.takeaway[0].items
  ).toHaveLength(2);
});
it('uses the same gesture after a 401 and never automatically retries a conflict', async () => {
  vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.com');
  vi.mocked(refreshSession).mockResolvedValue({ ...session, accessToken: 'new' });
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ ok: true, dispatch }))
    .mockResolvedValueOnce(Response.json({ ok: false, code: 'stale_bill' }, { status: 409 }));
  vi.stubGlobal('fetch', fetcher);
  expect(await postDispatch(session, command)).toEqual({ ok: true, dispatch });
  expect(fetcher.mock.calls[1][1].headers.Authorization).toBe('Bearer new');
  expect(fetcher.mock.calls[1][1].body).toBe(fetcher.mock.calls[0][1].body);
  expect(await postDispatch(session, command)).toEqual({
    ok: false,
    status: 409,
    code: 'stale_bill',
  });
  expect(fetcher).toHaveBeenCalledTimes(3);
});
