import { useEffect, useRef, useState, type ReactNode } from 'react';
import { activeCalls, inPass, names, project, type PassBill, type Target } from './dispatch';
import { age } from './passTimers';
import { Bell, PassCard } from './PassCard';
import { workload } from './workload';
import { QueuePreview } from './QueuePreview';
import './pass.css';

type Props = {
  bills: PassBill[];
  now: number;
  until: number;
  top: ReactNode;
  undo?: ReactNode;
  preview?: boolean;
  disabled?: boolean;
  recovery?: (bill: PassBill) => ReactNode;
  buzz: (bill: PassBill, target: Target, repeat: boolean) => void;
};

function Lane({
  bills,
  takeaway,
  now,
  until,
  buzz,
  disabled,
  recovery,
  compact,
}: Omit<Props, 'top'> & { takeaway: boolean; compact: boolean }) {
  const title = takeaway ? 'Takeaway' : 'Eat in';
  const rail = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const node = rail.current;
    if (!node) {
      return;
    }
    const measure = () =>
      setEdges({
        left: node.scrollLeft > 1,
        right: node.scrollLeft + node.clientWidth < node.scrollWidth - 1,
      });
    measure();
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    resize?.observe(node);
    node.addEventListener('scroll', measure);
    return () => {
      resize?.disconnect();
      node.removeEventListener('scroll', measure);
    };
  }, [bills.length]);
  function page(direction: number) {
    const node = rail.current;
    if (node) {
      node.scrollBy({
        left: direction * Math.max(220, node.clientWidth - 120),
        behavior: 'smooth',
      });
    }
  }
  return (
    <div className={'lane ' + (takeaway ? 'takeout' : 'dine')} role="region" aria-label={title}>
      <div className="laneLabel">
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          stroke="currentColor"
          fill="none"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path
            d={
              takeaway
                ? 'M4 7h16l1 14H3L4 7ZM9 10V5a3 3 0 0 1 6 0v5'
                : 'M4 3v6q0 3 3 3t3-3V3M7 3v18M19 21V3q-5 4-5 11h5'
            }
          />
        </svg>
        <h2>{title}</h2>
        <b>{bills.length}</b>
        <i />
        {edges.left || edges.right ? (
          <>
            <button
              aria-label={'Previous ' + title + ' cheques'}
              disabled={!edges.left}
              onClick={() => page(-1)}
            >
              ←
            </button>
            <button
              aria-label={'Next ' + title + ' cheques'}
              disabled={!edges.right}
              onClick={() => page(1)}
            >
              →
            </button>
          </>
        ) : null}
      </div>
      <div ref={rail} className="tickets">
        {bills.map((bill) => {
          const prompt = recovery?.(bill);
          return (
            <PassCard
              key={bill.billId}
              bill={bill}
              now={now}
              compact={compact}
              ringing={until > now}
              disabled={disabled || Boolean(prompt)}
              recovery={prompt}
              onCall={(target, repeat) => buzz(bill, target, repeat)}
            />
          );
        })}
      </div>
    </div>
  );
}
const clock = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/London',
});

export function PassView(props: Props) {
  const [held, hold] = useState<Props>();
  const { bills, now, until, undo, top, preview } = held ?? props;
  // Defer poll reordering until the active tap has completed.
  useEffect(() => {
    const release = () => hold(undefined);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      window.removeEventListener('blur', release);
    };
  }, []);
  const [queues, setQueues] = useState(false);
  const [recent, setRecent] = useState(false);
  const [compact, setCompact] = useState(false);
  const interaction = useRef(Date.now());
  const touch = () => {
    interaction.current = Date.now();
  };
  useEffect(() => {
    if (!recent) {
      return;
    }
    const id = window.setInterval(() => {
      if (Date.now() - interaction.current >= 30000) {
        setRecent(false);
      }
    }, 500);
    return () => clearInterval(id);
  }, [recent]);
  const completed = bills
    .filter((bill) => project(bill).completedAt != null)
    .sort((a, b) => project(b).completedAt! - project(a).completedAt!);
  const main = bills.filter((bill) => inPass(bill, now) || props.recovery?.(bill));
  const calls = activeCalls(bills, now);
  const seconds = Math.max(0, Math.ceil((until - now) / 1000));
  const work = workload(bills, now);
  const metrics = [
    ['Eat-in cheques', work.kitchenCheques],
    ['Dishes left', work.dishes],
    ['Takeaways preparing', work.preparing.length],
    ['Ready / hot holding', work.ready.length],
  ];

  const visible = recent ? completed : main;
  return (
    <main
      className="pass"
      onPointerDown={() => {
        touch();
        hold(props);
      }}
      onKeyDown={touch}
      onScrollCapture={touch}
    >
      <div className={preview ? 'demoBar' : 'demoBar controllerBar'}>
        {top}
        {preview ? (
          <button
            aria-pressed={queues}
            onClick={() => {
              setRecent(false);
              setQueues(!queues);
            }}
          >
            {queues ? 'Back to Pass' : 'Kitchen & FOH'}
          </button>
        ) : null}
      </div>
      <div className="toolbar">
        <h1>
          <span>nomi</span> {queues ? 'Queues' : recent ? 'Recent cheques' : 'Pass'}
        </h1>
        <time>{clock.format(now)}</time>
        <div className="counters">
          {metrics.map(([label, count]) => (
            <div key={label}>
              <b>{count}</b>
              {label}
            </div>
          ))}
        </div>
        {!queues ? (
          <button aria-pressed={compact} onClick={() => setCompact(!compact)}>
            {compact ? 'Full contents' : 'Compact'}
          </button>
        ) : null}
        <button
          className="switchView"
          onClick={() => {
            touch();
            setQueues(false);
            setRecent(!queues && !recent);
          }}
        >
          {recent || queues ? '← Back to Pass' : 'Recent cheques · ' + completed.length}
        </button>
      </div>
      <div className="events">
        <div role="status" className={seconds ? 'active' : ''}>
          <Bell />
          {seconds ? 'Runners already called · ' + seconds + 's' : 'Recently buzzed'}
        </div>
        <div className="calls">
          {calls.map((call, index) => (
            <span key={index}>
              <b>
                {call.takeaway ? '#' : 'T'}
                {call.ref}
              </b>{' '}
              {names[call.target]} ×{call.quantity} <small>{age(call.at, now)}</small>
            </span>
          ))}
        </div>

        {undo}
      </div>
      {queues ? (
        <QueuePreview work={work} now={now} />
      ) : visible.length ? (
        <div className="lanes">
          {[false, true].map((takeaway) => {
            const lane = visible.filter((b) => (b.serviceType === 'takeaway') === takeaway);
            if (takeaway && !recent) {
              const due = (bill: PassBill) =>
                bill.collectionAt ? Date.parse(bill.collectionAt) : Infinity;
              lane.sort((a, b) => due(a) - due(b));
            }
            return lane.length ? (
              <Lane
                {...(held ?? props)}
                key={String(takeaway)}
                takeaway={takeaway}
                bills={lane}
                compact={compact}
              />
            ) : null;
          })}
        </div>
      ) : (
        <p className="empty">
          {recent ? 'No completed cheques still open' : 'No outstanding food'}
        </p>
      )}
    </main>
  );
}
