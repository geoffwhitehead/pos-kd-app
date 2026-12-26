import type { ActiveOrderCard, DispatchProgress } from '../types/kitchenDisplay';
import { dispatch, project, quantity, type PassBill } from './dispatch';
import type { QueueEntry } from './dispatchQueue';

type PassOrder = Pick<
  ActiveOrderCard,
  | 'billId'
  | 'displayRef'
  | 'serviceType'
  | 'partyName'
  | 'collectionAt'
  | 'items'
  | 'tableCalls'
  | 'dispatch'
> & { createdAt?: string };
type Receipt = { billId: string; dispatch: DispatchProgress };

// Overlay identifiers only. The latest board always owns the items, notes,
// current table, collection time and the lifetime of the cheque.
export function passBill(
  order: PassOrder,
  queue: QueueEntry[],
  receipt?: Receipt
): PassBill | null {
  if (!order.dispatch || order.serviceType === 'unassigned') {
    return null;
  }
  const progress =
    receipt?.billId === order.billId && receipt.dispatch.revision > order.dispatch.revision
      ? receipt.dispatch
      : order.dispatch;
  let bill: PassBill = {
    billId: order.billId,
    createdAt: order.createdAt,
    displayRef: order.displayRef,
    items: order.items,
    serviceType: order.serviceType,
    partyName: order.partyName,
    collectionAt: order.collectionAt,
    tableCalls: order.tableCalls,
    covered: progress.covered,
    remainingById: progress.remainingById,
    stamps: progress.stamps,
    calls: [],
  };
  for (const course of project(bill).courses) {
    if (!course.stamp) {
      continue;
    }
    const at = course.stamp.last;
    const items = course.items.filter((item) => progress.covered[item.billItemId] != null);
    if (!items.length) {
      continue;
    }
    const same = bill.calls.find((call) => call.at === at);
    if (same) {
      same.target = 'all';
      same.quantity += quantity(items);
    } else {
      bill.calls.push({ at, target: course.key, quantity: quantity(items) });
    }
  }
  const commands = queue
    .filter(
      (row) =>
        row.phase === 'ready' &&
        row.command.billId === order.billId &&
        row.command.displayRef === order.displayRef
    )
    .map((row) => row.command);
  const undone = new Set(
    commands.flatMap((command) => (command.action === 'undo' ? [command.undoOf] : []))
  );
  for (const command of commands) {
    if (command.action === 'undo' || undone.has(command.requestId)) {
      continue;
    }
    const at = Date.parse(command.occurredAt);
    if (command.action === 'repeat') {
      if ((bill.stamps[command.target]?.last ?? 0) < at) {
        bill = dispatch(bill, command.target, 'repeat', at);
      }
      continue;
    }
    const visible = new Set(command.billItemIds);
    const items = bill.items.filter((item) => visible.has(item.billItemId));
    if (items.length !== visible.size) {
      continue;
    }
    const partial = dispatch({ ...bill, items }, command.target, 'send', at);
    bill = { ...partial, items: bill.items };
  }
  return bill;
}
