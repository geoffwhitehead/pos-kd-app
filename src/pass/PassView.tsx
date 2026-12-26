import { useContext, useLayoutEffect, useEffect, useRef, useState, type ReactNode } from 'react';
import { activeCalls, inPass, names, project, type PassBill, type Target } from './dispatch';
import { Settings } from '../foh/displaySettings';
import { activity, arrangeLane, layout } from './passLayout';
import { age, timer } from './passTimers';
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

function StackedCheque({
  bill,
  now,
  open,
  needsHelp,
}: {
  bill: PassBill;
  now: number;
  open: () => void;
  needsHelp: boolean;
}) {
  const { takeaway, courses, remaining, completedAt } = project(bill);
  const { label, tone } = timer(bill, now, useContext(Settings));
  const event = activity(bill, now);
  const next = courses.find((course) => course.outstanding.length);
  const title = (takeaway ? '#' : 'Table ') + bill.displayRef;
  const detail = takeaway || completedAt != null ? label : event.label + ' ' + age(event.at, now);
  const note = bill.items.some((item) => item.printMessage);
  return (
    <button
      className={'slip' + (needsHelp ? ' needsHelp' : '')}
      onClick={open}
      aria-haspopup="dialog"
    >
      <span>
        <strong>{title}</strong>
        <b className={tone}>{detail}</b>
      </span>
      <span>
        {needsHelp ? (
          <em>Check pager</em>
        ) : (
          <>
            {takeaway ? bill.partyName || 'Collection' : next ? names[next.key] : 'Complete'}
            {remaining ? ' · ' + remaining + ' left' : ' ✓'}
            {note ? <em>Note</em> : null}
          </>
        )}
        <i aria-hidden="true">›</i>
      </span>
    </button>
  );
}

function ExpandedCheque({ children, close }: { children: ReactNode; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="expandedCheque"
      aria-label="Cheque details"
      onCancel={close}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          close();
        }
      }}
    >
      <div>
        <button onClick={close}>Close cheque ×</button>
        {children}
      </div>
    </dialog>
  );
}

function callCount(bill: PassBill) {
  return Object.values(bill.stamps).reduce((sum, stamp) => sum + (stamp?.count ?? 0), 0);
}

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
  const measure = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(0);
  const [selected, select] = useState<{ id: string; calls: number }>();
  useLayoutEffect(() => {
    const node = rail.current!;
    const ruler = measure.current!;
    const resize = () => {
      const gap = parseFloat(getComputedStyle(node).columnGap) || 0;
      const width = ruler.getBoundingClientRect().width;
      if (width > 0) {
        setColumns(Math.max(1, Math.floor((node.clientWidth + gap) / (width + gap))));
      }
    };
    resize();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    observer?.observe(node);
    observer?.observe(ruler);
    return () => observer?.disconnect();
  }, []);
  const { full, stacks } = layout(bills.length, columns, takeaway ? 4 : 8);
  const overflow = bills.slice(full);
  const expanded =
    selected &&
    overflow.find((bill) => bill.billId === selected.id && callCount(bill) === selected.calls);
  useEffect(() => {
    if (selected && !expanded) {
      select(undefined);
    }
  }, [selected, expanded]);
  function card(bill: PassBill, showAll = false) {
    const prompt = recovery?.(bill);
    return (
      <PassCard
        key={bill.billId}
        bill={bill}
        now={now}
        compact={showAll ? false : compact}
        ringing={until > now}
        disabled={disabled || Boolean(prompt)}
        recovery={prompt}
        onCall={(target, repeat) => buzz(bill, target, repeat)}
      />
    );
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
        {overflow.length ? <span>{overflow.length} stacked · Tap to open</span> : null}
      </div>
      <div ref={rail} className="tickets">
        <div ref={measure} className="ticketMeasure" aria-hidden="true" />
        {bills.slice(0, full).map((bill) => card(bill))}
        {Array.from({ length: stacks }, (_, index) => (
          <div className="slipStack" key={index}>
            {overflow
              .slice(
                Math.ceil((index * overflow.length) / stacks),
                Math.ceil(((index + 1) * overflow.length) / stacks)
              )
              .map((bill) => (
                <StackedCheque
                  key={bill.billId}
                  bill={bill}
                  now={now}
                  needsHelp={Boolean(recovery?.(bill))}
                  open={() => select({ id: bill.billId, calls: callCount(bill) })}
                />
              ))}
          </div>
        ))}
      </div>
      {expanded ? (
        <ExpandedCheque close={() => select(undefined)}>{card(expanded, true)}</ExpandedCheque>
      ) : null}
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
          <button
            className="compactToggle"
            aria-pressed={compact}
            onClick={() => setCompact(!compact)}
          >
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
            return lane.length ? (
              <Lane
                {...(held ?? props)}
                key={String(takeaway) + String(recent)}
                takeaway={takeaway}
                bills={
                  recent
                    ? lane
                    : arrangeLane(lane, now, (bill) => Boolean((held ?? props).recovery?.(bill)))
                }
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
