import { expect, it, vi } from 'vitest';
import { demoBills } from './fixtures';
import { FakePager, GroupAlert } from './pager';
import { DispatchQueue, type QueueEntry } from './dispatchQueue';

const [first, second] = demoBills(Date.now());
function setup(result: 'accepted' | 'failed' | 'unknown' = 'accepted') {
  const data = new Map<string, QueueEntry>();
  const store = {
    read: async () => [...data.values()],
    put: async (entry: QueueEntry) => {
      data.set(entry.command.requestId, entry);
    },
    remove: async (id: string) => {
      data.delete(id);
    },
  };
  const pager = new FakePager(result);
  const alerts = new GroupAlert(pager);
  const reload = () => new DispatchQueue(store, alerts);
  const queue = reload();
  const post = vi.fn().mockResolvedValue({ ok: true, dispatch: { revision: 1 } });
  return { queue, pager, reload, store, post };
}
it('persists before radio, guards double taps, and retries HTTP only after a lost response', async () => {
  const { pager, queue, store, reload, post } = setup();
  const call = vi.spyOn(pager, 'callGroup').mockImplementation(async () => {
    expect((await store.read())[0].phase).toBe('check');
    return 'accepted';
  });
  const results = await Promise.all([queue.tap(first, 'starters'), queue.tap(first, 'starters')]);
  expect(results).toMatchObject([{ phase: 'ready' }, null]);
  const command = results[0]!.command;
  expect(command).toMatchObject({
    billId: first.billId,
    billItemIds: expect.any(Array),
    action: 'send',
  });
  expect(JSON.stringify(await store.read())).not.toContain(first.items[0].name);
  post.mockRejectedValueOnce(new Error('offline'));
  await queue.sync([first], post);
  expect(await store.read()).toHaveLength(1);
  await reload().sync([first], post);
  expect(post.mock.calls.map(([input]) => input)).toEqual([command, command]);
  expect(await store.read()).toEqual([]);
  expect(call).toHaveBeenCalledTimes(1);
});
it('never auto-sends an uncertain page and permits a deliberate manual record without RF', async () => {
  const { pager, queue, reload, post } = setup('unknown');
  const record = await queue.tap(first, 'starters');
  const restored = reload();
  expect(record?.phase).toBe('check');
  await restored.sync([first], post);
  expect(post).not.toHaveBeenCalled();
  expect(await restored.tap(first, 'starters')).toBeNull();
  await restored.resolve(first, record!.command.requestId, 'manual');
  await restored.sync([first], post);
  expect(post).toHaveBeenCalledWith(record?.command);
  expect(pager.attempts).toHaveLength(1);
});
it('retries a known failure with a new radio ID but a stable HTTP ID', async () => {
  const { pager, queue, post } = setup('failed');
  const result = await queue.tap(first, 'starters');
  expect(result?.phase).toBe('failed');
  pager.result = 'accepted';
  await queue.resolve(first, result!.command.requestId, 'retry');
  await queue.sync([first], post);
  expect(new Set(pager.attempts).size).toBe(2);
  expect(post).toHaveBeenCalledWith(result?.command);
});
it('discards replaced cheques and blocks replay of conflicts without losing another cheque', async () => {
  const { queue, store, post, pager } = setup();
  await queue.tap(first, 'starters');
  await queue.tap(second, 'mains');
  expect(pager.attempts).toHaveLength(1);
  expect(await store.read()).toHaveLength(2);
  post.mockResolvedValueOnce({ ok: false, status: 409, code: 'outdated_items' });
  const results = await queue.sync([{ ...first, billId: 'other' }, second], post);
  expect(post).toHaveBeenCalledTimes(1);
  expect(results).toMatchObject([{ code: 'stale_bill' }, { code: 'outdated_items' }]);
  expect(await store.read()).toHaveLength(0);
});
it('never calls the pager if the journal fails, or for a locked course', async () => {
  const { pager, queue, store } = setup();
  expect(await queue.tap(first, 'mains')).toBeNull();
  store.put = async () => {
    throw new Error('full');
  };
  await expect(queue.tap(first, 'starters')).rejects.toThrow('full');
  expect(pager.attempts).toEqual([]);
});

it('replays a send and undo in gesture order without another physical alert', async () => {
  const { queue, post, pager } = setup();
  const record = await queue.tap(first, 'starters');
  await queue.sync([first], post);
  const undo = await queue.undo(record!);
  expect(undo?.command).toMatchObject({ action: 'undo', undoOf: record?.command.requestId });
  await queue.sync([first], post);
  expect(post.mock.calls.map(([command]) => command.action)).toEqual(['send', 'undo']);
  expect(pager.attempts).toHaveLength(1);
});

it('does not rebuzz a stale repeat after the till reopens the course', async () => {
  const { queue, pager } = setup('unknown');
  const record = await queue.tap(second, 'starters', true);
  const changed = {
    ...second,
    items: [...second.items, { ...second.items[0], billItemId: 'new' }],
  };
  expect(await queue.resolve(changed, record!.command.requestId, 'retry')).toBeNull();
  expect(pager.attempts).toHaveLength(1);
});

it('cancels a wholly offline send locally so reconnect cannot mark it made after undo expires', async () => {
  const { queue, post, pager, store } = setup();
  const record = await queue.tap(first, 'starters');
  await queue.undo(record!);
  expect(await store.read()).toEqual([]);
  await queue.sync([first], post);
  expect(post).not.toHaveBeenCalled();
  expect(pager.attempts).toHaveLength(1);
});
