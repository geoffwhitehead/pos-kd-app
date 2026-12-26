import { useEffect, useMemo, useRef, useState } from 'react';
import { postDispatch } from '../api/dispatch';
import type { AuthSession } from '../types/auth';
import type { DispatchProgress, KitchenDisplayResponse } from '../types/kitchenDisplay';
import { WebSerialPager, type PagerPort } from './webSerialPager';
import { withPassJournal } from './passJournal';
import { DispatchQueue, type QueueEntry } from './dispatchQueue';
import { GroupAlert } from './pager';
import { passBill } from './boardProgress';
import { PassView } from './PassView';
import { names, type PassBill } from './dispatch';

type Props = { data: KitchenDisplayResponse | null; session: AuthSession; error: string | null };
type Controller = { queue: DispatchQueue; alerts: GroupAlert };
type Serial = { requestPort(): Promise<PagerPort> };

export function PassScreen({ data, session, error }: Props) {
  const pairing = session.refreshToken.split('.')[1];
  const [now, setNow] = useState(Date.now);
  const [controller, setController] = useState<Controller>();
  const [entries, setEntries] = useState<QueueEntry[]>([]);
  const [receipts, setReceipts] = useState(new Map<string, DispatchProgress>());
  const [undo, setUndo] = useState<QueueEntry>();
  const [notice, setNotice] = useState('');
  const [stop, setStop] = useState('');
  const [status, setStatus] = useState('Pager disconnected');
  const [connecting, setConnecting] = useState(false);
  const pager = useRef<WebSerialPager | null>(null);
  const active = useRef(false);
  const [generation, wake] = useState(0);
  const orders = useMemo(
    () =>
      data
        ? Array.from(
            new Map(
              [...data.activeOrders.inHouse, ...data.activeOrders.takeaway].map((order) => [
                order.billId,
                order,
              ])
            ).values()
          )
        : [],
    [data]
  );
  const unavailable = orders.some((order) => !order.dispatch);
  const locked = !!stop || unavailable;
  const serial = (navigator as Navigator & { serial?: Serial }).serial;
  useEffect(() => {
    if (locked) {
      setStatus('Pager disconnected');
      setController(undefined);
      return;
    }
    let cancelled = false;
    let release: () => void;
    const done = new Promise<void>((resolve) => {
      release = resolve;
    });
    const init = window.setTimeout(() => {
      void withPassJournal(pairing, async (journal) => {
        if (cancelled) {
          return;
        }
        active.current = true;
        const alerts = new GroupAlert({
          async callGroup(id) {
            const current = pager.current;
            if (!active.current || !current) {
              return 'failed';
            }
            const result = await current.callGroup(id);
            if (result === 'unknown') {
              pager.current = null;
              setStatus('Reconnect pager');
              await current.close();
            }
            return result;
          },
        });
        const queue = new DispatchQueue(journal, alerts);
        const saved = await queue.entries();
        if (cancelled) {
          return;
        }
        setEntries(saved);
        setController({ queue, alerts });
        await done;
        await pager.current?.close();
        pager.current = null;
      })
        .then((owned) => {
          if (!cancelled && !owned) {
            setStop('Pass is open in another tab');
          }
        })
        .catch(() => setStop('Pass storage unavailable. Use the keypad.'));
    }, 0);
    const tick = window.setInterval(() => setNow(Date.now()), 500);
    return () => {
      active.current = false;
      cancelled = true;
      clearInterval(tick);
      clearTimeout(init);
      release();
    };
  }, [pairing, locked]);

  async function connect() {
    if (!serial || !active.current || connecting) {
      return;
    }
    setConnecting(true);
    try {
      const port = await serial.requestPort();
      if (!active.current) {
        return;
      }
      const next = await WebSerialPager.connect(port);
      if (!active.current) {
        await next.close();
        return;
      }
      pager.current = next;
      setStatus('Pager connected');
    } catch {
      setStatus('Connection failed · use keypad');
    } finally {
      setConnecting(false);
    }
  }

  useEffect(() => {
    if (!controller || !data || error || locked) {
      return;
    }
    const { queue } = controller;
    async function sync() {
      const results = await queue.sync(orders, async (command) => {
        if (!active.current) {
          throw new Error('Pass stopped');
        }
        return postDispatch(session, command);
      });
      if (!active.current) {
        return;
      }
      if (!results.length && orders.length && !orders.some((order) => order.dispatch?.revision)) {
        return;
      }
      const pending = await queue.entries();
      setReceipts((previous) => {
        const next = new Map<string, DispatchProgress>();
        for (const order of orders) {
          const earlier = previous.get(order.billId);
          if (earlier && earlier.revision > order.dispatch!.revision) {
            next.set(order.billId, earlier);
          }
        }
        for (const result of results) {
          if (result.ok) {
            next.set(result.command.billId, result.dispatch);
          }
        }
        return next;
      });
      for (const result of results) {
        if (result.ok) {
          continue;
        }
        if ([401, 403, 404].includes(result.status)) {
          setStop('Pass authorisation ended. Use the keypad.');
        } else if ([400, 409].includes(result.status)) {
          setNotice('Check ' + result.command.displayRef + ' · order changed');
          setUndo(undefined);
        }
      }
      setEntries(pending);
    }
    void sync().catch(() => setStop('Cannot read queued calls. Use the keypad.'));
  }, [controller, data, orders, generation, error, session, locked]);

  async function act(operation: () => Promise<QueueEntry | null>) {
    if (!active.current || !controller || locked) {
      return;
    }
    try {
      const entry = await operation();
      const saved = await controller.queue.entries();
      if (!active.current) {
        return;
      }
      setNow(Date.now());
      setEntries(saved);
      if (entry?.phase === 'ready') {
        setUndo(entry.command.action === 'send' ? entry : undefined);
        wake((n) => n + 1);
      }
    } catch {
      setStop('Check pager and storage before continuing. Use the keypad.');
    }
  }

  if (locked || !controller || !data) {
    return (
      <main className="pass">
        <p className="empty">
          {stop || (unavailable ? 'Dispatch disabled. Use the keypad.' : error || 'Opening Pass…')}
        </p>
      </main>
    );
  }
  const { queue, alerts } = controller;
  const bills = orders.flatMap((order) => {
    const dispatch = receipts.get(order.billId);
    const bill = passBill(
      order,
      entries,
      dispatch ? { billId: order.billId, dispatch } : undefined
    );
    return bill ? [bill] : [];
  });
  const pending = entries.filter((entry) => entry.phase === 'ready').length;
  const reversible =
    undo &&
    now < Date.parse(undo.command.occurredAt) + 5000 &&
    bills.some((bill) => bill.billId === undo.command.billId);
  function recovery(bill: PassBill) {
    const entry = entries.find(
      (row) => row.command.billId === bill.billId && row.phase !== 'ready'
    );
    if (!entry) {
      return null;
    }
    const resolve = (choice: 'retry' | 'manual' | 'discard') =>
      act(() => queue.resolve(bill, entry.command.requestId, choice));
    return (
      <div className="recovery">
        <strong>
          {entry.phase === 'check' ? 'Check pager' : 'No signal'} · {names[entry.command.target]}
        </strong>
        <button disabled={!pager.current} onClick={() => void resolve('retry')}>
          Retry
        </button>
        <button onClick={() => void resolve('manual')}>Record manual call</button>
        <button onClick={() => void resolve('discard')}>Cancel</button>
      </div>
    );
  }
  return (
    <PassView
      device={pairing}
      bills={bills}
      now={now}
      until={alerts.until}
      recovery={recovery}
      buzz={(bill, target, repeat) => void act(() => queue.tap(bill, target, repeat))}
      undo={
        reversible ? (
          <button
            onClick={() => {
              setUndo(undefined);
              void act(() => queue.undo(undo));
            }}
          >
            Undo · {undo.command.displayRef}
          </button>
        ) : null
      }
      top={
        <>
          <b>{status}</b>
          {!pager.current && serial ? (
            <button disabled={connecting} onClick={() => void connect()}>
              {connecting ? 'Connecting…' : 'Connect pager'}
            </button>
          ) : null}
          {!pager.current ? <span>Use keypad, then record a manual call</span> : null}
          {error || data.liveOrdersStatus === 'stale' ? (
            <b role="alert">Check till · delayed orders</b>
          ) : null}
          {pending ? <b>Sync pending · {pending}</b> : null}
          {notice ? <button onClick={() => setNotice('')}>{notice} ×</button> : null}
        </>
      }
    />
  );
}
