import { createContext, useEffect, useRef, useState } from 'react';
import { formatServiceClockTime as clock, tradingDay } from '../lib/time';
import type { BookingSegment } from '../types/kitchenDisplay';
import { minute, type Summary } from './service';

type Changes = {
  notices: string[];
  bookings: Set<string>;
  orders: Set<string>;
  hadCheque: Set<string>;
  ordersUntil: number;
  bookingsUntil: number;
};
function empty(): Changes {
  return {
    notices: [],
    bookings: new Set(),
    orders: new Set(),
    hadCheque: new Set(),
    ordersUntil: 0,
    bookingsUntil: 0,
  };
}
export const LiveChanges = createContext<Changes>(empty());

export function flags(booking: BookingSegment) {
  return [
    booking.access ? 'Access' : '',
    booking.occasion === 'birthday'
      ? 'Birthday'
      : booking.occasion === 'celebration'
        ? 'Occasion'
        : booking.occasion === 'request'
          ? 'Request'
          : '',
    (booking.covers ?? 0) >= 6 ? 'Large' : '',
    booking.createdAt && tradingDay(booking.createdAt) === tradingDay(booking.startsAt)
      ? 'Today'
      : '',
  ].filter(Boolean);
}

const signature = (booking: BookingSegment) =>
  [booking.label, booking.startsAt, booking.endsAt, booking.covers].join('|');

// Keep transient UI state for parties on this service only. No guest names,
// cheque history or inferred payment events are persisted.
export function useChanges(
  summary: Summary | null,
  cancelledKeys: string[] | undefined,
  now: number
) {
  const previous = useRef<{
    day: string;
    hasDiary: boolean;
    orders: Map<string, string>;
    bookings: Map<string, string>;
    refs: Map<string, string>;
  } | null>(null);
  const [changes, setChanges] = useState(empty);
  const tick = useRef(now);
  useEffect(() => {
    tick.current = now;
  }, [now]);
  useEffect(() => {
    if (!summary) {
      previous.current = null;
      setChanges(empty());
      return;
    }
    const time = tick.current;
    const day = tradingDay(new Date(time));
    const before = previous.current?.day === day ? previous.current : null;
    const orders = new Map(
      [...summary.inHouse, ...summary.takeaway].map((order) => [
        order.displayRef,
        [
          order.billId,
          order.tableCalls.at(-1)?.id,
          ...order.items.map((item) => item.billItemId + 'x' + item.quantity),
        ].join('|'),
      ])
    );
    const bookings = new Map<string, string>();
    const refs = new Map<string, string>();
    const next = empty();
    if (before) {
      for (const [ref, key] of orders) {
        if (before.orders.get(ref) !== key) {
          next.orders.add(ref);
        }
      }
    }
    if (summary.bookingsAvailable) {
      for (const [id, party] of summary.parties) {
        const label = 'T' + party.label + ' · ' + clock(party.startsAt);
        refs.set(id, label);
        bookings.set(id, signature(party));
        if (before?.hasDiary && before.bookings.get(id) !== bookings.get(id)) {
          next.bookings.add(id);
          next.notices.push((before.bookings.has(id) ? 'Changed ' : 'New ') + label);
        }
      }
      for (const key of cancelledKeys ?? []) {
        if (before?.refs.has(key) && !refs.has(key)) {
          next.notices.unshift('Cancelled ' + before.refs.get(key));
        }
      }
    }
    previous.current = {
      day,
      orders,
      hasDiary: summary.bookingsAvailable || Boolean(before?.hasDiary),
      bookings: summary.bookingsAvailable ? bookings : (before?.bookings ?? bookings),
      refs: summary.bookingsAvailable ? refs : (before?.refs ?? refs),
    };
    setChanges((last) => {
      const hadCheque = new Set(
        before
          ? [...last.hadCheque].filter((id) => !summary.bookingsAvailable || bookings.has(id))
          : []
      );
      for (const row of summary.tables) {
        if (row.seated && !row.conflict && (row.order || row.joinedOrder)) {
          hadCheque.add(row.seated.id);
        }
      }
      const prior = before ? last : empty();
      const bookingsChanged = next.bookings.size || next.notices.length;
      if (
        before &&
        !bookingsChanged &&
        !next.orders.size &&
        hadCheque.size === last.hadCheque.size &&
        [...hadCheque].every((id) => last.hadCheque.has(id))
      ) {
        return last;
      }
      return {
        hadCheque,
        orders: next.orders.size ? next.orders : prior.orders,
        ordersUntil: next.orders.size ? time + 18000 : prior.ordersUntil,
        bookings: bookingsChanged ? next.bookings : prior.bookings,
        notices: bookingsChanged ? next.notices : prior.notices,
        bookingsUntil: bookingsChanged ? time + 18000 : prior.bookingsUntil,
      };
    });
  }, [summary, cancelledKeys]);
  return {
    ...changes,
    orders: now < changes.ordersUntil ? changes.orders : new Set<string>(),
    notices: now < changes.bookingsUntil ? changes.notices : [],
    bookings: now < changes.bookingsUntil ? changes.bookings : new Set<string>(),
  };
}

export function seatingMinutes(row: Summary['tables'][number], now: number) {
  return row.seated?.seatedAt
    ? Math.max(0, Math.floor((now - Date.parse(row.seated.seatedAt)) / minute))
    : null;
}
