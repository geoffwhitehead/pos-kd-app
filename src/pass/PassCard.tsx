import { useContext, type ReactNode } from 'react';
import { Settings } from '../foh/displaySettings';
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

function grouped(items: PassBill['items'], outstanding: PassBill['items']) {
  const remaining = new Map(outstanding.map((item) => [item.billItemId, item.quantity]));
  const rows = new Map<string, { item: PassBill['items'][number]; sent: boolean; total: number }>();
  function add(item: PassBill['items'][number], total: number, sent: boolean) {
    if (total <= 0) {
      return;
    }
    const key = JSON.stringify([
      item.name,
      item.modifiers,
      item.printMessage,
      item.offerInstanceId,
      sent,
    ]);
    const row = rows.get(key);
    if (row) {
      row.total += total;
    } else {
      rows.set(key, { item, sent, total });
    }
  }
  for (const item of items) {
    const left = remaining.get(item.billItemId) ?? 0;
    add(item, left, false);
    add(item, item.quantity - left, true);
  }
  return [...rows.values()];
}

type Props = {
  disabled?: boolean;
  recovery?: ReactNode;
  bill: PassBill;
  now: number;
  compact: boolean;
  ringing: boolean;
  onCall: (target: Target, repeat: boolean) => void;
};
export function PassCard({ bill, now, compact, ringing, onCall, disabled, recovery }: Props) {
  const { takeaway, courses, completedAt, canSendAll } = project(bill);
  const { label, tone } = timer(bill, now, useContext(Settings));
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
        <div className="paperHead">
          <div>
            <span className="kind">{takeaway ? 'Takeaway' : 'Eat in'}</span>
            <h2>{takeaway ? '#' + bill.displayRef : ref}</h2>
          </div>
          {canSendAll ? (
            <button disabled={disabled} className="together" onClick={() => onCall('all', false)}>
              {unknown ? 'Buzz all including unmapped' : 'Buzz all'}
            </button>
          ) : (
            <b>
              {takeaway && bill.collectionAt
                ? 'Due ' + formatShortTime(bill.collectionAt)
                : quantity(bill.items) + (quantity(bill.items) === 1 ? ' dish' : ' dishes')}
            </b>
          )}
        </div>
        <div className="detail">
          <span>
            {takeaway
              ? bill.partyName || 'Collection'
              : Number.isFinite(first)
                ? formatShortTime(new Date(first).toISOString())
                : '—'}
          </span>
          <strong className={tone}>{label}</strong>
        </div>
      </header>
      {recovery}
      {courses.map(({ items, outstanding, stamp, key, locked }) => {
        const sent = !outstanding.length;
        const title = names[key];
        const hot = stamp && now - stamp.last < 90000;
        return (
          <section className={hot ? 'hot' : ''} key={key}>
            <div className="course">
              <span>
                {takeaway ? 'Items' : title} · {quantity(items)}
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
            {grouped(items, outstanding).map(({ item, total, sent: done }) => {
              const note = [...item.modifiers, item.printMessage].filter(Boolean).join(' · ');
              if (compact && !note) {
                return null;
              }
              return (
                <div key={item.billItemId + (done ? '-sent' : '-pending')} className="dish">
                  <span className={done ? 'covered' : ''}>
                    <b>{total}×</b>
                    <span>{item.name}</span>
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
                  disabled={disabled || sent || locked}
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
                  disabled={disabled || ringing}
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
