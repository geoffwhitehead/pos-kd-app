import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SERVICE_TIME_ZONE } from '../lib/time';
import { Settings } from './displaySettings';
import { type DisplayReview, useDisplayFeed } from './useDisplayFeed';
import { minute, type Summary } from './service';

const dateLabel = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: SERVICE_TIME_ZONE,
});

function ReviewPages({ reviews }: { reviews: DisplayReview[] }) {
  const { reviewDays } = useContext(Settings);
  const content = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState(1);
  const [page, setPage] = useState(0);
  // CSS columns flow complete cards into the next screen. Measure the actual
  // overflow so ratings without comments and long reviews use different space.
  useLayoutEffect(() => {
    const element = content.current;
    if (!element) {
      return;
    }
    function measure() {
      if (element?.clientWidth) {
        setPages(Math.max(1, Math.ceil((element.scrollWidth - 1) / element.clientWidth)));
      }
    }
    measure();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [reviews]);

  const newest = reviews[0].createdAt;
  useEffect(() => {
    setPage(0);
    if (pages < 2) {
      return;
    }
    const interval = window.setInterval(() => setPage((index) => (index + 1) % pages), 20000);
    return () => window.clearInterval(interval);
  }, [pages, newest]);

  const current = page % pages;
  return (
    <>
      <div className="review-summary">
        <b>
          {reviews.length} in the last {reviewDays} {reviewDays === 1 ? 'day' : 'days'}
        </b>
        {pages > 1 ? (
          <span>
            Page {current + 1} of {pages} · 20s
          </span>
        ) : (
          <span>Newest first</span>
        )}
      </div>
      <div className="review-viewport">
        <div
          ref={content}
          className="review-columns"
          style={{ transform: 'translateX(-' + current * 100 + '%)' }}
        >
          {reviews.map((review, index) => (
            <article key={index}>
              <div>
                <b className="gold" aria-label={review.rating + ' out of 5'}>
                  {'★'.repeat(review.rating)}
                  <span>{'☆'.repeat(5 - review.rating)}</span>
                </b>
                <strong>{review.author || 'Anonymous'}</strong>
                <time dateTime={review.createdAt}>
                  {dateLabel.format(new Date(review.createdAt))}
                </time>
              </div>
              {review.text ? <blockquote dir="auto">{review.text}</blockquote> : null}
            </article>
          ))}
        </div>
      </div>
    </>
  );
}

export function Reviews({
  summary,
  now,
  hidden = false,
}: {
  summary: Summary;
  now: number;
  hidden?: boolean;
}) {
  const feed = useDisplayFeed('reviews');
  const { adaptive, reviewDays } = useContext(Settings);
  // Keep the feed on its normal polling interval when the queue fluctuates.
  if (hidden) {
    return null;
  }
  const { inHouse, calls, overdue, turns, bookingsAvailable, late } = summary;
  const urgent =
    adaptive && Boolean(late.length || overdue.length || summary.collectionOverdue || turns.length);
  if (feed?.status === 'ok') {
    const cutoff = now - reviewDays * 1440 * minute;
    const dated = feed.reviews.every((review) => Number.isFinite(Date.parse(review.createdAt)));
    const recent = feed.reviews.filter((review) => {
      const created = Date.parse(review.createdAt);
      return created >= cutoff && created <= now;
    });
    return (
      <section className="panel reviews">
        <header>
          <h2>Google reviews</h2>
          {feed.averageRating != null ? (
            <span>
              {feed.averageRating.toFixed(1)} ★ · {feed.total} overall
            </span>
          ) : null}
        </header>
        {urgent ? (
          <div className="urgent-summary gold">
            Needs attention · {late.length} late · {turns.length} turns ·{' '}
            {overdue.length + summary.collectionOverdue} past collection
          </div>
        ) : null}
        {!dated ? (
          <div className="empty">Review dates unavailable</div>
        ) : recent.length ? (
          <ReviewPages reviews={recent} />
        ) : (
          <div className="empty">
            No Google reviews in the last {reviewDays} {reviewDays === 1 ? 'day' : 'days'}
          </div>
        )}
      </section>
    );
  }
  const details = [
    ['Late parties', bookingsAvailable ? late.length : '—'],
    ['Drinks only', inHouse.filter((order) => order.barOnly).length],
    [
      'Food ordered',
      inHouse.filter(
        (order) => order.status === 'food_ordered' && order.dispatch?.completedAt == null
      ).length,
    ],
    ['Calls on open tables', calls.length],
    ['Upcoming turns', bookingsAvailable ? turns.length : '—'],
    summary.dispatchEnabled
      ? ['Late prep / collection', overdue.length + ' / ' + summary.collectionOverdue]
      : ['Past collection', overdue.length],
  ];
  return (
    <section className="panel">
      <header>
        <h2>Service checks</h2>
        <span>{feed === null ? 'Google reviews unavailable' : 'Google reviews off'}</span>
      </header>
      <div className="checks">
        {details.map(([label, count]) => (
          <div className="row" key={label}>
            <span>{label}</span>
            <strong>{count}</strong>
          </div>
        ))}
      </div>
    </section>
  );
}
