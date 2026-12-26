import { dispatchSummary, activeFoodCall } from '../lib/dispatchSummary';
import type {
  ActiveOrderCard,
  BookingSegment,
  KitchenDisplayResponse,
} from '../types/kitchenDisplay';
import { tradingDay } from '../lib/time';
import { sortServiceBoardRows } from '../lib/sort';

export const minute = 60000;
export const largePartySize = 6;

export function age(time: string, now: number) {
  return Math.max(0, Math.floor((now - Date.parse(time)) / minute)) + 'm';
}

export function countdown(time: string, now: number) {
  const diff = Date.parse(time) - now;
  const minutes = Math.ceil(diff / minute);
  if (minutes < 0) {
    return Math.abs(minutes) + 'm late';
  }
  return minutes ? 'in ' + minutes + 'm' : 'Now';
}

export function orderStatus(order: ActiveOrderCard) {
  if (order.dispatch?.completedAt != null) {
    return 'Food sent';
  }
  if (order.status === 'called') {
    return 'Called';
  }
  if (order.status === 'food_ordered') {
    return 'Food ordered';
  }
  return order.barOnly ? 'Drinks only' : 'Open';
}

export function covers(bookings: BookingSegment[]) {
  return bookings.reduce((total, booking) => total + (booking.covers ?? 0), 0);
}

function collectionTime(order: ActiveOrderCard) {
  return order.collectionAt ? Date.parse(order.collectionAt) : Infinity;
}

