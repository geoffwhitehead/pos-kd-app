import { BookingDiary } from './BookingDiary';
import { TableGrid } from './TableGrid';
import { Settings, inWindow, serviceActive } from './displaySettings';
import { useContext, useEffect, useState, type ReactNode } from 'react';
import { formatServiceClockTime as clock, tradingDay, SERVICE_TIME_ZONE } from '../lib/time';
import type { KitchenDisplayResponse } from '../types/kitchenDisplay';
import { displays, type Display } from './Launcher';
import { age, countdown, covers, minute, serviceSummary, type Summary } from './service';
import { useDisplayFeed } from './useDisplayFeed';
import './display.css';

type BoardProps = { summary: Summary; now: number };
type DisplayProps = {
  display: Display;
  data: KitchenDisplayResponse | null;
  error: string | null;
  lastSuccessfulFetchAt: string | null;
};

const dateLabel = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: SERVICE_TIME_ZONE,
});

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
    <div className="board-key">
      {entries.map(([tone, title]) => (
        <span key={title}>
          <i className={tone} />
          {title}
        </span>
      ))}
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
              const behind = Date.parse(booking.startsAt) < now;
              return (
                <div className={'row arrival-line' + (behind ? ' behind' : '')} key={booking.id}>
                  <div>
                    <strong>{booking.reservationName || 'Table ' + booking.label}</strong>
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
        <Panel title="Next turns" meta={bookingsAvailable ? 'Within 15m' : 'Offline'}>
          <Pages
            now={now}
            limit={2}
            pinned={1}
            empty={bookingsAvailable ? 'No imminent turns' : 'Diary offline'}
            rows={turns.map((row) => (
              <div className="row turn-line" key={row.ref}>
                <strong>T{row.ref}</strong>
                <span>
                  {row.deadline === Date.parse(row.seated?.endsAt || '') ? 'Ends' : 'Next'}{' '}
                  {clock(new Date(row.deadline))}
                </span>
                <b className={row.deadline < now ? 'red' : 'gold'}>
                  {countdown(new Date(row.deadline).toISOString(), now)}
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
      <aside className="collection-side">
        <Unmapped summary={summary} />
        <Panel
          title="Takeaway"
          meta={
            takeaway.length + ' orders' + (overdue.length ? ' · ' + overdue.length + ' late' : '')
          }
        >
          <Pages
            now={now}
            limit={7}
            pinned={
              takeaway.filter(
                (order) => order.collectionAt && Date.parse(order.collectionAt) <= now + 10 * minute
              ).length
            }
            empty="No open takeaways"
            rows={takeaway.map((order) => {
              const until = order.collectionAt ? Date.parse(order.collectionAt) - now : Infinity;
              const tone = until < 0 ? 'red' : until <= 10 * minute ? 'gold' : '';
              return (
                <div className="row pickup-line" key={order.billId}>
                  <div>
                    <strong className={tone}>
                      {order.collectionAt ? clock(order.collectionAt) : 'No time'}
                    </strong>
                    <small className={tone}>
                      {order.collectionAt
                        ? countdown(order.collectionAt, now)
                        : age(order.createdAt, now) + ' open'}
                    </small>
                  </div>
                  <div>
                    <strong>
                      #{order.billRef} {order.partyName}
                    </strong>
                    <small>
                      <b
                        className={order.stale || delayed ? 'red' : order.paidAt ? 'mint' : 'muted'}
                      >
                        {order.stale || delayed
                          ? 'Check till'
                          : order.paidAt
                            ? 'Paid'
                            : 'Payment open'}
                      </b>{' '}
                      · {order.billId.slice(-5)}
                    </small>
                  </div>
                </div>
              );
            })}
          />
          <div className="estimate">
            <div>
              <b>Est. collection</b>
              <small>2 starters + 2 mains</small>
            </div>
            <strong>{suggestion}</strong>
          </div>
        </Panel>
      </aside>
    </div>
  );
}

function Feedback({ summary, now }: BoardProps) {
  const feed = useDisplayFeed('reviews');
  const { adaptive } = useContext(Settings);
  const urgent =
    adaptive && Boolean(summary.late.length || summary.overdue.length || summary.turns.length);
  if (!urgent && feed?.status === 'ok' && feed.reviews?.length > 0) {
    const review = feed.reviews[Math.floor(now / 20000) % feed.reviews.length];
    return (
      <Panel
        title="Google reviews"
        meta={
          feed.averageRating != null
            ? feed.averageRating.toFixed(1) + ' ★  ·  ' + feed.total + ' reviews'
            : undefined
        }
      >
        <div className="feedback">
          <b className="gold">{'★'.repeat(review.rating)}</b>
          <blockquote>{review.text}</blockquote>
          <span>{review.author ?? 'Anonymous'}</span>
        </div>
      </Panel>
    );
  }
  const { inHouse, calls, overdue, turns, bookingsAvailable } = summary;
  const details = [
    ['Late parties', bookingsAvailable ? summary.late.length : '—'],
    ['Drinks only', inHouse.filter((order) => order.barOnly).length],
    ['Food ordered', inHouse.filter((order) => order.status === 'food_ordered').length],
    ['Calls on open tables', calls.length],
    ['Turns within 15 min', bookingsAvailable ? turns.length : '—'],
    ['Past collection', overdue.length],
  ];
  return (
    <Panel
      title="Service checks"
      meta={
        urgent
          ? 'Needs attention'
          : feed === null
            ? 'Google reviews unavailable'
            : 'Current service'
      }
    >
      <div className="checks">
        {details.map(([label, count]) => (
          <div className="row" key={label}>
            <span>{label}</span>
            <strong>{count}</strong>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function Performance({ summary, now }: BoardProps) {
  const { arrivals, inHouse, categories, bookingsAvailable } = summary;
  const { target } = useContext(Settings);
  const performance = useDisplayFeed('performance');
  const today = performance?.today;
  const previous = performance?.previous;
  const stats = [
    ['cheques', 'Closed cheques'],
    ['drinks', 'Drinks'],
    ['cocktails', 'Cocktails'],
    ['desserts', 'Desserts'],
    ['drinksPerCover', 'Drinks per cover'],
    ['dessertsPerCover', 'Desserts per cover'],
    ['firstOrder', 'First order · min'],
  ] as const;
  const bins = Array.from({ length: 8 }, (_, index) => {
    const start = now + index * 15 * minute;
    return {
      start,
      count: covers(
        arrivals.filter(
          (booking) =>
            Date.parse(booking.startsAt) >= start &&
            Date.parse(booking.startsAt) < start + 15 * minute
        )
      ),
    };
  });
  const max = Math.max(1, ...bins.map((bin) => bin.count));
  return (
    <>
      <Metrics
        values={[
          ['Linked covers · closed', today?.covers ?? '—', 'mint'],
          ['Covers still due', bookingsAvailable ? covers(arrivals) : '—'],
          ['Open tables', inHouse.length],
          target
            ? [
                'Goal ' + target,
                today ? Math.round((100 * today.covers) / target) + '%' : '—',
                'mint',
              ]
            : ['Next 30 min', bookingsAvailable ? covers(summary.within(30)) : '—'],
        ]}
      />
      <div className="panels performance">
        <Panel title="Arriving covers" meta="Next 2 hours · 15 min intervals">
          {bookingsAvailable ? (
            <div className="chart">
              {bins.map(({ start, count }, index) => (
                <div key={index}>
                  <b>{count}</b>
                  <i style={{ height: (count / max) * 70 + '%' }} />
                  <small>{index ? clock(new Date(start)) : 'Now'}</small>
                </div>
              ))}
            </div>
          ) : (
            <Empty>Bookings unavailable</Empty>
          )}
        </Panel>
        {today ? (
          <Panel
            title="Closed cheques"
            meta={previous ? 'Today / last week at this time' : 'Today'}
          >
            <Pages
              now={now}
              limit={4}
              empty="No closed cheques"
              rows={stats.map(([key, label]) => (
                <div className="row stat" key={key}>
                  <span>{label}</span>
                  <strong className="mint">{today[key] ?? '—'}</strong>
                  {previous ? <span className="muted">{previous[key] ?? '—'}</span> : null}
                </div>
              ))}
            />
          </Panel>
        ) : (
          <Panel
            title="Order mix"
            meta={performance === null ? 'Team stats unavailable' : 'Items on open cheques'}
          >
            <Pages
              now={now}
              limit={6}
              empty="No items on open cheques"
              rows={categories.slice(0, 6).map(([name, count]) => (
                <div className="row mix" key={name}>
                  <span>{name}</span>
                  <i>
                    <i style={{ width: (count / categories[0][1]) * 100 + '%' }} />
                  </i>
                  <strong>{count}</strong>
                </div>
              ))}
            />
          </Panel>
        )}
        <Feedback summary={summary} now={now} />
      </div>
    </>
  );
}

export function FrontOfHouse({ display, data, error, lastSuccessfulFetchAt }: DisplayProps) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const date = new Date(now);
  const settings = useContext(Settings);
  const closed = !inWindow(date, settings.start, settings.end) && !serviceActive(data, now);
  const current = data && tradingDay(data.generatedAt) === tradingDay(date) ? data : null;
  const delayed =
    Boolean(error) ||
    (lastSuccessfulFetchAt != null && now - Date.parse(lastSuccessfulFetchAt) >= 30000);
  const stale = delayed || current?.liveOrdersStatus === 'stale';
  const status = closed
    ? 'Standby'
    : current?.liveOrdersStatus === 'stale'
      ? 'Check till sync'
      : stale
        ? lastSuccessfulFetchAt
          ? 'Stale · Last update ' + clock(lastSuccessfulFetchAt)
          : 'Retrying'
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
      onDoubleClick={toggleFullscreen}
    >
      <header className="mast">
        <a href="/foh" className="wordmark" aria-label="Choose display">
          nomi
        </a>
        <h1>{displays[display]}</h1>
        {display !== 'performance' ? <Legend display={display} /> : null}
        <span className={status === 'Live' ? 'live' : 'warning'}>{status}</span>
        <span className="date">{dateLabel.format(date)}</span>
        <time>{clock(date)}</time>
      </header>
      {closed ? (
        <Empty>Standby · Monitoring for service</Empty>
      ) : current ? (
        <Board now={now} stale={stale} delayed={delayed} summary={serviceSummary(current, now)} />
      ) : (
        <Empty>{error ? 'Unable to load service · Retrying' : 'Connecting to service…'}</Empty>
      )}
    </main>
  );
}
