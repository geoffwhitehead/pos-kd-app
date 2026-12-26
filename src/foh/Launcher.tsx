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

export function Launcher({
  demo = false,
  passEnabled = false,
}: { demo?: boolean; passEnabled?: boolean } = {}) {
  const root = demo ? '/foh/demo/' : '/foh/';
  const prefix = demo ? 'nomi-demo-' : 'nomi-';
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
        if (!window.open(root + mode, prefix + mode, features)) {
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
        <h1>{demo ? 'Saturday service · Demo' : 'Front of house'}</h1>
        <p>Open a board on each screen. Double-click a board to enter full screen.</p>
        <nav>
          {modes.map((mode, index) => (
            <a key={mode} href={root + mode} target={prefix + mode}>
              <span>0{index + 1}</span>
              <strong>{displays[mode]}</strong>
              <span>
                {
                  [
                    'Bookings, turns and calls',
                    'Dine-in and takeaway orders',
                    'Open cheques and Google reviews',
                  ][index]
                }
              </span>
            </a>
          ))}
          {passEnabled && !demo ? (
            <a href="/pass" target="nomi-pass">
              <span>04</span>
              <strong>Kitchen pass</strong>
              <span>Call runners for food</span>
            </a>
          ) : null}
        </nav>
        {multi.getScreenDetails ? <button onClick={arrange}>Arrange across displays</button> : null}
        <p>
          <a href={demo ? '/foh' : '/foh/demo'}>
            {demo ? 'Back to live displays' : 'Preview a busy Saturday'}
          </a>
        </p>
        <p role="status">{notice}</p>
      </section>
    </main>
  );
}