export function serviceSummary(data: KitchenDisplayResponse, now: number) {
  const date = tradingDay(new Date(now));
  const bookingsAvailable = data.bookingsStatus === 'ok';
  const inHouse = [...data.activeOrders.inHouse].sort(
    (left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt)
  );
  const work = dispatchSummary(data, now);
  const byCollection = (list: ActiveOrderCard[]) =>
    [...list].sort(
      (left, right) =>
        collectionTime(left) - collectionTime(right) ||
        Date.parse(left.createdAt) - Date.parse(right.createdAt)
    );
  const preparing = byCollection(work.preparing);
  const ready = byCollection(work.ready);
  const takeaway = [...preparing, ...ready];
  const calls = inHouse
    .filter(activeFoodCall)
    .flatMap((order) => order.tableCalls)
    .sort((left, right) => Date.parse(right.calledAt) - Date.parse(left.calledAt));
  const orders = new Map(inHouse.map((order) => [order.displayRef, order]));
  const linked = new Set(inHouse.map((order) => order.bookingKey).filter(Boolean));
  const parties = new Map<string, BookingSegment>();
  const inventory = data.tableInventory ?? [];
  const configured = new Set(inventory.map((table) => table.tableRef));
  const lookup = new Map(data.tables.map((row) => [row.tableRef, row]));
  const extras = new Set(
    [...lookup.keys(), ...orders.keys()].filter((ref) => !configured.has(ref))
  );
  const fallback = sortServiceBoardRows(
    [...extras].map(
      (ref) =>
        lookup.get(ref) ?? {
          displayRef: ref,
          tableRef: ref,
          bookings: [],
          floor: 'Service Floor',
          liveOverlay: null,
        }
    )
  ).map((row) => ({ tableRef: row.tableRef, floor: row.floor, seats: null, enabled: true }));
  const rows = [...inventory, ...fallback].map(({ tableRef, floor, seats, enabled }) => {
    const row = lookup.get(tableRef);
    const bookings = bookingsAvailable
      ? (row?.bookings ?? []).filter((booking) => tradingDay(booking.startsAt) === date)
      : [];
    for (const booking of bookings) {
      parties.set(booking.id, booking);
    }
    const order = orders.get(tableRef);
    const planned = bookingsAvailable
      ? (data.plannedSlots ?? []).filter(
          (slot) =>
            slot.tableRefs.includes(tableRef) &&
            tradingDay(slot.startsAt) === date &&
            Date.parse(slot.endsAt) > now
        )
      : [];
    const seatedRows = bookings.filter(
      (booking) => booking.seated || (booking.bookingKey && linked.has(booking.bookingKey))
    );
    const seated =
      seatedRows.find(
        (booking) => booking.bookingKey && booking.bookingKey === order?.bookingKey
      ) ?? (seatedRows.length === 1 ? seatedRows[0] : undefined);
    const expected = bookings.filter(
      (booking) => !seatedRows.includes(booking) && Date.parse(booking.endsAt) > now
    );
    const next = expected[0];
    const due = expected.find((booking) => Date.parse(booking.startsAt) < now);
    const conflict =
      seatedRows.length > 1 ||
      Boolean(order?.bookingKey && seated?.bookingKey !== order.bookingKey) ||
      Boolean(order && seated?.bookingKey && !order.bookingKey);
    const turn = seated ? Date.parse(seated.endsAt) : Infinity;
    const occupied = Boolean(order || seated);
    const needed = next && occupied ? Date.parse(next.startsAt) : Infinity;
    const tight = Number.isFinite(needed) && Number.isFinite(turn) && needed - turn < 10 * minute;
    const requiresTable = needed <= now + 15 * minute || (tight && needed <= now + 30 * minute);
    return {
      ref: tableRef,
      floor,
      seats,
      enabled,
      bookings,
      planned,
      joinedOrder: seated?.bookingKey
        ? inHouse.find((candidate) => candidate.bookingKey === seated.bookingKey)
        : undefined,
      order,
      seated,
      next,
      due,
      conflict,
      occupied,
      needed,
      turn,
      tight,
      requiresTable,
      deadline: Math.min(turn, needed),
      actionAt: requiresTable ? needed : turn,
    };
  });
  // Keep POS-only references visible without pushing configured cells out of place.
  const tables = inventory.length ? rows.slice(0, inventory.length) : rows;
  const unmapped = inventory.length
    ? rows.slice(inventory.length).filter((row) => row.order || row.seated || row.next)
    : [];
  const byFloor = new Map<string, typeof tables>();
  for (const row of tables) {
    const floor = byFloor.get(row.floor) ?? [];
    floor.push(row);
    byFloor.set(row.floor, floor);
  }
  const floors = Array.from(byFloor, ([name, rows]) => ({
    name,
    rows,
    occupied: rows.filter((row) => row.occupied).length,
    enabled: rows.filter((row) => row.enabled || row.occupied).length,
  }));
  const arrivals = [...parties.values()]
    .filter(
      (booking) =>
        !booking.seated &&
        !(booking.bookingKey && linked.has(booking.bookingKey)) &&
        Date.parse(booking.endsAt) > now
    )
    .sort((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt));
  const within = (minutes: number) =>
    arrivals.filter(
      (booking) =>
        Date.parse(booking.startsAt) >= now && Date.parse(booking.startsAt) < now + minutes * minute
    );
  return {
    asOf: now,
    bookingsAvailable,
    parties,
    floors,
    unmapped,
    tables,
    inHouse,
    takeaway,
    arrivals,
    largeParties: arrivals.filter(
      (party) => (party.covers ?? 0) >= largePartySize && Date.parse(party.startsAt) >= now
    ),
    seatedParties: [...parties.values()].filter((party) => party.seated),
    late: arrivals.filter((booking) => Date.parse(booking.startsAt) < now),
    calls,
    within,
    turns: rows
      .filter((row) => row.requiresTable || row.deadline <= now + 15 * minute)
      .sort((left, right) => left.actionAt - right.actionAt),
    dispatchEnabled: work.enabled,
    preparing,
    ready,
    collectionOverdue: work.collectionOverdue,
    overdue: preparing.filter((order) =>
      work.enabled ? collectionTime(order) < now : collectionTime(order) <= now
    ),
  };
}

export type Summary = ReturnType<typeof serviceSummary>;
