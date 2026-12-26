import type { ActiveOrderCard, DispatchProgress, KitchenItem } from '../types/kitchenDisplay';

export const names = {
  starters: 'Starters',
  mains: 'Mains',
  desserts: 'Desserts',
  takeaway: 'Takeaway',
  unmapped: 'Unmapped',
  all: 'All food',
};
export type Target = keyof typeof names;
type Course = Exclude<Target, 'all'>;
type Call = { at: number; target: Target; quantity: number };

export type PassBill = Pick<
  ActiveOrderCard,
  'billId' | 'displayRef' | 'serviceType' | 'partyName' | 'collectionAt' | 'items' | 'tableCalls'
> & {
  createdAt?: string;
  covered: Record<string, number>;
  stamps: DispatchProgress['stamps'];
  remainingById?: DispatchProgress['remainingById'];
  calls: Call[];
};
export const alertWindow = 5000;
const sequence: Course[] = ['starters', 'mains', 'desserts', 'unmapped'];

function classify(item: KitchenItem): Course {
  const key = item.course;
  return key === 'starters' || key === 'mains' || key === 'desserts' ? key : 'unmapped';
}

export function quantity(items: KitchenItem[]) {
  return items.reduce((sum, item) => sum + item.quantity, 0);
}

export function project(bill: PassBill) {
  const takeaway = bill.serviceType === 'takeaway';
  const keys: Course[] = takeaway ? ['takeaway'] : sequence;
  let waiting = false;
  const courses = keys.flatMap((key) => {
    const items = bill.items.filter((item) => takeaway || classify(item) === key);
    if (!items.length) {
      return [];
    }
    const stamp = bill.stamps[key];
    const locked = waiting || key === 'unmapped';
    if (!stamp) {
      waiting = true;
    }
    const outstanding = items.flatMap((item) => {
      const id = item.billItemId;
      if (bill.covered[id] != null) {
        return [];
      }
      const left = bill.remainingById?.[id];
      return left != null && left > 0 && left < item.quantity
        ? [{ ...item, quantity: left }]
        : [item];
    });
    return [{ key, items, stamp, locked, outstanding }];
  });
  const pending = courses.filter((course) => course.outstanding.length > 0);
  const remaining = pending.reduce((total, course) => total + quantity(course.outstanding), 0);
  const completedAt =
    courses.length && !remaining
      ? Math.max(
          ...courses.flatMap((course) => course.items.map((item) => bill.covered[item.billItemId]))
        )
      : null;
  const canSendAll =
    !takeaway && (pending.length > 1 || pending.some((course) => course.key === 'unmapped'));
  return { takeaway, courses, remaining, completedAt, canSendAll };
}

export type PassQueue = 'starters' | 'mains' | 'desserts' | 'takeaway';

// Project after deriving locks from the entire cheque. The original bill always
// goes to dispatch, including for Buzz all and retries.
export function courseView(bill: PassBill, queue?: PassQueue) {
  const whole = project(bill);
  if (!queue) {
    return whole;
  }
  const matches = (key: Course) => key === queue || (key === 'unmapped' && queue === 'mains');
  const courses = whole.courses.filter((course) => matches(course.key));
  const first = whole.courses.find((course) => course.outstanding.length);
  const remaining = courses.reduce((count, course) => count + quantity(course.outstanding), 0);
  const completedAt =
    courses.length && remaining === 0
      ? Math.max(
          ...courses.flatMap((course) => course.items.map((item) => bill.covered[item.billItemId]))
        )
      : null;
  return {
    takeaway: whole.takeaway,
    courses,
    remaining,
    completedAt,
    canSendAll: whole.canSendAll && !!first && matches(first.key),
  };
}

export function inPass(bill: PassBill, now: number) {
  const { completedAt, remaining } = project(bill);
  return remaining > 0 || (completedAt != null && now - completedAt < 300000);
}

export function activeCalls(bills: PassBill[], now: number) {
  return bills
    .flatMap((bill) =>
      bill.calls
        .filter((call) => now - call.at < 90000)
        .map((call) => ({
          ...call,
          ref: bill.displayRef,
          takeaway: bill.serviceType === 'takeaway',
        }))
    )
    .sort((left, right) => right.at - left.at);
}

// Use the same visible-item rule for the demo and optimistic Pass updates.
export function dispatch(
  bill: PassBill,
  target: Target,
  action: 'repeat' | 'send',
  at: number
): PassBill {
  const { courses, canSendAll } = project(bill);
  const all = target === 'all';
  const repeat = action === 'repeat';
  if (all && (!canSendAll || repeat)) {
    return bill;
  }
  const selected = courses.filter((course) => {
    if (all) {
      return course.outstanding.length > 0;
    }
    if (course.key !== target) {
      return false;
    }
    if (repeat) {
      return !!course.stamp && !course.outstanding.length;
    }
    return !course.locked && course.outstanding.length > 0;
  });
  if (!selected.length) {
    return bill;
  }
  const covered = { ...bill.covered };
  const stamps = { ...bill.stamps };
  let total = 0;
  for (const course of selected) {
    const { stamp, key, outstanding, items } = course;
    if (!repeat) {
      for (const item of outstanding) {
        covered[item.billItemId] = at;
      }
    }
    stamps[key] = {
      first: stamp?.first ?? at,
      completed: repeat ? stamp!.completed : at,
      last: at,
      count: (stamp?.count ?? 0) + 1,
    };
    total += quantity(repeat ? items : outstanding);
  }
  const calls = [
    { at, target, quantity: total },
    ...bill.calls.filter((call) => at - call.at < 90000),
  ];
  return { ...bill, covered, stamps, calls };
}
