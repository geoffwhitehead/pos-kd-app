import { useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Settings } from '../foh/displaySettings';
import { courseView, type PassBill, type PassQueue } from './dispatch';
import { age, timer } from './passTimers';
import { itemLabel } from './PassCard';
import { activity } from './passLayout';

type Props = {
  bills: PassBill[];
  queue: PassQueue;
  now: number;
  compact: boolean;
  renderCard: (bill: PassBill) => ReactNode;
  recovery?: (bill: PassBill) => ReactNode;
};

function Edge({
  bill,
  now,
  needsHelp,
  queue,
}: {
  bill: PassBill;
  now: number;
  needsHelp: boolean;
  queue: PassQueue;
}) {
  const { takeaway, completedAt, remaining, courses } = courseView(bill, queue);
  const next = courses.find((course) => course.outstanding.length);
  const { label, tone } = timer(bill, now, useContext(Settings), queue);
  const event = activity(bill, now, queue);
  const time = completedAt != null || takeaway ? label : age(event.at, now);
  const upcoming = courses.flatMap((course) => course.outstanding);
  const lines = upcoming.length ? upcoming : courses.flatMap((course) => course.items);
  const notes = lines.some((item) => item.printMessage);
  return (
    <>
      <span className="cardHead">
        <span className="cardTitle">
          <strong>
            {takeaway ? '#' : <span>Table </span>}
            {bill.displayRef}
          </strong>
          <span className="itemCount" id={'card-count-' + queue + '-' + bill.billId}>
            {remaining ? itemLabel(remaining) : '✓ Done'}
          </span>
        </span>
        <b className={tone === 'blocked' ? undefined : tone}>{time}</b>
      </span>
      <span className="cardBody" id={'card-info-' + queue + '-' + bill.billId}>
        <b className={tone === 'blocked' ? tone : undefined}>
          {takeaway
            ? bill.partyName || 'Collection'
            : completedAt != null
              ? 'Sent'
              : next?.locked
                ? label
                : event.label}
        </b>
        {needsHelp ? (
          <em>Check pager</em>
        ) : (
          <>
            {next?.key === 'unmapped' ? <em>Check category</em> : null}
            {notes ? <em>Note</em> : null}
            <span className="cardDishes">
              {lines.map((item) => (
                <span key={item.billItemId}>
                  {item.quantity}× {item.name}
                </span>
              ))}
            </span>
          </>
        )}
      </span>
    </>
  );
}

// Only the front cheque contains controls. The overlapping paper is decorative,
// so every other exposed surface is a single, keyboard-accessible button.
export function CardRow({ bills, now, compact, renderCard, recovery, queue }: Props) {
  const [selected, select] = useState<string>();
  const index = Math.max(
    0,
    bills.findIndex((bill) => bill.billId === selected)
  );
  const front = bills[index];
  const opened = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const keyboard = useRef(false);
  useLayoutEffect(() => {
    if (selected && selected !== front.billId) {
      select(undefined);
    }
    const node = rail.current!;
    const card = opened.current!;
    const reveal = () => {
      const left = card.offsetLeft;
      const right = left + card.offsetWidth;
      if (left < node.scrollLeft) {
        node.scrollLeft = left;
      } else if (right > node.scrollLeft + node.clientWidth) {
        node.scrollLeft = right - node.clientWidth;
      }
    };
    reveal();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(reveal) : null;
    observer?.observe(node);
    observer?.observe(card);
    if (keyboard.current) {
      card.focus({ preventScroll: true });
      keyboard.current = false;
    }
    return () => observer?.disconnect();
  }, [front.billId, index, selected, bills.length]);

  return (
    <div ref={rail} className={compact ? 'cardRow compactCards' : 'cardRow'}>
      {bills.map((bill, position) => {
        const title = (bill.serviceType === 'takeaway' ? 'Takeaway ' : 'Table ') + bill.displayRef;
        const depth = Math.abs(position - index);
        if (!depth) {
          return (
            <div
              ref={opened}
              key={bill.billId}
              tabIndex={-1}
              className="frontCard"
              style={{ zIndex: bills.length }}
            >
              {renderCard(bill)}
            </div>
          );
        }
        return (
          <button
            type="button"
            key={bill.billId}
            className={'cardEdge ' + (position < index ? 'beforeCard' : 'afterCard')}
            style={{ zIndex: bills.length - depth }}
            aria-label={'Bring ' + title + ' to front'}
            aria-describedby={
              'card-count-' + queue + '-' + bill.billId + ' card-info-' + queue + '-' + bill.billId
            }
            onClick={(event) => {
              keyboard.current = event.detail === 0;
              select(bill.billId);
            }}
          >
            <Edge queue={queue} bill={bill} now={now} needsHelp={Boolean(recovery?.(bill))} />
          </button>
        );
      })}
    </div>
  );
}
