import { useEffect, useRef, useState } from 'react';
import { dispatch, type PassBill, type Target } from './dispatch';
import { demoBills } from './fixtures';
import { GroupAlert, FakePager } from './pager';
import { PassView } from './PassView';

type Undo = { before: PassBill; after: PassBill; expires: number };
export default function Demo() {
  const [rush, setRush] = useState(
    () => new URLSearchParams(location.search).get('service') !== 'quiet'
  );
  const [generation, setGeneration] = useState(0);
  return (
    <DemoSession
      key={generation}
      rush={rush}
      switchService={() => {
        setRush(!rush);
        setGeneration(generation + 1);
      }}
      reset={() => setGeneration(generation + 1)}
    />
  );
}

function DemoSession({
  reset,
  rush,
  switchService,
}: {
  reset: () => void;
  rush: boolean;
  switchService: () => void;
}) {
  const offset = useRef(0);
  const readTime = () => Date.now() + offset.current;
  const [now, setNow] = useState(readTime);
  const [pager] = useState(() => new FakePager());
  const [alert] = useState(() => new GroupAlert(pager, readTime));
  const [bills, setBills] = useState(() => demoBills(now, rush));
  const [undo, setUndo] = useState<Undo>();
  const busy = useRef(new Set<string>());

  useEffect(() => {
    document.title = 'Pass demo';

    const interval = window.setInterval(() => {
      setNow(readTime());
    }, 500);
    return () => {
      clearInterval(interval);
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

  function addCheque(course: 'starters' | 'desserts') {
    const addedAt = new Date(readTime()).toISOString();
    setBills((current) => {
      const displayRef = String(
        24 + current.filter((bill) => bill.billId.startsWith('extra-')).length
      );
      const billId = 'extra-' + displayRef;
      const cheque: PassBill = {
        billId,
        displayRef,
        serviceType: 'dine_in',
        partyName: null,
        tableCalls: [],
        calls: [],
        stamps: {},
        covered: {},
        items: [
          {
            billItemId: billId + '-0',
            course,
            printCategory: course,
            name: course === 'starters' ? 'Chicken satay' : 'Mango sticky rice',
            addedAt,
            quantity: 2,
            modifiers: [],
          },
        ],
      };
      return [...current, cheque];
    });
  }

  const twelve = bills.find((bill) => bill.displayRef === '12');
  return (
    <PassView
      preview
      bills={bills}
      now={now}
      until={alert.until}
      buzz={buzz}
      undo={
        undo && now < undo.expires && bills.includes(undo.after) ? (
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
        ) : null
      }
      top={
        <>
          <b>DEMO · Simulated pager</b>
          <span>
            {pager.attempts.length} {pager.attempts.length === 1 ? 'signal' : 'signals'}
          </span>
          <div role="group" aria-label="Demo service">
            <button aria-pressed={!rush} onClick={rush ? switchService : undefined}>
              Quiet
            </button>
            <button aria-pressed={rush} onClick={!rush ? switchService : undefined}>
              Busy service
            </button>
          </div>
          <button
            onClick={() => {
              offset.current += 300000;
              setNow(readTime());
            }}
          >
            +5 min
          </button>
          <button onClick={() => addCheque('starters')}>+ Starters</button>
          <button onClick={() => addCheque('desserts')}>+ Desserts</button>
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
        </>
      }
    />
  );
}
