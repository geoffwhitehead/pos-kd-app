import { activeFoodCall } from '../lib/dispatchSummary';
import { LiveChanges, seatingMinutes } from './changes';
import { floorLayout } from './floorLayout';
import { useDisplayFeed } from './useDisplayFeed';
import { useContext } from 'react';
import { formatServiceClockTime as clock } from '../lib/time';
import { Settings } from './displaySettings';
import { minute, orderStatus, type Summary } from './service';
import { orderTimers, type Thresholds } from './timers';

type Table = Summary['tables'][number];
function tableState(
  row: Table,
  now: number,
  limits: Thresholds,
  available: boolean,
  delayed: boolean,
  hadCheque: boolean
) {
  const { order, joinedOrder, seated, next, due, conflict, actionAt } = row;
  const since = seatingMinutes(row, now);
  const plan = !row.occupied && row.enabled && !next ? row.planned[0] : null;
  const schedule = {
    since,
    end: seated && !conflict ? clock(seated.endsAt) : '—',
    next: next ? clock(next.startsAt) : plan ? clock(plan.startsAt) : '—',
    planned: Boolean(plan),
  };
  const empty = { ...schedule, drinks: '—', drinkTone: '', alert: '' };
  if (delayed || order?.delayed || joinedOrder?.delayed) {
    return { ...empty, tone: 'unknown', alert: 'Check till', stage: 'Sync delayed' };
  }
  if (conflict && available) {
    return { ...empty, tone: 'alert', alert: 'Check diary', stage: 'Unconfirmed' };
  }
  if (!row.occupied) {
    if (!available) {
      return { ...empty, tone: 'unknown', stage: 'Diary offline' };
    }
    if (due) {
      const late = Math.max(1, Math.floor((now - Date.parse(due.startsAt)) / minute));
      return { ...empty, tone: 'late-party', stage: 'Expected', alert: late + 'm late' };
    }
    if (!row.enabled) {
      return { ...empty, tone: 'idle', stage: 'Inactive' };
    }
    return {
      ...empty,
      tone: plan?.needsReview ? 'check' : 'idle',
      stage: next ? 'Reserved' : plan ? 'Planned' : 'Free',
      alert: plan?.needsReview ? 'Check plan' : '',
    };
  }

  const cheque = order ?? joinedOrder;
  const timers = cheque ? orderTimers(cheque, now, limits).filter((timer) => !timer.complete) : [];
  const drinks = timers.find((timer) => timer.label === 'Drinks');
  const lastCall = cheque && activeFoodCall(cheque) ? cheque.tableCalls.at(-1) : undefined;
  const stage =
    !order && joinedOrder
      ? 'With T' + joinedOrder.displayRef
      : lastCall
        ? 'Called ' + clock(lastCall.calledAt)
        : order
          ? orderStatus(order)
          : hadCheque
            ? 'Bill cleared'
            : 'Seated';

  // Keep the prompt independent from the fixed service, drinks and booking fields.
  const alerts: { urgent: boolean; text: string }[] = [];
  const turn = Math.ceil((actionAt - now) / minute);
  if (row.requiresTable || turn <= 15) {
    alerts.push({
      urgent: row.requiresTable && (row.tight || turn <= 5),
      text: row.requiresTable
        ? turn <= 0
          ? 'Table due'
          : row.tight
            ? 'Tight turn'
            : 'Turn in ' + turn + 'm'
        : turn <= 0
          ? 'Overrun'
          : 'Ends in ' + turn + 'm',
    });
  }
  for (const timer of timers) {
    if (timer.tone === 'mint') {
      continue;
    }
    alerts.push({
      urgent: timer.tone === 'red',
      text:
        timer.label === 'Drinks'
          ? 'Check drinks'
          : (timer.label === 'Food' ? 'No food ' : 'No call ') + timer.minutes + 'm',
    });
  }
  if (!cheque && !hadCheque && since !== null && since >= 5 && since < 20) {
    alerts.push({ urgent: false, text: 'No bill ' + since + 'm' });
  }
  if (
    cheque &&
    !cheque.firstDrinkAt &&
    cheque.foodOrderedAt &&
    (since ?? (now - Date.parse(cheque.createdAt)) / minute) >= 5
  ) {
    alerts.push({ urgent: false, text: 'Check drinks' });
  }
  const priority = alerts.find((alert) => alert.urgent) ?? alerts[0];
  return {
    ...schedule,
    stage,
    drinks: drinks ? 'Drinks ' + drinks.minutes + 'm' : cheque?.foodOrderedAt ? 'No drinks' : '—',
    drinkTone: drinks?.tone ?? '',
    alert: priority?.text ?? (!cheque && hadCheque ? 'Check diary' : ''),
    tone: priority
      ? priority.urgent
        ? 'alert'
        : 'check'
      : !order && (joinedOrder || hadCheque)
        ? 'linked'
        : 'ok',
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
              const state = tableState(
                row,
                now,
                limits,
                summary.bookingsAvailable,
                delayed,
                Boolean(row.seated && changes.hadCheque.has(row.seated.id))
              );
              const recent = changes.orders.has(row.ref);
              return (
                <article
                  className={'table-tile ' + state.tone + (recent ? ' changed' : '')}
                  key={row.ref}
                  data-table={row.ref}
                  style={floor.positions?.get(row.ref)}
                >
                  <div className="tile-head">
                    <b>{row.ref}</b>
                    {state.since !== null ? (
                      <small className="seating-age">{state.since}m</small>
                    ) : null}
                    <strong className="tile-alert">{state.alert}</strong>
                  </div>
                  <div className="tile-service">
                    <span className="tile-stage">{state.stage}</span>
                    <span className={'tile-drinks ' + state.drinkTone}>{state.drinks}</span>
                  </div>
                  <div className="tile-times">
                    <span className="tile-end">End {state.end}</span>
                    <span className={'tile-next' + (row.requiresTable || row.due ? ' red' : '')}>
                      {state.planned ? 'Plan ' : 'Next '}
                      {state.next}
                    </span>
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
