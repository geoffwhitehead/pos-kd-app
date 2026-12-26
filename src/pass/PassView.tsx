import { useContext, useLayoutEffect, useEffect, useRef, useState, type ReactNode } from 'react';
import { courseView, names, type PassQueue, type PassBill, type Target } from './dispatch';
import { Settings } from '../foh/displaySettings';
import {
  activity,
  laneBills,
  recentBills,
  layout,
  runnerCalls,
  runnerWindowMs,
} from './passLayout';
import { age, timer } from './passTimers';
import { Bell, PassCard, itemLabel } from './PassCard';
import { workload } from './workload';
import { QueuePreview } from './QueuePreview';
import { CardRow } from './CardRow';
import { themes, usePassPreferences } from './passPreferences';
import './pass.css';
import './cards.css';

type Props = {
  bills: PassBill[];
  now: number;
  until: number;
  top: ReactNode;
  undo?: ReactNode;
  preview?: boolean;
  device?: string;
  disabled?: boolean;
  recovery?: (bill: PassBill) => ReactNode;
  buzz: (bill: PassBill, target: Target, repeat: boolean) => void;
};

function StackedCheque({
  queue,
  bill,
  now,
  open,
  needsHelp,
}: {
  bill: PassBill;
  queue: PassQueue;
  now: number;
  open: () => void;
  needsHelp: boolean;
}) {
  const { takeaway, courses, remaining, completedAt } = courseView(bill, queue);
  const { label, tone } = timer(bill, now, useContext(Settings), queue);
  const event = activity(bill, now, queue);
  const next = courses.find((course) => course.outstanding.length);
  const title = (takeaway ? '#' : 'Table ') + bill.displayRef;
  const detail =
    takeaway || completedAt != null || next?.locked
      ? label
      : event.label + ' ' + age(event.at, now);
  const note = courses.some((course) => course.items.some((item) => item.printMessage));
  return (
    <button
      className={'slip' + (needsHelp ? ' needsHelp' : '')}
      onClick={open}
      aria-haspopup="dialog"
    >
      <span>
        <strong>{title}</strong>
        <span className="itemCount">{remaining ? itemLabel(remaining) : '✓ Done'}</span>
      </span>
      <span>
        {needsHelp ? (
          <em>Check pager</em>
        ) : (
          <>
            {takeaway ? bill.partyName || 'Collection' : null}
            {next?.key === 'unmapped' ? <em>Check category</em> : null}
            <b className={tone}>{detail}</b>
            {note ? <em>Note</em> : null}
          </>
        )}
        <i aria-hidden="true">›</i>
      </span>
    </button>
  );
}

