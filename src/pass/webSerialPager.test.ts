import { describe, expect, it, vi } from 'vitest';
import { ReadableStream, WritableStream } from 'node:stream/web';
import { WebSerialPager } from './webSerialPager';

const id = '5bca65c0-ab41-4a1f-8c2d-cb5bc14dce41';
function port(status: string, ready = true) {
  const writes: string[] = [];
  let input: ReadableStreamDefaultController<Uint8Array>;
  const readable = new ReadableStream<Uint8Array>({
    start(c) {
      input = c as unknown as typeof input;
    },
  });
  const writable = new WritableStream<Uint8Array>({
    write(chunk) {
      const line = new TextDecoder().decode(chunk);
      writes.push(line);
      const hello = JSON.parse(line).op === 'hello';
      const response = hello
        ? { v: 1, device: 'nomi-pass', firmware: '0.1.0', ready }
        : { v: 1, id, status };
      if (!hello) {
        input.enqueue(new TextEncoder().encode('{"v":1,"id":"stale","status":"sent"}\n'));
        if (status === 'silent') {
          return;
        }
        if (status === 'lost') {
          input.close();
          return;
        }
      }
      const data = new TextEncoder().encode(JSON.stringify(response) + '\r\n');
      input.enqueue(data.slice(0, 7));
      input.enqueue(data.slice(7));
    },
  });
  return {
    writes,
    readable: readable as unknown as globalThis.ReadableStream<Uint8Array>,
    writable: writable as unknown as globalThis.WritableStream<Uint8Array>,
    open: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
  };
}

describe('Web Serial pager', () => {
  it.each([
    ['sent', 'accepted'],
    ['busy', 'failed'],
    ['unknown', 'unknown'],
    ['lost', 'unknown'],
  ])('handles %s without retrying', async (status, result) => {
    const device = port(status);
    const pager = await WebSerialPager.connect(device, 0);
    expect(device.writes).toEqual(['{"v":1,"op":"hello"}\n']);
    expect(await pager.callGroup(id)).toBe(result);
    expect(device.writes[1]).toBe('{"v":1,"op":"page","id":"' + id + '"}\n');
    expect(device.writes).toHaveLength(2);
    await pager.close();
    expect(device.close).toHaveBeenCalledTimes(1);
  });
  it('times out on an unmatched acknowledgement and retires the session', async () => {
    const device = port('silent');
    const pager = await WebSerialPager.connect(device, 0);
    vi.useFakeTimers();
    try {
      const result = pager.callGroup(id);
      await vi.advanceTimersByTimeAsync(1600);
      expect(await result).toBe('unknown');
      expect(await pager.callGroup(id)).toBe('failed');
      expect(device.writes).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
  it('refuses disabled firmware without a page', async () => {
    const device = port('sent', false);
    await expect(WebSerialPager.connect(device, 0)).rejects.toThrow();
    expect(device.writes).toHaveLength(1);
    expect(device.close).toHaveBeenCalledOnce();
  });
});
