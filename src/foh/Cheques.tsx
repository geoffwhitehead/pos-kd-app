import { useContext, useLayoutEffect, useRef, useState } from 'react';
import { formatServiceClockTime as clock } from '../lib/time';
import type { ActiveOrderCard, KitchenItem } from '../types/kitchenDisplay';
import { LiveChanges } from './changes';
import { age, countdown, minute, type Summary } from './service';

type PrintGroup = {
  label: string;
  position: number;
  total: number;
  items: Map<string, KitchenItem>;
};

function ticketGroups(order: ActiveOrderCard) {
  const groups = new Map<string, PrintGroup>();
  for (const item of order.items) {
    const label = (item.printCategoryLabel || item.printCategory || 'Other').toUpperCase();
    const category = item.printCategoryId || label;
    let group = groups.get(category);
    if (!group) {
      group = {
        label,
        position: item.printCategoryOrder ?? Number.MAX_SAFE_INTEGER,
        total: 0,
        items: new Map(),
      };
      groups.set(category, group);
    }
    const key = JSON.stringify([
      item.name,
      item.modifiers,
      item.printMessage,
      item.offerInstanceId,
      item.offerShortName,
      item.offerName,
    ]);
    const existing = group.items.get(key);
    if (existing) {
      existing.quantity += item.quantity;
    } else {
      group.items.set(key, { ...item });
    }
    group.total += item.quantity;
  }
  return [...groups.values()].sort((left, right) => left.position - right.position);
}

function Dish({ item }: { item: KitchenItem }) {
  const offer = item.offerInstanceId || item.offerName || item.offerShortName;
  const code = item.offerShortName?.replace(/\s+/g, '').slice(0, 3).toUpperCase() || 'OFR';
  return (
    <div className="ticket-dish">
      <div>
        <span>
          {item.name}
          {offer ? ' (' + code + ')' : null}
        </span>
        <b>{item.quantity}</b>
      </div>
      {item.modifiers.map((modifier, index) => (
        <small key={index}>– {modifier}</small>
      ))}
      {item.printMessage ? <small className="gold">{item.printMessage}</small> : null}
    </div>
  );
}

function ItemList({ groups }: { groups: PrintGroup[] }) {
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
  }, [groups]);

  return (
    <div ref={list} className={'ticket-lines' + (overflow ? ' too-long' : '')}>
      <div className="ticket-body">
        {groups.map((group, index) => (
          <div key={index}>
            <div className="ticket-category">{group.label}</div>
            {[...group.items.values()].map((item) => (
              <Dish key={item.billItemId} item={item} />
            ))}
          </div>
        ))}
      </div>
      {overflow ? (
        <div className="ticket-summary">
          <b>Full order on till</b>
          <span>{groups.map((group) => group.label + ' × ' + group.total).join(' · ')}</span>
        </div>
      ) : null}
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
  const made = order.dispatch?.completedAt;
  const quantity = order.items.reduce((sum, item) => sum + item.quantity, 0);
  return (
    <article
      className={
        'ticket ' +
        tone +
        (made != null ? ' made' : '') +
        (changes.orders.has(order.displayRef) ? ' changed' : '')
      }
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
        {stale || compact || made != null ? null : order.dispatch ? (
          <span>Preparing</span>
        ) : (
          <span>In {clock(order.createdAt)}</span>
        )}
        <span>
          {quantity} {quantity === 1 ? 'item' : 'items'}
        </span>
      </div>
      {made != null ? (
        <details className="packed">
          <summary>
            {stale ? 'Check contents' : 'Ready ' + age(new Date(made).toISOString(), now)} ·
            Contents
          </summary>
          {ticketGroups(order).flatMap((group) =>
            [...group.items.values()].map((item) => <Dish key={item.billItemId} item={item} />)
          )}
        </details>
      ) : compact ? null : (
        <ItemList groups={ticketGroups(order)} />
      )}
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
  const columns =
    count <= 2 ? 1 : count <= 4 ? 2 : count <= 9 ? 3 : Math.max(4, Math.ceil(Math.sqrt(count / 2)));
  const rows = Math.ceil(count / columns);
  const compact = count > 16;
  return (
    <section className="panel">
      <header>
        <h2>Takeaway cheques</h2>
        <span>
          {summary.dispatchEnabled
            ? 'Preparing ' + summary.preparing.length + ' · Ready ' + summary.ready.length
            : count + ' open'}
          {compact ? ' · Summary' : ''}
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