function Overlay({
  children,
  close,
  drawer = false,
}: {
  children: ReactNode;
  close: () => void;
  drawer?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className={drawer ? 'recentDrawer' : 'chequeDrawer'}
      aria-label={drawer ? 'Recently buzzed' : 'Cheque details'}
      onCancel={close}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          close();
        }
      }}
    >
      <div>
        <div className="drawerHead">
          <h2>{drawer ? 'Recently buzzed' : 'Full cheque'}</h2>
          <button aria-label={drawer ? undefined : 'Close cheque ×'} onClick={close}>
            Close ×
          </button>
        </div>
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
  queue,
  now,
  until,
  buzz,
  disabled,
  recovery,
  compact,
  cards,
}: Omit<Props, 'top'> & { queue: PassQueue; compact: boolean; cards: boolean }) {
  const title = names[queue];
  const takeaway = queue === 'takeaway';
  const rail = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const dessertList = useRef<HTMLDivElement>(null);
  const [vertical, setVertical] = useState(false);
  const [scrollable, setScrollable] = useState(false);
  const [columns, setColumns] = useState(0);
  const [depth, setDepth] = useState(4);
  const [selected, select] = useState<{ id: string; calls: number }>();
  useLayoutEffect(() => {
    const node = rail.current!;
    const ruler = measure.current!;
    const resize = () => {
      // Follow the CSS breakpoint so narrow screens keep horizontal queues.
      const style = getComputedStyle(node);
      setVertical(style.flexDirection === 'column');
      const gap = parseFloat(style.columnGap) || 0;
      const width = ruler.getBoundingClientRect().width;
      if (node.clientHeight > 0) {
        setDepth(Math.max(2, Math.floor(node.clientHeight / 60)));
      }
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
  useLayoutEffect(() => {
    if (!vertical) {
      return;
    }
    const node = rail.current!;
    const measureOverflow = () => setScrollable(node.scrollHeight > node.clientHeight + 1);
    measureOverflow();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(measureOverflow);
    observer.observe(node);
    observer.observe(dessertList.current!);
    return () => observer.disconnect();
  }, [vertical]);
  const { full, stacks } = vertical
    ? { full: bills.length, stacks: 0 }
    : layout(bills.length, columns, depth);
  const overflow = bills.slice(full);
  const overlap = cards && overflow.length > 0;
  const expanded =
    selected &&
    bills.find((bill) => bill.billId === selected.id && callCount(bill) === selected.calls);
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
        queue={showAll ? undefined : queue}
        onOpen={showAll ? undefined : () => select({ id: bill.billId, calls: callCount(bill) })}
        compact={showAll ? false : compact}
        ringing={until > now}
        disabled={disabled || Boolean(prompt)}
        recovery={prompt}
        onCall={(target, repeat) => buzz(bill, target, repeat)}
      />
    );
  }
  return (
    <div
      className={'lane ' + queue + (takeaway ? ' takeout' : ' dine')}
      role="region"
      aria-label={title}
    >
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
        <b>{bills.filter((bill) => courseView(bill, queue).remaining > 0).length}</b>
        <i />
        {vertical && scrollable ? (
          <span>Scroll ↕</span>
        ) : overlap ? (
          <span>{columns < 4 ? 'Swipe · Tap to open' : 'Tap a cheque to bring it forward'}</span>
        ) : overflow.length ? (
          <span>{overflow.length} stacked · Tap to open</span>
        ) : null}
      </div>
      <div ref={rail} className={overlap ? 'tickets overlapping' : 'tickets'}>
        <div ref={measure} className="ticketMeasure" aria-hidden="true" />
        {!bills.length ? <span className="noWork">No {title.toLowerCase()} waiting</span> : null}
        {vertical ? (
          <div className="dessertList" ref={dessertList}>
            {bills.map((bill) => card(bill))}
          </div>
        ) : overlap ? (
          <CardRow
            queue={queue}
            compact={compact}
            bills={bills}
            now={now}
            renderCard={card}
            recovery={recovery}
          />
        ) : (
          <>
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
                      queue={queue}
                      key={bill.billId}
                      bill={bill}
                      now={now}
                      needsHelp={Boolean(recovery?.(bill))}
                      open={() => select({ id: bill.billId, calls: callCount(bill) })}
                    />
                  ))}
              </div>
            ))}
          </>
        )}
      </div>
      {expanded ? <Overlay close={() => select(undefined)}>{card(expanded, true)}</Overlay> : null}
    </div>
  );
}
function RunnerPanel({
  calls,
  now,
  children,
}: {
  calls: ReturnType<typeof runnerCalls>;
  now: number;
  children: ReactNode;
}) {
  const list = useRef<HTMLOListElement>(null);
  const newest = calls[0];
  useLayoutEffect(() => {
    if (list.current) {
      list.current.scrollTop = 0;
    }
  }, [newest?.at, newest?.bill.billId]);
  if (!newest) {
    return children;
  }
  return (
    <aside className="runnerPanel" aria-label="Runner calls">
      <h2>
        Runners <b>{calls.length}</b>
      </h2>
      <ol ref={list}>
        {calls.map(({ bill, at, target, title }) => {
          const takeaway = bill.serviceType === 'takeaway';
          const description = takeaway ? bill.partyName : title;
          const remaining = Math.min(runnerWindowMs, at + runnerWindowMs - now);
          const seconds = Math.ceil(remaining / 1000);
          const countdown = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
          return (
            <li key={bill.billId + ':' + at} className="runnerCall" data-course={target}>
              <span>{takeaway ? 'Takeaway' : 'Table'}</span>
              <strong>
                {takeaway ? '#' : ''}
                {bill.displayRef}
              </strong>
              {description ? <b>{description}</b> : null}
              <span className="runnerTime" aria-label={countdown + ' remaining'}>
                {countdown}
              </span>
              <i
                aria-hidden="true"
                style={{ transform: 'scaleX(' + remaining / runnerWindowMs + ')' }}
              />
            </li>
          );
        })}
      </ol>
      {children}
    </aside>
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
  const {
    layout: mode,
    compact,
    theme,
    change,
  } = usePassPreferences(props.device, Boolean(preview));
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
  const current = held ?? props;
  const history = recentBills(bills);
  const calls = runnerCalls(bills, now);
  const fresh = history.filter(({ at }) => now - at < runnerWindowMs);
  const lane = (queue: PassQueue) => {
    const orders = laneBills(bills, queue, now, (bill) => Boolean(current.recovery?.(bill)));
    if (queue === 'desserts' && !orders.length) {
      return null;
    }
    return (
      <Lane
        {...current}
        key={mode + queue}
        cards={mode === 'cards'}
        queue={queue}
        bills={orders}
        compact={compact}
      />
    );
  };
  const seconds = Math.max(0, Math.ceil((until - now) / 1000));
  const work = workload(bills, now);
  const metrics = [
    ['Eat-in cheques', work.kitchenCheques],
    ['Dishes left', work.dishes],
    ['Takeaways preparing', work.preparing.length],
    ['Ready / hot holding', work.ready.length],
  ];

  return (
    <main
      className="pass"
      data-theme={theme}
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
        <h1>{queues ? 'Queues' : 'Pass'}</h1>
        <time>{clock.format(now)}</time>
        <div className="passFeedback">
          {seconds ? <span role="status">Runners called · {seconds}s</span> : null}
          {undo}
        </div>
        <div className="counters">
          {metrics.map(([label, count]) => (
            <div key={label}>
              <b>{count}</b>
              {label}
            </div>
          ))}
        </div>
        {!queues ? (
          <>
            <label className="themeChoice">
              <svg
                aria-hidden="true"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <path d="M12 3a9 9 0 1 0 0 18c2.5 0 3-2 2-3.5-1-1.6 0-3.5 2-3.5h2c5 0 3.5-11-6-11Z" />
                <circle cx="7" cy="12" r="0.8" />
                <circle cx="10" cy="8" r="0.8" />
                <circle cx="15" cy="8" r="0.8" />
              </svg>
              <select
                aria-label="Pass theme"
                value={theme}
                onChange={(event) => {
                  const selected = themes.find((name) => name === event.target.value);
                  if (selected) {
                    change({ theme: selected });
                  }
                }}
              >
                {themes.map((name) => (
                  <option key={name} value={name}>
                    {name[0].toUpperCase() + name.slice(1)}
                  </option>
                ))}
              </select>
            </label>
            <div className="layoutChoice" role="group" aria-label="Cheque layout">
              {(['stacks', 'cards'] as const).map((option) => (
                <button
                  key={option}
                  aria-pressed={mode === option}
                  onClick={() => change({ layout: option })}
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="19"
                    height="19"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    {option === 'stacks' ? (
                      <path d="M3 4h8v16H3z M14 4h7v6h-7z M14 14h7v6h-7z" />
                    ) : (
                      <path d="M2 6h5v12H2z M7 3h10v18H7z M17 6h5v12h-5z" />
                    )}
                  </svg>
                  {option === 'stacks' ? 'Stacks' : 'Cards'}
                </button>
              ))}
            </div>
            <button
              className="compactToggle"
              aria-pressed={compact}
              onClick={() => change({ compact: !compact })}
            >
              {compact ? 'Full contents' : 'Compact'}
            </button>
          </>
        ) : null}
      </div>
      {queues ? (
        <QueuePreview work={work} now={now} />
      ) : (
        <>
          <div className="passBoard">
            <div className={mode === 'cards' ? 'lanes cardLayout' : 'lanes'}>
              <div role="region" aria-label="Eat in" className="eatQueues">
                {lane('starters')}
                {lane('mains')}
                {lane('desserts')}
              </div>
              {lane('takeaway')}
            </div>
            <RunnerPanel calls={calls} now={now}>
              <button
                aria-label="Recently buzzed"
                className={calls.length ? 'runnerHistory' : 'recentTab'}
                aria-haspopup="dialog"
                aria-expanded={recent}
                onClick={() => {
                  touch();
                  setRecent(true);
                }}
              >
                <Bell />
                <span>{calls.length ? 'History' : 'Recently buzzed'}</span>
              </button>
            </RunnerPanel>
          </div>
          {recent ? (
            <Overlay drawer close={() => setRecent(false)}>
              <div className="drawerList">
                {history.length === 0 ? <p className="empty">No calls for open cheques</p> : null}
                {history.map(({ bill, at, title }, index) => {
                  const prompt = current.recovery?.(bill);
                  return (
                    <div
                      key={bill.billId}
                      className={bill.serviceType === 'takeaway' ? 'lane takeout' : 'lane'}
                    >
                      {index === fresh.length ? <h3>Earlier · still open</h3> : null}
                      <div className="lastBuzz">
                        <b>{title}</b>
                        <span>{age(at, now)} ago</span>
                      </div>
                      <PassCard
                        bill={bill}
                        now={now}
                        compact={false}
                        ringing={until > now}
                        repeatOnly
                        recovery={prompt}
                        disabled={current.disabled || Boolean(prompt)}
                        onCall={(target, repeat) => {
                          if (repeat) {
                            current.buzz(bill, target, true);
                          }
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            </Overlay>
          ) : null}
        </>
      )}
    </main>
  );
}
