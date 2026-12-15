import { createContext, useEffect, useEffectEvent, useState } from 'react';
import { buildApiUrl, getApiBaseUrl } from '../config/api';
import { getLatestAuthSession } from '../lib/authStorage';
import { formatServiceClockTime } from '../lib/time';
import type { AuthSession } from '../types/auth';
import type { Display } from './Launcher';
import { defaultThresholds } from './timers';

export const defaults = {
  ...defaultThresholds,
  start: '10:00',
  end: '23:00',
  dimAt: '22:00',
  brightAt: '09:00',
  dim: 100,
  scale: 100,
  theme: 'dark',
  adaptive: false,
  reviewDays: 3,
  useTablePlan: false,
};
export const Settings = createContext(defaults);
export type Mode = Display | 'kitchen';

export function inWindow(now: Date, start: string, end: string) {
  const time = formatServiceClockTime(now);
  return start === end || (start < end ? time >= start && time < end : time >= start || time < end);
}

export function useManagedScreen(session: AuthSession | null, slot: Mode | 'launcher') {
  const [config, setConfig] = useState<{ view: Mode; settings: typeof defaults } | null>(null);
  const pairing = session?.refreshToken.split('.')[1];
  const view = config?.view ?? slot;
  const [update, setUpdate] = useState<string | null>(null);
  const current = useEffectEvent(() => ({
    auth: session ? getLatestAuthSession(session) : null,
    view,
    update,
  }));
  useEffect(() => {
    setConfig(null);
    if (!pairing || slot === 'launcher') {
      return;
    }
    let closed = false;
    let timer: number;
    let revision: number | undefined;
    async function report() {
      const { auth, view, update } = current();
      if (!auth) {
        return;
      }
      try {
        const response = await fetch(buildApiUrl(getApiBaseUrl(), '/api/kd/screen'), {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + auth.accessToken,
            'X-Kitchen-Request': '1',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            slot,
            view,
            lastUpdate: update ? Date.parse(update) : null,
            version: import.meta.url.split('/').pop()?.split('?')[0],
          }),
          signal: AbortSignal.timeout(10000),
        });
        if (response.ok) {
          const result = await response.json();
          if (closed) {
            return;
          }
          if (revision !== undefined && result.reload > revision) {
            window.location.reload();
            return;
          }
          revision = result.reload;
          setConfig({ view: result.view, settings: { ...defaults, ...result.settings } });
        }
      } catch {
        // Management outages must not stop service or discard the last settings.
      } finally {
        if (!closed) {
          timer = window.setTimeout(report, 20000);
        }
      }
    }
    void report();
    return () => {
      closed = true;
      window.clearTimeout(timer);
    };
  }, [pairing, slot]);
  const settings = config?.settings ?? defaults;
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const dim = inWindow(new Date(), settings.dimAt, settings.brightAt) ? settings.dim : 100;
      root.style.filter = dim === 100 ? '' : 'brightness(' + dim + '%)';
      root.dataset.displayTheme = settings.theme;
      root.style.setProperty('--display-scale', String(settings.scale / 100));
    };
    apply();
    const timer = window.setInterval(apply, 30000);
    return () => {
      window.clearInterval(timer);
      root.style.filter = '';
      delete root.dataset.displayTheme;
      root.style.removeProperty('--display-scale');
    };
  }, [settings]);
  return { view, settings, setUpdate };
}

export function serviceActive(
  data: import('../types/kitchenDisplay').KitchenDisplayResponse | null,
  now: number
) {
  return Boolean(
    data &&
    (data.activeOrders.inHouse.length ||
      data.activeOrders.takeaway.length ||
      data.tables.some(
        (row) =>
          row.liveOverlay ||
          row.bookings.some(
            (booking) =>
              booking.seated ||
              (Date.parse(booking.startsAt) < now + 3600000 && Date.parse(booking.endsAt) > now)
          )
      ))
  );
}
