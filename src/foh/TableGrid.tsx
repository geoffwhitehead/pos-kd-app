import { LiveChanges, seatingMinutes } from './changes';
import { floorLayout } from './floorLayout';
import { useDisplayFeed } from './useDisplayFeed';
import { useContext } from 'react';
import { formatServiceClockTime as clock } from '../lib/time';
import { Settings } from './displaySettings';
import { minute, orderStatus, type Summary } from './service';
import { orderTimers, type Thresholds } from './timers';

type Table = Summary['tables'][number];
type Signal = { tone: string; prompt: string; detail: string; secondary?: string };
function signal(
  row: Table,
  now: number,
  limits: Thresholds,
  available: boolean,
  delayed: boolean,
  hadCheque: boolean
): Signal {
  const { order, joinedOrder, seated, next, due, planned, conflict, actionAt } = row;
  const bookingName = seated?.reservationName || '';
  if (delayed || order?.delayed || joinedOrder?.delayed) {
    return { tone: 'unknown', prompt: 'Check till', detail: 'Updates delayed' };
  }
  if (conflict && available) {
    return { tone: 'alert', prompt: 'Check diary', detail: 'Verify seating' };
  }
  if (!order && joinedOrder) {
    return {
      tone: 'linked',
      prompt: 'With T' + joinedOrder.displayRef,
      detail: bookingName || 'Joined party',
      secondary: seated?.covers + 'p',
    };
  }
  const turn = Math.ceil((actionAt - now) / minute);
  if (!order && !seated) {
    if (!available) {
      return { tone: 'unknown', prompt: '—', detail: 'Diary offline' };
    }
    if (due) {
      return {
        tone: 'late-party',
        prompt: clock(due.startsAt),
        detail: due.reservationName || 'Expected',
        secondary: Math.max(1, Math.floor((now - Date.parse(due.startsAt)) / minute)) + 'm late',
      };
    }
    if (!row.enabled) {
      return { tone: 'idle', prompt: 'Off', detail: 'Inactive' };
    }
    if (planned.length && (!next || planned[0].startsAt < next.startsAt)) {
      return {
        tone: 'idle',
        prompt: clock(planned[0].startsAt),
        detail: planned[0].needsReview ? 'Check plan' : 'Planned',
        secondary: planned[0].covers + 'p',
      };
    }
    return {
      tone: 'idle',
      prompt: next ? clock(next.startsAt) : '',
      detail: next?.reservationName || (next ? 'Next booking' : 'No booking'),
      secondary: next ? next.covers + 'p' : '',
    };
  }
  const timers = order ? orderTimers(order, now, limits).filter((timer) => !timer.complete) : [];
  const rank = (tone: string) => (tone === 'red' ? 2 : tone === 'gold' ? 1 : 0);
  timers.sort((a, b) => rank(b.tone) - rank(a.tone));
  const [first, second] = timers;
  const title = (timer: typeof first) =>
    (timer.label === 'Drinks' ? 'Drinks' : timer.label === 'Food' ? 'No food' : 'No call') +
    ' ' +
    timer.minutes +
    'm';
  const lastCall = order?.tableCalls.at(-1);
  const detail = lastCall
    ? 'Called ' + clock(lastCall.calledAt)
    : order
      ? orderStatus(order)
      : 'Seated';
  const turning =
    turn <= 15 || row.requiresTable
      ? (row.requiresTable ? 'Next ' : 'End ') +
        (turn < 0 ? Math.abs(turn) + 'm late' : turn === 0 ? 'now' : turn + 'm')
      : '';
  if (turning && (turn <= 0 || first?.tone !== 'red')) {
    return {
      tone: row.requiresTable && (row.tight || turn <= 5) ? 'alert' : 'check',
      prompt: turning,
      detail,
      secondary: row.requiresTable && row.tight ? 'Tight turn' : first ? title(first) : bookingName,
    };
  }
  if (!order) {
    const since = seatingMinutes(row, now);
    const missing = !hadCheque && since !== null && since >= 5 && since < 20;
    return {
      tone: missing ? 'check' : hadCheque ? 'linked' : 'ok',
      prompt: missing ? 'No bill ' + since + 'm' : hadCheque ? 'Check diary' : 'Seated',
      detail: hadCheque ? 'Bill cleared' : bookingName || 'No open bill',
      secondary: seated?.covers + 'p',
    };
  }
  if (!order.firstDrinkAt && order.foodOrderedAt && (!first || first.tone === 'mint')) {
    return {
      tone:
        (seatingMinutes(row, now) ?? (now - Date.parse(order.createdAt)) / minute) >= 5
          ? 'check'
          : 'ok',
      prompt: 'No drinks',
      detail,
      secondary: first ? title(first) : bookingName,
    };
  }
  const otherTable = seated?.tableRefs?.filter((ref) => ref !== row.ref).join(' + ');
  const secondary =
    turning ||
    (second
      ? title(second)
      : otherTable
        ? 'With T' + otherTable
        : next
          ? 'Next ' + clock(next.startsAt)
          : bookingName);
  return {
    tone: first?.tone === 'red' ? 'alert' : first?.tone === 'gold' ? 'check' : 'ok',
    prompt: first ? title(first) : detail,
    detail: first
      ? detail
      : bookingName ||
        'Open ' + Math.max(0, Math.floor((now - Date.parse(order.createdAt)) / minute)) + 'm',
    secondary: !first && secondary === bookingName ? '' : secondary,
  };
}

