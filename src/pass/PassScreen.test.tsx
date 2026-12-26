import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PassCard } from './PassCard';
import { PassScreen } from './PassScreen';
import { postDispatch } from '../api/dispatch';
import { WebSerialPager } from './webSerialPager';
import type { QueueEntry } from './dispatchQueue';
import { demoBills } from './fixtures';
import type { KitchenDisplayResponse } from '../types/kitchenDisplay';
const db = new Map<string, QueueEntry>();
vi.mock('./passJournal', () => ({
  withPassJournal: async (_: string, run: Function) => {
    await run({
      read: async () => [...db.values()],
      put: async (entry: QueueEntry) => db.set(entry.command.requestId, entry),
      remove: async (id: string) => db.delete(id),
    });
    return true;
  },
}));
vi.mock('../api/dispatch', () => ({ postDispatch: vi.fn() }));
const session = {
  accessToken: 'access',
  refreshToken: 'pos2.90000000-1000-4000-8000-000000000001.token',
};
const bag = demoBills(Date.now()).find((b) => b.displayRef === '104')!;
const progress = {
  tracked: true,
  remaining: 6,
  remainingById: {},
  revision: 0,
  completedAt: null,
  covered: {},
  stamps: {},
};
const data = {
  activeOrders: { inHouse: [], takeaway: [{ ...bag, dispatch: progress }] },
} as unknown as KitchenDisplayResponse;
const view = (board = data) => <PassScreen session={session} data={board} error={null} />;
const original = Object.getOwnPropertyDescriptor(navigator, 'serial');
afterEach(() => {
  db.clear();
  vi.restoreAllMocks();
  vi.resetAllMocks();
  if (original) {
    Object.defineProperty(navigator, 'serial', original);
  } else {
    Reflect.deleteProperty(navigator, 'serial');
  }
});
it('shows failed USB calls for manual recovery and keeps a confirmed write over a stale board', async () => {
  const now = Date.now();
  vi.mocked(postDispatch).mockResolvedValue({
    ok: true,
    dispatch: {
      ...progress,
      revision: 1,
      remaining: 0,
      completedAt: now,
      covered: Object.fromEntries(bag.items.map((item) => [item.billItemId, now])),
      stamps: { takeaway: { first: now, last: now, count: 1, completed: now } },
    },
  });
  const { rerender } = render(view());
  fireEvent.click(await screen.findByRole('button', { name: 'Ready · takeaway' }));
  expect(await screen.findByText('Record manual call')).toBeVisible();
  expect(postDispatch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Record manual call'));
  await waitFor(() => expect(postDispatch).toHaveBeenCalledTimes(1));
  expect(await screen.findByText('✓ Made')).toBeVisible();
  rerender(view({ ...data }));
  expect(screen.getByText('✓ Made')).toBeVisible();
  await act(async () => {
    rerender(view({ ...data, activeOrders: { inHouse: [], takeaway: [], unassigned: [] } }));
  });
  expect(screen.queryByText('✓ Made')).toBeNull();
});
it('connects only by gesture, never automatically replays uncertain radio and closes on unmount', async () => {
  const requestPort = vi.fn(async () => ({}));
  Object.defineProperty(navigator, 'serial', { value: { requestPort }, configurable: true });
  const pager = { callGroup: vi.fn(async () => 'unknown'), close: vi.fn(async () => {}) };
  vi.spyOn(WebSerialPager, 'connect').mockResolvedValue(pager as unknown as WebSerialPager);
  const { rerender, unmount } = render(view());
  const connect = await screen.findByRole('button', { name: 'Connect pager' });
  expect(requestPort).not.toHaveBeenCalled();
  fireEvent.click(connect);
  await screen.findByText('Pager connected');
  fireEvent.click(screen.getByRole('button', { name: 'Ready · takeaway' }));
  await screen.findByText(/Check pager/);
  rerender(view({ ...data }));
  expect(pager.callGroup).toHaveBeenCalledTimes(1);
  expect(postDispatch).not.toHaveBeenCalled();
  unmount();
  await waitFor(() => expect(pager.close).toHaveBeenCalled());
});

it('separates added portions from those already packed on the same line', () => {
  const line = { ...bag.items[0], quantity: 3 };
  const bill = { ...bag, items: [line], remainingById: { [line.billItemId]: 1 } };
  render(
    <PassCard bill={bill} now={Date.now()} compact={false} ringing={false} onCall={vi.fn()} />
  );
  expect(screen.getByText('1×').parentElement).not.toHaveClass('covered');
  expect(screen.getByText('2×').parentElement).toHaveClass('covered');
  expect(screen.getByRole('button', { name: 'Ready · takeaway' })).toBeEnabled();
});
