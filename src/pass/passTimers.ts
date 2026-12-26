import { defaultThresholds } from '../foh/timers';
import { courseView, project, type PassBill, type PassQueue } from './dispatch';

const minute = 60000;
export function age(from: number, now: number) {
  const ms = Math.max(0, now - from);
  return !Number.isFinite(ms)
    ? '—'
    : ms < minute
      ? Math.floor(ms / 1000) + 's'
      : Math.floor(ms / minute) + 'm';
}

export function firstMainsCall(bill: PassBill, first: number, now: number) {
  return Math.min(
    ...bill.tableCalls
      .map((event) => Date.parse(event.calledAt))
      .filter((at) => at >= first && at <= now)
  );
}

export function timer(bill: PassBill, now: number, limits = defaultThresholds, queue?: PassQueue) {
  const { takeaway, courses, completedAt } = courseView(bill, queue);
  if (completedAt != null) {
    return { label: (takeaway ? 'Since made ' : 'Sent ') + age(completedAt, now), tone: 'ready' };
  }
  if (takeaway) {
    const diff = Date.parse(bill.collectionAt ?? '') - now;
    if (!Number.isFinite(diff)) {
      return { label: 'No time', tone: '' };
    }
    return {
      label:
        diff === 0
          ? 'Due now'
          : (diff > 0 ? 'Due in ' : 'Overdue ') + Math.ceil(Math.abs(diff) / minute) + 'm',
      tone: diff < 0 ? 'late' : diff < 10 * minute ? 'soon' : '',
    };
  }
  const course = courses.find((c) => c.outstanding.length);
  if (course?.locked && course.key !== 'unmapped') {
    const prior = project(bill).courses.find((part) => !part.stamp && part.key !== course.key);
    if (prior) {
      return { label: 'Waiting for ' + prior.key, tone: 'blocked' };
    }
  }
  const oldest = (items: PassBill['items']) =>
    Math.min(...items.map((item) => Date.parse(item.addedAt ?? '')).filter(Number.isFinite));
  const first = oldest(bill.items);
  const call = firstMainsCall(bill, first, now);
  const mains = course?.key === 'mains' && !course.stamp;
  const called = mains && Number.isFinite(call);
  const waiting =
    mains && !called && project(bill).courses.some((c) => c.key === 'starters' && !!c.stamp);
  const start = called ? call : waiting ? first : oldest(course?.outstanding ?? []);
  const limit = (waiting ? limits.call : limits.food) * minute;
  const elapsed = now - start;
  return {
    label: waiting ? 'Awaiting call' : (called ? 'Called ' : 'Ordered ') + age(start, now),
    tone: elapsed >= limit ? 'late' : elapsed >= (limit * 2) / 3 ? 'soon' : '',
  };
}
