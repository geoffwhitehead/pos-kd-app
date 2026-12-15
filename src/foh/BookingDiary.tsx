import { flags, LiveChanges } from './changes';
import { Fragment, useContext } from 'react';
import { formatServiceClockTime as clock } from '../lib/time';
import type { BookingSegment } from '../types/kitchenDisplay';
import { covers, minute, type Summary } from './service';

type Table = Summary['tables'][number];
const period = 180 * minute;
const halfHour = 30 * minute;

export function diaryWindow(now: number) {
  // Change the window only on the half hour so labels don't drift every second.
  const start = Math.floor(now / halfHour) * halfHour - halfHour;
  const position = (at: number) => Math.max(0, Math.min(100, ((at - start) * 100) / period));
  return { start, position, nowX: position(now) };
}

function ArrivalStrip({ summary, start }: { summary: Summary; start: number }) {
  const interval = 15 * minute;
  const slots = Array.from({ length: period / interval }, (_, index) => {
    const from = start + index * interval;
    const parties = summary.arrivals.filter((party) => {
      const at = Date.parse(party.startsAt);
      return at >= Math.max(summary.asOf, from) && at < from + interval;
    });
    return { from, count: covers(parties), parties: parties.length };
  });
  const peak = Math.max(1, ...slots.map((slot) => slot.count));
  return (
    <div className="arrival-strip" role="group" aria-label="Arriving covers by quarter hour">
      <b>Covers</b>
      <div>
        {slots.map(({ from, count, parties }) => (
          <span
            key={from}
            className={parties >= 5 ? 'red' : parties >= 3 ? 'gold' : 'mint'}
            aria-label={clock(new Date(from)) + ' · ' + count + ' covers'}
          >
            <i style={{ height: (count * 100) / peak + '%' }} />
            {count || null}
          </span>
        ))}
      </div>
    </div>
  );
}

function colour(booking: BookingSegment, row: Table, now: number) {
  if (booking.seated || row.seated?.id === booking.id) {
    return Date.parse(booking.endsAt) <= now + 15 * minute ? 'turn' : 'seated';
  }
  return Date.parse(booking.startsAt) < now ? 'overdue' : 'expected';
}

