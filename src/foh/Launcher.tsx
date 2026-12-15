import { useState } from 'react';

export const displays = {
  service: 'Booking diary',
  orders: 'Table service',
  performance: 'Service overview',
};

export type Display = keyof typeof displays;
const modes = Object.keys(displays) as Display[];

export function getDisplay(pathname: string) {
  const path = pathname.replace(/\/+$/, '');
  return modes.find((mode) => path === '/foh/' + mode) ?? (path === '/foh' ? 'launcher' : null);
}

type Monitor = { availLeft: number; availTop: number; availWidth: number; availHeight: number };

export function Launcher() {
  const [notice, setNotice] = useState('');
  const multi = window as Window & { getScreenDetails?: () => Promise<{ screens: Monitor[] }> };
  async function arrange() {
    try {
      const details = await multi.getScreenDetails?.();
      const monitors = [...(details?.screens ?? [])].sort(
        (left, right) => left.availLeft - right.availLeft || left.availTop - right.availTop
      );
      if (monitors.length < 2) {
        setNotice('Connect at least two extended displays or choose a board below.');
        return;
      }
      for (const [index, monitor] of monitors.slice(0, modes.length).entries()) {
        const mode = modes[index];
        const features = `popup,left=${monitor.availLeft},top=${monitor.availTop},width=${monitor.availWidth},height=${monitor.availHeight}`;
        if (!window.open('/foh/' + mode, 'nomi-' + mode, features)) {
          setNotice('Allow pop-ups for this site, or open each board separately.');
          return;
        }
      }
      setNotice('Double-click a board to enter full screen.');
    } catch {
      setNotice('Allow window management in Chrome or open each board separately.');
    }
  }

  return (
    <main className="foh launcher">
      <section>
        <div className="wordmark">nomi</div>
        <h1>Front of house</h1>
        <p>Open a board on each screen. Double-click a board to enter full screen.</p>
        <nav>
          {modes.map((mode, index) => (
            <a key={mode} href={'/foh/' + mode} target={'nomi-' + mode}>
              <span>0{index + 1}</span>
              <strong>{displays[mode]}</strong>
              <span>
                {
                  [
                    'Bookings, turns and calls',
                    'Dine-in and takeaway orders',
                    'Covers, order mix and feedback',
                  ][index]
                }
              </span>
            </a>
          ))}
        </nav>
        {multi.getScreenDetails ? <button onClick={arrange}>Arrange across displays</button> : null}
        <p role="status">{notice}</p>
      </section>
    </main>
  );
}
