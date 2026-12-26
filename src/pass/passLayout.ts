import { names, project, type PassBill } from './dispatch';
import { firstMainsCall } from './passTimers';

// Use food events only. Poll timestamps, drinks and repeat buzzes should never
// push an order out of the working area.
export function activity(bill: PassBill, now: number) {
  const times = bill.items.map((item) => Date.parse(item.addedAt ?? '')).filter(Number.isFinite);
  const first = times.length ? Math.min(...times) : Date.parse(bill.createdAt ?? '');
  const latest = times.length ? Math.max(...times) : first;
  let event = { at: latest, label: latest > first ? 'Added' : 'Opened' };
  const call = firstMainsCall(bill, first, now);
  if (
    Number.isFinite(call) &&
    call >= latest &&
    bill.items.some((item) => item.course === 'mains')
  ) {
    event = { at: call, label: 'Mains called' };
  }
  for (const [key, stamp] of Object.entries(bill.stamps)) {
    if (stamp && (!Number.isFinite(event.at) || stamp.completed >= event.at)) {
      event = { at: stamp.completed, label: names[key as keyof typeof names] + ' sent' };
    }
  }
  return event;
}

export function arrangeLane(
  bills: PassBill[],
  now: number,
  needsHelp?: (bill: PassBill) => boolean
) {
  return bills
    .map((bill) => {
      const { takeaway, completedAt } = project(bill);
      const priority = needsHelp?.(bill) ? 0 : completedAt == null ? 1 : 2;
      const at =
        completedAt ?? (takeaway ? Date.parse(bill.collectionAt ?? '') : activity(bill, now).at);
      // Keep an undated table visible. Unscheduled bags follow scheduled ones.
      return { bill, priority, at: Number.isFinite(at) ? at : takeaway ? Infinity : -Infinity };
    })
    .sort(
      (a, b) => a.priority - b.priority || a.at - b.at || a.bill.billId.localeCompare(b.bill.billId)
    )
    .map(({ bill }) => bill);
}

export function layout(count: number, columns: number, depth: number) {
  if (!columns || count <= columns) {
    return { full: count, stacks: 0 };
  }
  // Replacing one full receipt with a stack creates depth - 1 extra spaces.
  // Keep at least one full receipt on multi-column screens.
  const stacks = Math.min(Math.ceil((count - columns) / (depth - 1)), Math.ceil(columns / 2));
  return { full: columns - stacks, stacks };
}
