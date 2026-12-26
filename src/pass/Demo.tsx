import { useEffect, useRef, useState } from 'react';
import {
  activeCalls,
  dispatch,
  inPass,
  names,
  project,
  type PassBill,
  type Target,
} from './dispatch';
import { demoBills } from './fixtures';
import { GroupAlert, FakePager } from './pager';
import { age } from './passTimers';
import { Bell, PassCard } from './PassCard';
import { workload } from './workload';
import { QueuePreview } from './QueuePreview';
import './pass.css';

type Undo = { before: PassBill; after: PassBill; expires: number };
const clock = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/London',
});

export default function Demo() {
  const [generation, setGeneration] = useState(0);
  return <DemoSession key={generation} reset={() => setGeneration(generation + 1)} />;
}

function DemoSession({ reset }: { reset: () => void }) {
  const offset = useRef(0);
  const readTime = () => Date.now() + offset.current;
  const [now, setNow] = useState(readTime);
  const [pager] = useState(() => new FakePager());
  const [alert] = useState(() => new GroupAlert(pager, readTime));
  const [bills, setBills] = useState(() => demoBills(now));
  const [undo, setUndo] = useState<Undo>();
  const [queues, setQueues] = useState(false);
  const [recent, setRecent] = useState(false);
  const [compact, setCompact] = useState(false);
  const interaction = useRef(Date.now());
  const busy = useRef(new Set<string>());
  const pointerDown = useRef(false);
  useEffect(() => {
    document.title = 'Pass demo · Nomi';
    const release = () => {
      pointerDown.current = false;
    };
    const interval = window.setInterval(() => {
      if (!pointerDown.current) {
        setNow(Date.now() + offset.current);
        if (Date.now() - interaction.current >= 30000) {
          setRecent(false);
        }
      }
    }, 500);
    window.addEventListener('blur', release);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    return () => {
      clearInterval(interval);
      window.removeEventListener('blur', release);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
    };
  }, []);
  const replace = (before: PassBill, after: PassBill) =>
    setBills((current) => current.map((bill) => (bill === before ? after : bill)));
  async function buzz(bill: PassBill, target: Target, repeat: boolean) {
    if (busy.current.has(bill.billId)) {
      return;
    }
    const at = readTime();
    const updated = dispatch(bill, target, repeat ? 'repeat' : 'send', at);
    if (updated === bill) {
      return;
    }
    busy.current.add(bill.billId);
    try {
      const result = await alert.request(crypto.randomUUID(), repeat);
      if (result !== 'accepted') {
        return;
      }
      replace(bill, updated);
      setNow(readTime());
      if (!repeat) {
        setUndo({ before: bill, after: updated, expires: at + 5000 });
      }
    } finally {
      busy.current.delete(bill.billId);
    }
  }
  const completed = bills
    .filter((bill) => project(bill).completedAt != null)
    .sort((a, b) => project(b).completedAt! - project(a).completedAt!);
  const main = bills.filter((bill) => inPass(bill, now));
  const calls = activeCalls(bills, now);
  const seconds = Math.max(0, Math.ceil((alert.until - now) / 1000));
  const work = workload(bills, now);
  const metrics = [
    ['Kitchen cheques', work.kitchenCheques],
    ['Dishes left', work.dishes],
    ['Takeaways', work.preparing.length],
    ['Ready / hot holding', work.ready.length],
  ];
  const touch = () => {
    interaction.current = Date.now();
  };
  const visible = recent ? completed : main;
  const twelve = bills.find((bill) => bill.displayRef === '12');
  return (
    <main
      className="pass"
      onPointerDown={() => {
        touch();
        pointerDown.current = true;
      }}
      onKeyDown={touch}
      onScrollCapture={touch}
    >
      <div className="demoBar">
        <b>DEMO · Simulated pager</b>
        <span>
          {pager.attempts.length} {pager.attempts.length === 1 ? 'signal' : 'signals'}
        </span>
        <button
          aria-pressed={queues}
          onClick={() => {
            setRecent(false);
            setQueues(!queues);
          }}
        >
          {queues ? 'Back to Pass' : 'Kitchen & FOH'}
        </button>
        <button
          onClick={() => {
            offset.current += 300000;
            setNow(readTime());
          }}
        >
          +5 min
        </button>
        {twelve ? (
          <button
            onClick={() => {
              replace(twelve, {
                ...twelve,
                items: [
                  ...twelve.items,
                  {
                    ...twelve.items[0],
                    quantity: 1,
                    name: 'Spring rolls',
                    billItemId: crypto.randomUUID(),
                    addedAt: new Date(readTime()).toISOString(),
                  },
                ],
              });
            }}
          >
            Add starter · 12
          </button>
        ) : null}
        {bills.some((b) => b.displayRef === '104') ? (
          <button
            onClick={() => setBills((prev) => prev.filter((bill) => bill.displayRef !== '104'))}
          >
            Pay #104
          </button>
        ) : null}
        <button onClick={reset}>Reset</button>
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
        {undo && now < undo.expires && bills.includes(undo.after) ? (
          <button
            onClick={() => {
              if (readTime() < undo.expires) {
                replace(undo.after, undo.before);
                setUndo(undefined);
              }
            }}
          >
            Undo · {undo.before.displayRef}
          </button>
        ) : null}
      </div>
      {queues ? (
        <QueuePreview work={work} now={now} />
      ) : (
        <>
          <div className="tickets">
            {visible.map((bill) => (
              <PassCard
                key={bill.billId}
                bill={bill}
                now={now}
                compact={compact}
                ringing={seconds > 0}
                onCall={(target, repeat) => void buzz(bill, target, repeat)}
              />
            ))}
          </div>
          {!visible.length ? (
            <p className="empty">
              {recent ? 'No completed cheques still open' : 'No outstanding food'}
            </p>
          ) : null}
        </>
      )}
    </main>
  );
}
