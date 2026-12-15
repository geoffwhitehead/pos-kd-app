import { useContext, useLayoutEffect, useRef, useState } from 'react';
import { formatServiceClockTime as clock } from '../lib/time';
import type { ActiveOrderCard } from '../types/kitchenDisplay';
import { LiveChanges } from './changes';
import { age, countdown, minute, type Summary } from './service';

function chequeLines(order: ActiveOrderCard) {
  const lines = new Map<string, { label: string; quantity: number }>();
  for (const item of order.items) {
    const key = JSON.stringify([
      item.name,
      item.modifiers,
      item.printMessage,
      item.offerInstanceId,
    ]);
    const existing = lines.get(key);
    if (existing) {
      existing.quantity += item.quantity;
    } else {
      lines.set(key, {
        label: [item.name, ...item.modifiers, item.printMessage].filter(Boolean).join(' · '),
        quantity: item.quantity,
      });
    }
  }
  return [...lines.values()];
}

function ItemList({ lines }: { lines: ReturnType<typeof chequeLines> }) {
  const list = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  useLayoutEffect(() => {
    const element = list.current;
    if (!element) {
      return;
    }
    function measure() {
      if (element) {
        setOverflow(element.scrollHeight > element.clientHeight + 1);
      }
    }
    measure();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [lines]);

  return (
    <div ref={list} className={'ticket-lines' + (overflow ? ' too-long' : '')}>
      {lines.map(({ label, quantity }, index) => (
        <div key={index}>
          <b>{quantity}×</b>
          <span>{label}</span>
        </div>
      ))}
      {overflow ? <small className="ticket-summary">Full order on till</small> : null}
    </div>
  );
}

function Ticket({
  order,
  now,
  delayed,
  compact,
}: {
  order: ActiveOrderCard;
  now: number;
  delayed: boolean;
  compact: boolean;
}) {
  const changes = useContext(LiveChanges);
  const stale = delayed || order.delayed;
  const until = order.collectionAt ? Date.parse(order.collectionAt) - now : Infinity;
  const tone =
    stale || !order.collectionAt
      ? 'muted'
      : until < 0
        ? 'red'
        : until <= 10 * minute
          ? 'gold'
          : 'mint';
  const quantity = order.items.reduce((sum, item) => sum + item.quantity, 0);
  return (
    <article
      className={'ticket ' + tone + (changes.orders.has(order.displayRef) ? ' changed' : '')}
    >
      <div className="ticket-top">
        <strong>{order.collectionAt ? clock(order.collectionAt) : 'No time'}</strong>
        <b>
          #{order.billRef} {order.partyName}
        </b>
      </div>
      <div className="ticket-info">
        <b>
          {stale
            ? 'Check till'
            : order.collectionAt
              ? countdown(order.collectionAt, now)
              : age(order.createdAt, now) + ' open'}
        </b>
        <span>
          {quantity} {quantity === 1 ? 'item' : 'items'}
        </span>
      </div>
      {compact ? null : <ItemList lines={chequeLines(order)} />}
    </article>
  );
}

export function Cheques({
  summary,
  now,
  delayed,
}: {
  summary: Summary;
  now: number;
  delayed: boolean;
}) {
  const { takeaway } = summary;
  if (!takeaway.length) {
    return <div className="no-tickets">No open takeaways</div>;
  }
  const count = takeaway.length;
  const columns = count === 1 ? 1 : count <= 6 ? 2 : Math.max(3, Math.ceil(Math.sqrt(count / 3)));
  const rows = Math.ceil(count / columns);
  const compact = count > 9;
  return (
    <section className="panel">
      <header>
        <h2>Takeaway cheques</h2>
        <span>
          {count} open{compact ? ' · Summary' : ''}
        </span>
      </header>
      <div
        className={'tickets' + (compact ? ' summary-only' : '')}
        style={{
          gridTemplateColumns: 'repeat(' + columns + ', minmax(0, 1fr))',
          gridTemplateRows: 'repeat(' + rows + ', minmax(0, 1fr))',
        }}
      >
        {takeaway.map((order) => (
          <Ticket key={order.billId} order={order} now={now} delayed={delayed} compact={compact} />
        ))}
      </div>
    </section>
  );
}
