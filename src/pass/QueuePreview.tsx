import { formatShortTime } from '../lib/format';
import { age } from './passTimers';
import type { workload } from './workload';
import type { PassBill } from './dispatch';

type Work = ReturnType<typeof workload>;
function Contents({ items }: { items: PassBill['items'] }) {
  return (
    <ul>
      {items.map((item) => (
        <li key={item.billItemId}>
          {item.quantity}× {item.name} <small>{item.modifiers.join(' · ')}</small>{' '}
          <strong className="late">{item.printMessage}</strong>
        </li>
      ))}
    </ul>
  );
}
export function QueuePreview({ work, now }: { work: Work; now: number }) {
  return (
    <div className="queues">
      <section>
        <h2>Kitchen · {work.dishes} dishes</h2>
        {work.kitchen.map(({ bill, courses, remaining, takeaway }) => (
          <div key={bill.billId}>
            <b>
              {takeaway ? 'Takeaway #' : 'Table '}
              {bill.displayRef} · {remaining}
            </b>
            <Contents items={courses.flatMap((course) => course.outstanding)} />
          </div>
        ))}
        {!work.kitchen.length ? <p>No outstanding food</p> : null}
      </section>
      {[false, true].map((made) => {
        const list = made ? work.ready : work.preparing;
        return (
          <section key={String(made)}>
            <h2>
              {made ? 'Ready / hot holding' : 'Preparing'} · {list.length}
            </h2>
            <p>
              FOH ·{' '}
              {made
                ? 'Collection overdue · ' + work.collectionOverdue
                : 'Kitchen overdue · ' + work.kitchenOverdue}
            </p>
            {list.map(({ bill, completedAt }) => (
              <details key={bill.billId} open={!made}>
                <summary>
                  #{bill.displayRef} · {bill.partyName}
                  <span className={Date.parse(bill.collectionAt ?? '') < now ? 'late' : ''}>
                    {bill.collectionAt ? 'Due ' + formatShortTime(bill.collectionAt) : 'No time'}
                  </span>
                  {completedAt != null ? (
                    <span className="ready">Since made {age(completedAt, now)}</span>
                  ) : null}
                </summary>
                <Contents items={bill.items} />
              </details>
            ))}
          </section>
        );
      })}
    </div>
  );
}
