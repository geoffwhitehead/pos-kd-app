import { useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Settings } from '../foh/displaySettings';
import { names, project, type PassBill } from './dispatch';
import { age, timer } from './passTimers';
import { activity } from './passLayout';

type Props = {
  bills: PassBill[];
  now: number;
  compact: boolean;
  renderCard: (bill: PassBill) => ReactNode;
  recovery?: (bill: PassBill) => ReactNode;
};

function Edge({ bill, now, needsHelp }: { bill: PassBill; now: number; needsHelp: boolean }) {
  const { takeaway, completedAt, remaining, courses } = project(bill);
  const next = courses.find((course) => course.outstanding.length);
  const { label, tone } = timer(bill, now, useContext(Settings));
  const event = activity(bill, now);
  const time = completedAt != null || takeaway ? label : age(event.at, now);
  const upcoming = courses.flatMap((course) => course.outstanding);
  const lines = upcoming.length ? upcoming : bill.items;
  const notes = bill.items.some((item) => item.printMessage);
  return (
    <>
      <span className="cardHead">
        <strong>
          {takeaway ? '#' : <span>Table </span>}
          {bill.displayRef}
        </strong>
        <b className={tone}>{time}</b>
      </span>
      <span className="cardBody" id={'card-info-' + bill.billId}>
        <b>
          {takeaway ? bill.partyName || 'Collection' : completedAt != null ? 'Sent' : event.label}
        </b>
        {needsHelp ? (
          <em>Check pager</em>
        ) : (
          <>
            <span className="cardSummary">
              {next ? <strong>{takeaway ? 'To pack' : names[next.key]}</strong> : null}
              <span>{remaining ? remaining + ' left' : '✓ Done'}</span>
            </span>
            {notes ? <em>Note</em> : null}
            <span className="cardDishes">
              {lines.slice(0, 3).map((item) => (
                <span key={item.billItemId}>
                  {item.quantity}× {item.name}
                </span>
              ))}
              {lines.length > 3 ? <b>+{lines.length - 3} more</b> : null}
            </span>
          </>
        )}
      </span>
    </>
  );
}

// Only the front cheque contains controls. The overlapping paper is decorative,
// so every other exposed surface is a single, keyboard-accessible button.
export function CardRow({ bills, now, compact, renderCard, recovery }: Props) {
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
            aria-describedby={'card-info-' + bill.billId}
            onClick={(event) => {
              keyboard.current = event.detail === 0;
              select(bill.billId);
            }}
          >
            <Edge bill={bill} now={now} needsHelp={Boolean(recovery?.(bill))} />
          </button>
        );
      })}
    </div>
  );
}
