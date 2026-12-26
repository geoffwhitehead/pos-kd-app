import type { Pager, PageResult } from './pager';

// Only the managed screen may supply a user-authorised port. No automatic discovery or replay.
export interface PagerPort {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readonly readable: ReadableStream<Uint8Array> | null;
  readonly writable: WritableStream<Uint8Array> | null;
}

type Reply = {
  v?: number;
  device?: string;
  firmware?: string;
  ready?: boolean;
  id?: string;
  status?: string;
};
export class WebSerialPager implements Pager {
  private busy = false;
  private closed = false;
  private constructor(
    private port: PagerPort,
    private reader: ReadableStreamDefaultReader<Uint8Array>,
    private writer: WritableStreamDefaultWriter<Uint8Array>
  ) {}
  static async connect(port: PagerPort, startupMs = 1500) {
    await port.open({ baudRate: 115200 });
    if (!port.readable || !port.writable) {
      await port.close();
      throw new Error('USB streams unavailable');
    }
    const pager = new WebSerialPager(port, port.readable.getReader(), port.writable.getWriter());
    try {
      // Opening a serial port may reset an ESP32. Allow boot output to settle.
      await new Promise((resolve) => setTimeout(resolve, startupMs));
      const hello = await pager.exchange({ v: 1, op: 'hello' });
      if (hello.device !== 'nomi-pass' || !hello.firmware || hello.ready !== true) {
        throw new Error('Incompatible or disabled pager');
      }
      return pager;
    } catch (error) {
      await pager.close();
      throw error;
    }
  }

  private async exchange(command: { v: 1; op: 'hello' | 'page'; id?: string }) {
    const run = async () => {
      await this.writer.write(new TextEncoder().encode(JSON.stringify(command) + '\n'));
      const decoder = new TextDecoder();
      let buffer = '';
      while (!this.closed) {
        const { value, done } = await this.reader.read();
        if (done) {
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        if (buffer.length > 4096) {
          throw new Error('Invalid USB framing');
        }
        for (const line of lines) {
          let reply: Reply;
          try {
            reply = JSON.parse(line);
          } catch {
            continue;
          }
          if (reply?.v === 1 && reply.id === command.id) {
            return reply;
          }
        }
      }
      throw new Error('Pager disconnected');
    };
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        run(),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error('Pager timed out')), 1500);
        }),
      ]);
    } finally {
      clearTimeout(timeout);
    }
  }

  async callGroup(id: string): Promise<PageResult> {
    if (this.busy || this.closed || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)) {
      return 'failed';
    }
    this.busy = true;
    try {
      const { status } = await this.exchange({ v: 1, op: 'page', id });
      if (status === 'sent') {
        return 'accepted';
      }
      if (status === 'busy' || status === 'disabled') {
        return 'failed';
      }
    } catch {
      // A write may have reached the radio. Drop this session without replay.
    } finally {
      this.busy = false;
    }
    await this.close();
    return 'unknown';
  }

  async close() {
    if (this.closed) {
      return;
    }
    this.closed = true;
    await Promise.allSettled([this.reader.cancel(), this.writer.abort()]);
    this.reader.releaseLock();
    this.writer.releaseLock();
    await this.port.close().catch(() => undefined);
  }
}
