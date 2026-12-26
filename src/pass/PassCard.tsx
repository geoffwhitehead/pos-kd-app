import { formatShortTime } from '../lib/format';
import { names, project, quantity, type PassBill, type Target } from './dispatch';
import { age, timer } from './passTimers';

export function Bell() {
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4M2 7l2-4m18 4-2-4" />
    </svg>
  );
}

function grouped(items: PassBill['items'], bill: PassBill) {
  const rows = new Map<string, { item: PassBill['items'][number]; sent: boolean; total: number }>();
  for (const item of items) {
    const sent = bill.covered[item.billItemId] != null;
    const key = JSON.stringify([
      item.name,
      item.modifiers,
      item.printMessage,
      item.offerInstanceId,
      sent,
    ]);
    const row = rows.get(key);
    if (row) {
      row.total += item.quantity;
    } else {
      rows.set(key, { item, sent, total: item.quantity });
    }
  }
  return [...rows.values()];
}

type Props = {
  bill: PassBill;
  now: number;
  compact: boolean;
  ringing: boolean;
  onCall: (target: Target, repeat: boolean) => void;
};
export function PassCard({ bill, now, compact, ringing, onCall }: Props) {
  const { takeaway, courses, completedAt, canSendAll } = project(bill);
  const { label, tone } = timer(bill, now);
  const ref = (takeaway ? 'Takeaway ' : 'Table ') + bill.displayRef;
  const unknown = courses.some((course) => course.key === 'unmapped' && course.outstanding.length);
  const first = Math.min(
    ...bill.items.map((item) => Date.parse(item.addedAt ?? '')).filter(Number.isFinite)
  );
  return (
    <article
      aria-label={ref}
      className={'ticket' + (takeaway ? ' bag' : '') + (completedAt != null ? ' complete' : '')}
    >
      <header>
        <div>
          <h2>
            {takeaway ? (
              <svg
                width="22"
                height="24"
                viewBox="0 0 24 24"
                stroke="currentColor"
                fill="none"
                strokeWidth="2"
                aria-hidden="true"
              >
                <path d="M4 7h16l1 14H3L4 7ZM9 10V5a3 3 0 0 1 6 0v5" />
              </svg>
            ) : null}
            {takeaway ? '#' + bill.displayRef : ref}
          </h2>
          <strong className={tone}>{label}</strong>
        </div>
        <div className="detail">
          <span>
            {takeaway
              ? 'Takeaway · ' + (bill.partyName ?? 'Collection')
              : 'Ordered ' +
                (Number.isFinite(first) ? formatShortTime(new Date(first).toISOString()) : '—')}
          </span>
          <span>
            {takeaway
              ? bill.collectionAt
                ? 'Due ' + formatShortTime(bill.collectionAt)
                : 'No time'
              : quantity(bill.items) + ' dishes'}
          </span>
        </div>
        {canSendAll ? (
          <button className="together" onClick={() => onCall('all', false)}>
            {unknown ? 'Buzz all including unmapped' : 'Buzz all'}
          </button>
        ) : null}
      </header>
      {courses.map(({ items, outstanding, stamp, key, locked }) => {
        const sent = !outstanding.length;
        const title = names[key];
        const hot = stamp && now - stamp.last < 90000;
        return (
          <section className={hot ? 'hot' : ''} key={key}>
            <div className="course">
              <span>
                {title} · {quantity(items)}
              </span>
              <span>
                {sent && stamp
                  ? 'Called ' + age(stamp.last, now) + ' ago'
                  : stamp
                    ? 'Added'
                    : locked && key !== 'unmapped'
                      ? 'Waiting'
                      : ''}
              </span>
            </div>
            {grouped(items, bill).map(({ item, total, sent: done }) => {
              const note = [...item.modifiers, item.printMessage].filter(Boolean).join(' · ');
              if (compact && !note) {
                return null;
              }
              return (
                <div key={item.billItemId} className="dish">
                  <span className={done ? 'covered' : ''}>
                    <b>{total}×</b> {item.name}
                  </span>
                  {note ? (
                    <small>
                      {item.modifiers.join(' · ')}{' '}
                      {item.printMessage ? <em>{item.printMessage}</em> : null}
                    </small>
                  ) : null}
                </div>
              );
            })}
            <div className="actions">
              {key === 'unmapped' && !sent ? (
                <span className="late">Check print category</span>
              ) : (
                <button
                  disabled={sent || locked}
                  className={sent ? 'sent' : 'buzz'}
                  onClick={() => onCall(key, false)}
                >
                  {sent
                    ? '✓ ' + (takeaway ? 'Made' : 'Sent')
                    : takeaway
                      ? 'Made & buzz'
                      : 'Buzz ' + title.toLowerCase()}
                </button>
              )}
              {sent ? (
                <button
                  className="repeat"
                  disabled={ringing}
                  aria-label={'Buzz ' + title.toLowerCase() + ' again'}
                  onClick={() => onCall(key, true)}
                >
                  <Bell />
                </button>
              ) : null}
            </div>
          </section>
        );
      })}
    </article>
  );
}