function Track({
  row,
  now,
  window,
}: {
  row: Table;
  now: number;
  window: ReturnType<typeof diaryWindow>;
}) {
  const { position, nowX } = window;
  const changes = useContext(LiveChanges);
  const bars = [...row.bookings, ...row.planned]
    .map((slot) => {
      const reservation = 'id' in slot ? slot : undefined;
      const from = Date.parse(slot.startsAt);
      const to = Date.parse(slot.endsAt);
      const active = reservation && (reservation.seated || row.seated?.id === reservation.id);
      const left = position(from);
      // An overrun remains visible even when the allocated interval is off screen.
      const right = position(active ? Math.max(now, to) : to);
      const tone = reservation
        ? active && row.requiresTable
          ? 'overdue'
          : colour(reservation, row, now)
        : 'planned';
      const late = !active && tone === 'overdue' ? Math.floor((now - from) / minute) : 0;
      const description = reservation
        ? reservation.reservationName || 'Booking'
        : 'needsReview' in slot && slot.needsReview
          ? 'Check plan'
          : 'Planned';
      const joined = (slot.tableRefs?.length ?? 0) > 1;
      const label = joined ? 'T' + slot.tableRefs?.join(' + ') : '';
      const details = [
        description,
        slot.covers + 'p',
        label,
        clock(slot.startsAt) + ' – ' + clock(slot.endsAt),
        late > 0 ? late + 'm late' : '',
      ]
        .filter(Boolean)
        .join(' · ');
      return {
        key: reservation?.id ?? 'plan-' + from + '-' + to,
        description,
        details,
        tone,
        left,
        right,
        slot,
        joined,
        label,
        late,
        lane: 0,
      };
    })
    .filter((bar) => bar.right > bar.left)
    .sort((a, b) => a.left - b.left);
  // Split overlaps inside the fixed row rather than moving every subsequent table.
  const ends: number[] = [];
  for (const bar of bars) {
    const lane = ends.findIndex((end) => end <= bar.left);
    bar.lane = lane < 0 ? ends.length : lane;
    ends[bar.lane] = bar.right;
  }
  return (
    <div className="diary-row" data-table={row.ref}>
      <div className="diary-number">
        <b>{row.ref}</b>
        <small>{!row.enabled ? 'Off' : row.seats ? row.seats + 'p' : ''}</small>
      </div>
      <div className="track">
        {bars.map(
          ({ key, left, right, lane, tone, description, details, slot, label, joined, late }) => {
            const split = left < nowX && right > nowX;
            const onRight = nowX - left < right - nowX;
            const start = split && onRight ? nowX : left;
            const end = split && !onRight ? nowX : right;
            const width = end - start;
            const markers = 'id' in slot ? flags(slot) : [];
            const showTime = width >= (joined || markers.length > 0 || late > 0 ? 41 : 30);
            return (
              <div
                className={
                  'booking-bar ' +
                  tone +
                  (joined ? ' joined' : '') +
                  (changes.bookings.has(key) ? ' changed' : '') +
                  (slot.covers && slot.covers >= 6 ? ' large-party' : '')
                }
                key={key}
                aria-label={details}
                style={{
                  left: left + '%',
                  width: right - left + '%',
                  top: (lane * 100) / ends.length + '%',
                  height: 100 / ends.length + '%',
                }}
              >
                <div
                  className="bar-text"
                  style={{
                    left: (100 * (start - left)) / (right - left) + '%',
                    width: (100 * (end - start)) / (right - left) + '%',
                  }}
                >
                  <b>{slot.covers}p</b>
                  {width > 8 ? <strong>{description}</strong> : null}
                  {markers.length ? (
                    <em>{(width < 35 ? markers.slice(0, 1) : markers).join(' · ')}</em>
                  ) : null}
                  {joined ? <span>{label}</span> : null}
                  {showTime ? (
                    <span>
                      {clock(slot.startsAt)} – {clock(slot.endsAt)}
                    </span>
                  ) : null}
                  {late > 0 && width > 24 ? <span>{late}m late</span> : null}
                </div>
              </div>
            );
          }
        )}
      </div>
    </div>
  );
}

export function BookingDiary({ summary, now }: { summary: Summary; now: number }) {
  const window = diaryWindow(now);
  const { floors, tables } = summary;
  const tracks = floors
    .map((floor) => '1.23em repeat(' + floor.rows.length + ',minmax(0,1fr))')
    .join(' ');
  return (
    <section className="diary panel" aria-label="Booking diary">
      <div className="diary-head">
        <b>Table</b>
        <div className="diary-times">
          {Array.from({ length: 7 }, (_, index) => (
            <span key={index} style={{ left: (index * 100) / 6 + '%' }}>
              {clock(new Date(window.start + index * halfHour))}
            </span>
          ))}
        </div>
      </div>
      {summary.bookingsAvailable ? <ArrivalStrip summary={summary} start={window.start} /> : null}
      {tables.length ? (
        <div className="diary-body" style={{ gridTemplateRows: tracks }}>
          {floors.map((floor) => (
            <Fragment key={floor.name}>
              <h2>
                {floor.name}
                <span>
                  {summary.bookingsAvailable
                    ? floor.occupied + ' / ' + floor.enabled + ' tables occupied'
                    : 'Diary offline'}
                </span>
              </h2>
              {floor.rows.map((row) => (
                <Track key={row.ref} row={row} now={now} window={window} />
              ))}
            </Fragment>
          ))}
          <div className="diary-overlay">
            <div className="now-line" style={{ left: window.nowX + '%' }}>
              <b>NOW</b>
            </div>
          </div>
          {!summary.bookingsAvailable ? (
            <div className="diary-offline">Bookings unavailable</div>
          ) : null}
        </div>
      ) : (
        <div className="empty">
          {summary.bookingsAvailable ? 'No tables configured' : 'Bookings unavailable'}
        </div>
      )}
    </section>
  );
}
