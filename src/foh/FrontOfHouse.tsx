import { BookingKey, BookingSymbols, bookingSymbols } from './BookingSymbols';
import { LiveChanges, useChanges } from './changes';
import { attention } from './attention';
import { BookingDiary } from './BookingDiary';
import { Reviews } from './Reviews';
import { Cheques } from './Cheques';
import { TableGrid } from './TableGrid';
import { Settings, inWindow, serviceActive } from './displaySettings';
import { useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { formatServiceClockTime as clock, tradingDay } from '../lib/time';
import type { KitchenDisplayResponse } from '../types/kitchenDisplay';
import { displays, type Display } from './Launcher';
import { age, countdown, covers, minute, serviceSummary, type Summary } from './service';
import { useDisplayFeed } from './useDisplayFeed';
import './display.css';

type BoardProps = { summary: Summary; now: number; checks: ReturnType<typeof attention> };
type DisplayProps = {
  display: Display;
  data: KitchenDisplayResponse | null;
  error: string | null;
  lastSuccessfulFetchAt: string | null;
  demoTime?: number;
};

function Metrics({ values }: { values: [string, ReactNode, string?][] }) {
  return (
    <div className="metrics">
      {values.map(([label, value, tone]) => (
        <div key={label}>
          <span>{label}</span>
          <strong className={tone}>{value}</strong>
        </div>
      ))}
    </div>
  );
}

function Panel({
  title,
  meta,
  children,
}: {
  title: string;
  meta?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="panel">
      <header>
        <h2>{title}</h2>
        <span>{meta}</span>
      </header>
      {children}
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

// Keep the most urgent items pinned while cycling overflow without a scroll gesture.
function Pages({
  rows,
  limit,
  now,
  empty,
  pinned = 0,
}: {
  rows: ReactNode[];
  limit: number;
  now: number;
  empty: string;
  pinned?: number;
}) {
  const { scale } = useContext(Settings);
  limit = Math.max(1, Math.floor((limit * 100) / scale));
  if (!rows.length) {
    return <Empty>{empty}</Empty>;
  }
  const fixed = Math.min(pinned, Math.floor(limit / 2));
  const size = limit - fixed;
  const total = Math.ceil((rows.length - fixed) / size) || 1;
  const page = Math.floor(now / 12000) % total;
  const start = fixed + page * size;
  return (
    <div className="pages">
      <div className="rows" style={{ gridTemplateRows: 'repeat(' + limit + ', minmax(0, 1fr))' }}>
        {rows.slice(0, fixed)}
        {rows.slice(start, start + size)}
      </div>
      {total > 1 ? (
        <span className="page-number">
          {page + 1} / {total}
        </span>
      ) : null}
    </div>
  );
}

function Legend({ display }: { display: Display }) {
  const entries =
    display === 'service'
      ? [
          ['blue', 'Seated'],
          ['mint', 'Expected'],
          ['red', 'Late'],
          ['gold', 'Turn soon'],
        ]
      : [
          ['mint', 'On track'],
          ['gold', 'Check soon'],
          ['red', 'Check now'],
          ['muted', 'Inactive'],
        ];
  return (
    <div className="board-legends">
      <div className="board-key">
        {entries.map(([tone, title]) => (
          <span key={title}>
            <i className={tone} />
            {title}
          </span>
        ))}
      </div>
      {display === 'service' ? <BookingKey /> : null}
    </div>
  );
}

function Unmapped({ summary }: { summary: Summary }) {
  if (!summary.unmapped.length) {
    return null;
  }
  return (
    <div className="unmapped">
      Check layout · {summary.unmapped.map((row) => 'T' + row.ref).join(', ')}
    </div>
  );
}

function Pressure({ summary, now }: BoardProps) {
  const { notices } = useContext(LiveChanges);
  const notice = notices.length ? notices[Math.floor(now / 5000) % notices.length] : null;
  const large = summary.largeParties[0];
  return (
    <section className="pressure" aria-label="Arrival pressure">
      <b>Arriving covers</b>
      {[15, 30, 60].map((interval) => (
        <span key={interval}>
          Next {interval}m{' '}
          <strong>{summary.bookingsAvailable ? covers(summary.within(interval)) : '—'}</strong>
        </span>
      ))}
      <div className={notice ? 'gold' : 'muted'}>
        {!summary.bookingsAvailable ? (
          'Diary offline'
        ) : notice ? (
          notice
        ) : large ? (
          <>
            <BookingSymbols markers={['large']} /> T{large.label} · {large.covers}p ·{' '}
            {clock(large.startsAt)}
          </>
        ) : (
          'No large parties due'
        )}
      </div>
    </section>
  );
}

function AttentionStrip({ checks, delayed, summary, now }: BoardProps & { delayed: boolean }) {
  const labels = { Food: 'No food', Drinks: 'Drinks', Call: 'Awaiting call', Turn: 'Turns' };
  return (
    <section className="attention" aria-label="Needs attention">
      {(Object.keys(labels) as (keyof typeof labels)[]).map((key) => {
        const entries = checks.groups[key];
        const next = entries.length > 1 ? 1 + (Math.floor(now / 6000) % (entries.length - 1)) : 1;
        const offline = delayed || (key === 'Turn' && !summary.bookingsAvailable);
        return (
          <div key={key}>
            <b>
              {labels[key]}
              {!offline && entries.length ? ' · ' + entries.length : ''}
            </b>
            <span>
              {offline
                ? 'Unavailable'
                : entries.length === 0
                  ? '—'
                  : [entries[0], entries[next]].map((item) =>
                      item ? (
                        <strong key={item.ref} className={item.urgent ? 'red' : 'gold'}>
                          T{item.ref}{' '}
                          <small>
                            {item.label}{' '}
                            {item.mins < 0
                              ? Math.abs(item.mins) + 'm late'
                              : item.mins === 0
                                ? 'now'
                                : item.mins + 'm'}
                          </small>
                        </strong>
                      ) : null
                    )}
            </span>
          </div>
        );
      })}
    </section>
  );
}

function Service({ summary, now }: BoardProps) {
  const { arrivals, late, bookingsAvailable, turns, calls } = summary;
  return (
    <div className="panels live-boards">
      <BookingDiary summary={summary} now={now} />
      <aside className="service-side">
        <Unmapped summary={summary} />
        <Panel
          title="Arrivals"
          meta={bookingsAvailable ? late.length + ' late · ' + arrivals.length + ' due' : 'Offline'}
        >
          <Pages
            now={now}
            limit={6}
            pinned={late.length}
            empty={bookingsAvailable ? 'No more arrivals' : 'Bookings unavailable'}
            rows={arrivals.map((booking) => {
              const behind = Date.parse(booking.startsAt) < summary.asOf;
              return (
                <div className={'row arrival-line' + (behind ? ' behind' : '')} key={booking.id}>
                  <div>
                    <div className="arrival-name">
                      <strong>{booking.reservationName || 'Table ' + booking.label}</strong>
                      <BookingSymbols markers={bookingSymbols(booking)} />
                    </div>
                    <small>
                      {booking.reservationName ? 'Table ' + booking.label + ' · ' : ''}
                      {booking.covers} guests
                    </small>
                  </div>
                  <b className={behind ? 'red' : 'mint'}>
                    {behind ? countdown(booking.startsAt, now) : clock(booking.startsAt)}
                  </b>
                </div>
              );
            })}
          />
        </Panel>
        <Panel title="Next turns" meta={bookingsAvailable ? 'Due / tight' : 'Offline'}>
          <Pages
            now={now}
            limit={2}
            pinned={1}
            empty={bookingsAvailable ? 'No imminent turns' : 'Diary offline'}
            rows={turns.map((row) => (
              <div className="row turn-line" key={row.ref}>
                <strong>T{row.ref}</strong>
                <span>
                  {row.requiresTable ? 'Next' : 'Ends'} {clock(new Date(row.actionAt))}
                </span>
                <b className={row.actionAt < now ? 'red' : 'gold'}>
                  {countdown(new Date(row.actionAt).toISOString(), now)}
                </b>
              </div>
            ))}
          />
        </Panel>
        <Panel title="Latest calls" meta="Open tables">
          <Pages
            now={now}
            limit={3}
            empty="No calls on open tables"
            rows={calls.slice(0, 3).map((call) => (
              <div className="row call" key={call.id}>
                <strong>T{call.displayRef}</strong>
                <span>{clock(call.calledAt)}</span>
                <b className="blue">{age(call.calledAt, now)} ago</b>
              </div>
            ))}
          />
        </Panel>
      </aside>
    </div>
  );
}

function Orders({
  summary,
  now,
  stale,
  delayed,
}: BoardProps & { stale: boolean; delayed: boolean }) {
  const estimate = useDisplayFeed('collection-recommendation');
  const { takeaway, overdue } = summary;
  const changes = useContext(LiveChanges);
  const fresh =
    !stale &&
    summary.bookingsAvailable &&
    estimate &&
    now - Date.parse(estimate.generatedAt) < 2 * minute;
  const suggestion =
    fresh && estimate.status === 'no_capacity'
      ? 'Full'
      : fresh && estimate.recommendedAt && Date.parse(estimate.recommendedAt) > now
        ? clock(estimate.recommendedAt)
        : '—';
  return (
    <div className="panels live-boards">
      <TableGrid summary={summary} now={now} delayed={delayed} />
      <aside className={'collection-side' + (takeaway.length <= 3 ? ' compact' : '')}>
        <Unmapped summary={summary} />
        <Panel
          title="Takeaway"
          meta={
            summary.dispatchEnabled
              ? 'Preparing ' + summary.preparing.length + ' · Ready ' + summary.ready.length
              : takeaway.length +
                ' orders' +
                (overdue.length ? ' · ' + overdue.length + ' late' : '')
          }
        >
          {takeaway.length ? (
            <div
              className={'pickup-list' + (takeaway.length > 7 ? ' dense' : '')}
              style={{
                gridTemplateRows: 'repeat(' + Math.max(takeaway.length, 3) + ', minmax(0, 1fr))',
              }}
            >
              {takeaway.map((order) => {
                const until = order.collectionAt ? Date.parse(order.collectionAt) - now : Infinity;
                const checkTill = delayed || order.delayed;
                const made = order.dispatch?.completedAt;
                const stage =
                  made != null ? 'Ready ' + age(new Date(made).toISOString(), now) : 'Preparing';
                const tone = checkTill
                  ? 'muted'
                  : until < 0
                    ? 'red'
                    : until <= 10 * minute
                      ? 'gold'
                      : '';
                return (
                  <div
                    className={
                      'row pickup-line' +
                      (made != null ? ' made' : '') +
                      (changes.orders.has(order.displayRef) ? ' changed' : '')
                    }
                    key={order.billId}
                  >
                    <div>
                      <strong className={tone}>
                        {checkTill
                          ? 'Check till'
                          : order.collectionAt
                            ? clock(order.collectionAt)
                            : 'No time'}
                      </strong>
                      <small className={tone}>
                        {checkTill
                          ? null
                          : order.collectionAt
                            ? countdown(order.collectionAt, now)
                            : age(order.createdAt, now) + ' open'}
                      </small>
                    </div>
                    <div>
                      <strong>
                        {summary.dispatchEnabled && !checkTill ? (
                          <span className={made != null ? 'mint' : 'gold'}>{stage} · </span>
                        ) : null}
                        #{order.billRef} {order.partyName}
                      </strong>
                      <small>
                        {summary.dispatchEnabled && !checkTill && until < 0
                          ? made != null
                            ? 'Collection overdue'
                            : 'Kitchen overdue'
                          : 'Opened ' + clock(order.createdAt)}
                      </small>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <Empty>No open takeaways</Empty>
          )}
          <div className="estimate">
            <div>
              <b>Est. collection</b>
              <small>2 starters + 2 mains</small>
            </div>
            <strong>{suggestion}</strong>
          </div>
        </Panel>
        {takeaway.length <= 3 ? (
          <Panel title="Coming up" meta="Next 30 min">
            <Pages
              limit={4}
              now={now}
              empty={summary.bookingsAvailable ? 'No arrivals due' : 'Diary offline'}
              rows={summary.within(30).map((party) => (
                <div className="row" key={party.id}>
                  <strong>T{party.label}</strong>
                  <span>
                    {party.covers}p <BookingSymbols markers={bookingSymbols(party)} />
                  </span>
                  <b>{clock(party.startsAt)}</b>
                </div>
              ))}
            />
          </Panel>
        ) : null}
      </aside>
    </div>
  );
}

function Performance({
  summary,
  now,
  checks,
  stale,
  delayed,
}: BoardProps & { stale: boolean; delayed: boolean }) {
  const { arrivals, bookingsAvailable, takeaway } = summary;
  const layout =
    takeaway.length === 0
      ? 'no-pickups'
      : takeaway.length <= 2
        ? 'light-pickups'
        : takeaway.length <= 4
          ? 'few-pickups'
          : takeaway.length <= 6
            ? 'regular-pickups'
            : takeaway.length <= 9
              ? 'busy-pickups'
              : 'full-pickups';
  const capacity = summary.tables.reduce(
    (total, row) => total + (row.enabled ? (row.seats ?? 0) : 0),
    0
  );
  return (
    <>
      <Metrics
        values={[
          [
            'Seated covers',
            bookingsAvailable
              ? covers(summary.seatedParties) + (capacity ? ' / ' + capacity : '')
              : '—',
            'mint',
          ],
          ['Covers still due', bookingsAvailable ? covers(arrivals) : '—'],
          [
            'Tables to check',
            stale || !bookingsAvailable
              ? '—'
              : (checks.active ? Math.round((100 * checks.flagged) / checks.active) : 0) + '%',
            checks.flagged ? 'gold' : 'mint',
          ],
          ['Next 30 min', bookingsAvailable ? covers(summary.within(30)) : '—'],
        ]}
      />
      <div className={'panels performance ' + layout}>
        <Cheques summary={summary} now={now} delayed={delayed} />
        <Reviews summary={summary} now={now} hidden={layout === 'full-pickups'} />
      </div>
    </>
  );
}

export function FrontOfHouse({
  display,
  data,
  error,
  lastSuccessfulFetchAt,
  demoTime,
}: DisplayProps) {
  const [wall, setNow] = useState(Date.now);
  const now = demoTime ?? wall;
  const simulated = demoTime !== undefined;
  useEffect(() => {
    if (simulated) {
      return;
    }
    const timer = window.setInterval(() => setNow(Date.now()), 3000);
    return () => window.clearInterval(timer);
  }, [simulated]);
  const date = new Date(now);
  const settings = useContext(Settings);
  const closed = !inWindow(date, settings.start, settings.end) && !serviceActive(data, now);
  const current = data && tradingDay(data.generatedAt) === tradingDay(date) ? data : null;
  const bucket = Math.floor(now / minute) * minute;
  const summary = useMemo(
    () => (current ? serviceSummary(current, bucket) : null),
    [current, bucket]
  );
  const changes = useChanges(summary, current?.cancelledKeys, now);
  const checks = useMemo(
    () => (summary ? attention(summary, bucket, settings, changes.hadCheque) : null),
    [summary, bucket, settings, changes.hadCheque]
  );
  const delayed =
    Boolean(error) ||
    (lastSuccessfulFetchAt != null && now - Date.parse(lastSuccessfulFetchAt) >= 30000);
  const stale = delayed || current?.liveOrdersStatus === 'stale';
  const status = closed
    ? 'Standby'
    : delayed
      ? lastSuccessfulFetchAt
        ? 'Stale · Last update ' + clock(lastSuccessfulFetchAt)
        : 'Retrying'
      : stale
        ? 'Check till sync'
        : !current
          ? 'Connecting'
          : current.bookingsStatus !== 'ok'
            ? 'Bookings unavailable'
            : 'Live';
  const Board = { service: Service, orders: Orders, performance: Performance }[display];
  function toggleFullscreen() {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }
  return (
    <main
      className={'foh board ' + (display === 'performance' ? 'overview-board' : 'live-board')}
      aria-label={displays[display]}
      onDoubleClick={toggleFullscreen}
    >
      <header className="mast">
        {display !== 'performance' ? <Legend display={display} /> : null}
        <span className={simulated ? 'demo-label' : status === 'Live' ? 'live' : 'warning'}>
          {simulated ? 'DEMO' : status}
        </span>
        <a
          href={simulated ? '/foh/demo' : '/foh'}
          title="Choose display"
          aria-label="Choose display"
        >
          <time>{clock(date)}</time>
        </a>
      </header>
      {closed ? (
        <Empty>Standby · Monitoring for service</Empty>
      ) : summary && checks ? (
        <LiveChanges.Provider value={changes}>
          {display === 'service' ? (
            <Pressure now={now} checks={checks} summary={summary} />
          ) : display === 'orders' ? (
            <AttentionStrip now={now} delayed={delayed} checks={checks} summary={summary} />
          ) : null}
          <Board now={now} stale={stale} delayed={delayed} summary={summary} checks={checks} />
        </LiveChanges.Provider>
      ) : (
        <Empty>{error ? 'Unable to load service · Retrying' : 'Connecting to service…'}</Empty>
      )}
    </main>
  );
}
