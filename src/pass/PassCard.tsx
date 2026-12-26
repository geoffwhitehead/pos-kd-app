import { useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Settings } from '../foh/displaySettings';
import { formatShortTime } from '../lib/format';
import {
  names,
  courseView,
  quantity,
  type PassQueue,
  type PassBill,
  type Target,
} from './dispatch';
import { age, timer } from './passTimers';

export function itemLabel(count: number) {
  return count + (count === 1 ? ' item' : ' items');
}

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

function DishLines({ children, label }: { children: ReactNode; label: string }) {
  const list = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState(false);
  useLayoutEffect(() => {
    const node = list.current!;
    const measure = () => setScrollable(node.scrollHeight > node.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    observer.observe(node.firstElementChild!);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={list}
      className="dishLines"
      tabIndex={scrollable ? 0 : undefined}
      role={scrollable ? 'group' : undefined}
      aria-label={scrollable ? label : undefined}
    >
      <div>{children}</div>
    </div>
  );
}

type Props = {
  disabled?: boolean;
  recovery?: ReactNode;
  bill: PassBill;
  now: number;
  compact: boolean;
  ringing: boolean;
  queue?: PassQueue;
  onOpen?: () => void;
  repeatOnly?: boolean;
  onCall: (target: Target, repeat: boolean) => void;
};
export function PassCard({
  bill,
  now,
  compact,
  ringing,
  onCall,
  disabled,
  recovery,
  queue,
  onOpen,
  repeatOnly,
}: Props) {
  const { takeaway, courses, completedAt, canSendAll } = courseView(bill, queue);
  // Single-course tickets already show the blocking course in their header.
  const waitingFor = queue ? undefined : courses.find((course) => !course.stamp)?.key;
  const count = quantity(courses.flatMap((course) => course.items));
  const { label, tone } = timer(bill, now, useContext(Settings), queue);
  const ref = (takeaway ? 'Takeaway ' : 'Table ') + bill.displayRef;
  const unknown = courseView(bill).courses.some(
    (course) => course.key === 'unmapped' && course.outstanding.length
  );
  const heading = (
    <>
      <span className="kind">{queue ? names[queue] : takeaway ? 'Takeaway' : 'Eat in'}</span>
      <span className="number">{takeaway ? '#' + bill.displayRef : ref}</span>
    </>
  );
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
          {onOpen ? (
            <button
              className="openBill"
              aria-label={'View full cheque for ' + ref}
              aria-haspopup="dialog"
              onClick={onOpen}
            >
              {heading}
            </button>
          ) : (
            <h2>{heading}</h2>
          )}
          {canSendAll && !repeatOnly ? (
            <button disabled={disabled} className="together" onClick={() => onCall('all', false)}>
              <Bell />
              <span>{unknown ? 'All ready including unmapped' : 'All ready'}</span>
            </button>
          ) : (
            <b>
              {takeaway && bill.collectionAt
                ? 'Due ' + formatShortTime(bill.collectionAt)
                : itemLabel(count)}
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
        const blocked = !sent && locked && key !== 'unmapped';
        const title = names[key];
        const hot = stamp && now - stamp.last < 90000;
        return (
          <section className={hot ? 'hot' : ''} key={key}>
            <div className="course">
              <span>
                {takeaway ? 'Items' : title} · {quantity(items)}
              </span>
              <span className={blocked ? 'blocked' : undefined}>
                {blocked && waitingFor
                  ? 'Waiting for ' + waitingFor
                  : sent && stamp
                    ? 'Called ' + age(stamp.last, now) + ' ago'
                    : stamp
                      ? 'Added'
                      : ''}
              </span>
            </div>
            <DishLines label={ref + ' · Scroll ' + title}>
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
            </DishLines>
            {!repeatOnly || sent ? (
              <div className="actions">
                {key === 'unmapped' && !sent ? (
                  <span className="late">Check print category</span>
                ) : (
                  <button
                    aria-label={sent ? undefined : 'Ready · ' + title.toLowerCase()}
                    disabled={disabled || sent || locked}
                    className={sent ? 'sent' : 'buzz'}
                    onClick={() => onCall(key, false)}
                  >
                    {sent ? (
                      '✓ ' + (takeaway ? 'Made' : 'Sent')
                    ) : (
                      <>
                        <Bell /> Ready
                      </>
                    )}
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
            ) : null}
          </section>
        );
      })}
    </article>
  );
}
