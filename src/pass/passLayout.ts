import { courseView, names, type PassBill, type PassQueue, type Target } from './dispatch';
import { firstMainsCall } from './passTimers';

// Use food events only. Poll timestamps, drinks and repeat buzzes should never
// push an order out of the working area.
export function activity(bill: PassBill, now: number, queue?: PassQueue) {
  const items = queue
    ? courseView(bill, queue).courses.flatMap((course) => course.items)
    : bill.items;
  const times = items.map((item) => Date.parse(item.addedAt ?? '')).filter(Number.isFinite);
  const first = times.length ? Math.min(...times) : Date.parse(bill.createdAt ?? '');
  const latest = times.length ? Math.max(...times) : first;
  let event = { at: latest, label: latest > first ? 'Added' : 'Opened' };
  const call = firstMainsCall(bill, first, now);
  if (
    (!queue || queue === 'mains') &&
    Number.isFinite(call) &&
    call >= latest &&
    bill.items.some((item) => item.course === 'mains')
  ) {
    event = { at: call, label: 'Mains called' };
  }
  for (const [key, stamp] of Object.entries(bill.stamps)) {
    if (
      queue &&
      key !== queue &&
      !(queue === 'mains' && key === 'starters') &&
      !(queue === 'desserts' && key === 'mains')
    ) {
      continue;
    }
    if (stamp && (!Number.isFinite(event.at) || stamp.completed >= event.at)) {
      event = { at: stamp.completed, label: names[key as keyof typeof names] + ' sent' };
    }
  }
  return event;
}

export function arrangeLane(
  bills: PassBill[],
  now: number,
  needsHelp?: (bill: PassBill) => boolean,
  queue?: PassQueue
) {
  return bills
    .map((bill) => {
      const { takeaway, completedAt, courses } = courseView(bill, queue);
      const waiting =
        queue && courses.every((course) => course.locked && course.key !== 'unmapped');
      const priority = needsHelp?.(bill) ? 0 : completedAt != null ? 3 : waiting ? 2 : 1;
      const at =
        completedAt ??
        (takeaway ? Date.parse(bill.collectionAt ?? '') : activity(bill, now, queue).at);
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

export function laneBills(
  bills: PassBill[],
  queue: PassQueue,
  now: number,
  needsHelp?: (bill: PassBill) => boolean
) {
  const visible = bills.filter((bill) => {
    const { courses, remaining, completedAt } = courseView(bill, queue);
    return (
      courses.length > 0 &&
      (remaining > 0 || (completedAt != null && now - completedAt < 300000) || needsHelp?.(bill))
    );
  });
  return arrangeLane(visible, now, needsHelp, queue);
}

export function recentBills(bills: PassBill[]) {
  return bills
    .flatMap((bill) => {
      const at = Math.max(...Object.values(bill.stamps).map((stamp) => stamp.last));
      if (!Number.isFinite(at)) {
        return [];
      }
      const targets = Object.entries(bill.stamps).filter(([, stamp]) => stamp.last === at);
      const title = targets.length > 1 ? names.all : names[targets[0][0] as Target];
      return [{ bill, at, title }];
    })
    .sort((left, right) => right.at - left.at);
}

export const runnerWindowMs = 5 * 60000;

export function runnerCalls(bills: PassBill[], now: number) {
  return bills
    .flatMap((bill) => {
      // A repeat replaces the course's last stamp. All ready stamps several
      // courses at the same instant, so show one destination for that call.
      const groups = new Map<number, Target[]>();
      for (const [course, stamp] of Object.entries(bill.stamps)) {
        if (!Number.isFinite(stamp.last) || now - stamp.last >= runnerWindowMs) {
          continue;
        }
        groups.set(stamp.last, [...(groups.get(stamp.last) ?? []), course as Target]);
      }
      return Array.from(groups, ([at, targets]) => {
        const target = targets.length === 1 ? targets[0] : 'all';
        return { bill, at, target, title: names[target] };
      });
    })
    .sort((a, b) => b.at - a.at);
}