export function TableGrid({
  summary,
  now,
  delayed,
}: {
  summary: Summary;
  now: number;
  delayed: boolean;
}) {
  const limits = useContext(Settings);
  const changes = useContext(LiveChanges);
  const plan = useDisplayFeed('table-plans', limits.useTablePlan);
  const floors = floorLayout(summary, plan?.data?.layouts);
  if (!floors.length) {
    return (
      <div className="empty">
        {summary.bookingsAvailable ? 'No tables configured' : 'Diary offline'}
      </div>
    );
  }
  return (
    <section
      aria-label="Table status"
      className="table-map"
      style={{
        gridTemplateRows: floors.map((floor) => 'minmax(0,' + floor.lines + 'fr)').join(' '),
      }}
    >
      {floors.map((floor) => (
        <div key={floor.name} className="table-floor">
          <h2>
            {floor.name}{' '}
            <span>
              {floor.occupied} / {floor.enabled} occupied
            </span>
            {limits.useTablePlan && !floor.positions ? <small> · Fixed grid</small> : null}
          </h2>
          <div
            className="table-cells"
            style={{
              gridTemplateColumns: 'repeat(' + floor.columns + ',minmax(0,1fr))',
              gridTemplateRows: 'repeat(' + floor.lines + ',minmax(0,1fr))',
            }}
          >
            {floor.rows.map((row) => {
              const { tone, prompt, detail, secondary } = signal(
                row,
                now,
                limits,
                summary.bookingsAvailable,
                delayed,
                Boolean(row.seated && changes.hadCheque.has(row.seated.id))
              );
              const since = seatingMinutes(row, now);
              const recent = changes.orders.has(row.ref);
              return (
                <article
                  className={'table-tile ' + tone + (recent ? ' changed' : '')}
                  key={row.ref}
                  data-table={row.ref}
                  style={floor.positions?.get(row.ref)}
                >
                  <div>
                    <b>{row.ref}</b>
                    {since !== null ? <small className="seating-age">{since}m</small> : null}
                    <strong>{prompt}</strong>
                  </div>
                  <div>
                    <span>{detail}</span>
                    <span>{secondary}</span>
                  </div>
                </article>
              );
            })}
            {Array.from({ length: floor.lines * floor.columns - floor.rows.length }, (_, i) => (
              <div key={'empty-' + i} className="table-tile placeholder" aria-hidden="true">
                —
              </div>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
