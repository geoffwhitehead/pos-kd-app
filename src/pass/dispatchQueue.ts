import type { DispatchCommand, postDispatch } from '../api/dispatch';
import { dispatch, project, type PassBill, type Target } from './dispatch';
import type { GroupAlert } from './pager';

type PageCommand = Exclude<DispatchCommand, { action: 'undo' }>;
export type QueueEntry = {
  attempted?: boolean;
  phase: 'check' | 'failed' | 'ready';
  command: DispatchCommand;
};
export type Journal = {
  read(): Promise<QueueEntry[]>;
  put(entry: QueueEntry): Promise<void>;
  remove(id: string): Promise<void>;
};
type Post = (command: DispatchCommand) => ReturnType<typeof postDispatch>;
type SyncResult = { command: DispatchCommand } & Awaited<ReturnType<Post>>;

function buildCommand(bill: PassBill, target: Target, repeat: boolean): PageCommand | null {
  const at = Date.now();
  const action = repeat ? 'repeat' : 'send';
  if (dispatch(bill, target, action, at) === bill) {
    return null;
  }
  const base = {
    requestId: crypto.randomUUID(),
    billId: bill.billId,
    displayRef: bill.displayRef,
    occurredAt: new Date(at).toISOString(),
  };
  if (repeat) {
    return target === 'all' ? null : { ...base, action: 'repeat', target };
  }
  const ids = project(bill)
    .courses.filter((course) => target === 'all' || course.key === target)
    .flatMap((course) => course.outstanding.map((item) => item.billItemId));
  if (target === 'unmapped' || !ids.length || new Set(ids).size !== ids.length) {
    return null;
  }
  return { ...base, action: 'send', target, billItemIds: ids };
}

export class DispatchQueue {
  private busy = new Set<string>();
  private syncing = false;
  private submitting?: string;
  constructor(
    private journal: Journal,
    private alerts: GroupAlert
  ) {}
  entries() {
    return this.journal.read();
  }

  async tap(bill: PassBill, target: Target, repeat = false): Promise<QueueEntry | null> {
    if (this.busy.has(bill.billId)) {
      return null;
    }
    const command = buildCommand(bill, target, repeat);
    if (!command) {
      return null;
    }
    this.busy.add(bill.billId);
    try {
      const existing = await this.entries();
      if (
        existing.some(
          (entry) =>
            entry.command.billId === bill.billId &&
            (entry.phase !== 'ready' ||
              (entry.command.action === 'send' &&
                command.action === 'send' &&
                entry.command.billItemIds.some((id) => command.billItemIds.includes(id))))
        )
      ) {
        return null;
      }
      return await this.page(command, command.requestId);
    } finally {
      this.busy.delete(bill.billId);
    }
  }

  private async page(command: PageCommand, attemptId: string) {
    // Persist uncertainty before entering the only code path that can transmit.
    await this.journal.put({ phase: 'check', command });
    const result = await this.alerts.request(attemptId, command.action === 'repeat');
    const entry: QueueEntry = {
      command,
      phase: result === 'accepted' ? 'ready' : result === 'failed' ? 'failed' : 'check',
    };
    await this.journal.put(entry);
    return entry;
  }

  async resolve(
    bill: PassBill,
    requestId: string,
    choice: 'manual' | 'retry' | 'discard'
  ): Promise<QueueEntry | null> {
    if (this.busy.has(bill.billId)) {
      return null;
    }
    this.busy.add(bill.billId);
    try {
      const entry = (await this.entries()).find((row) => row.command.requestId === requestId);
      if (!entry || entry.phase === 'ready') {
        return null;
      }
      const { command } = entry;
      if (
        command.action === 'undo' ||
        command.billId !== bill.billId ||
        command.displayRef !== bill.displayRef
      ) {
        return null;
      }
      if (choice === 'discard') {
        await this.journal.remove(requestId);
        return null;
      }
      const current = buildCommand(bill, command.target, command.action === 'repeat');
      if (
        !current ||
        (command.action === 'send' &&
          (current.action !== 'send' ||
            command.billItemIds.some((id) => !current.billItemIds.includes(id))))
      ) {
        return null;
      }
      if (choice === 'retry') {
        return await this.page(command, crypto.randomUUID());
      }
      const ready: QueueEntry = { command, phase: 'ready' };
      await this.journal.put(ready);
      return ready;
    } finally {
      this.busy.delete(bill.billId);
    }
  }

  async undo(sent: QueueEntry) {
    const { command } = sent;
    const now = Date.now();
    if (
      sent.phase !== 'ready' ||
      command.action !== 'send' ||
      this.busy.has(command.billId) ||
      now >= Date.parse(command.occurredAt) + 5000
    ) {
      return null;
    }
    this.busy.add(command.billId);
    try {
      // A local-only send must not be replayed minutes later with an expired undo.
      const pending = (await this.entries()).find(
        (row) => row.command.requestId === command.requestId
      );
      if (pending && !pending.attempted && this.submitting !== command.requestId) {
        await this.journal.remove(command.requestId);
        return null;
      }
      const entry: QueueEntry = {
        phase: 'ready',
        command: {
          action: 'undo',
          target: command.target,
          undoOf: command.requestId,
          requestId: crypto.randomUUID(),
          billId: command.billId,
          displayRef: command.displayRef,
          occurredAt: new Date(now).toISOString(),
        },
      };
      await this.journal.put(entry);
      return entry;
    } finally {
      this.busy.delete(command.billId);
    }
  }

  // Only run against a successful board read. Missing bills during an outage
  // must never be mistaken for paid bills. No pager is used during replay.
  async sync(
    openBills: Pick<PassBill, 'billId' | 'displayRef'>[],
    post: Post
  ): Promise<SyncResult[]> {
    if (this.syncing) {
      return [];
    }
    this.syncing = true;
    const results: SyncResult[] = [];
    const blocked = new Set<string>();
    try {
      for (const { command, phase } of await this.entries()) {
        const { billId, displayRef, requestId } = command;
        if (blocked.has(billId) || this.busy.has(billId)) {
          continue;
        }
        if (!openBills.some((bill) => bill.billId === billId && bill.displayRef === displayRef)) {
          await this.journal.remove(requestId);
          results.push({ command, ok: false, status: 409, code: 'stale_bill' });
          continue;
        }
        if (phase !== 'ready') {
          blocked.add(billId);
          continue;
        }
        this.submitting = requestId;
        // An undo may have removed this row while an earlier bill was syncing.
        const current = (await this.entries()).find((row) => row.command.requestId === requestId);
        if (!current || current.phase !== 'ready' || this.busy.has(billId)) {
          this.submitting = undefined;
          continue;
        }
        if (!current.attempted) {
          await this.journal.put({ ...current, attempted: true });
        }
        const reply = await post(command).catch(() => null);
        this.submitting = undefined;
        if (!reply) {
          break;
        }
        results.push({ command, ...reply });
        if (!reply.ok) {
          if (reply.status !== 409 && reply.status !== 400) {
            break;
          }
          blocked.add(billId);
        }
        await this.journal.remove(requestId);
      }
      return results;
    } finally {
      this.submitting = undefined;
      this.syncing = false;
    }
  }
}
