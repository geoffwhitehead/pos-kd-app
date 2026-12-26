import { refreshSession } from '../api/refreshSession';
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
export type Mode = Display | 'kitchen' | 'pass';

export function inWindow(now: Date, start: string, end: string) {
  const time = formatServiceClockTime(now);
  return start === end || (start < end ? time >= start && time < end : time >= start || time < end);
}

export function useManagedScreen(session: AuthSession | null, slot: Mode | 'launcher') {
  const [config, setConfig] = useState<{
    pairing: string;
    view: Mode | 'launcher';
    passEnabled: boolean;
    settings: typeof defaults;
  } | null>(null);
  const pairing = session?.refreshToken.split('.')[1];
  const managed = config && config.pairing === pairing ? config : null;
  const view = managed?.view ?? slot;
  const [update, setUpdate] = useState<string | null>(null);
  const current = useEffectEvent(() => ({
    auth: session ? getLatestAuthSession(session) : null,
    view,
    update,
  }));
  useEffect(() => {
    setConfig(null);
    if (!pairing) {
      return;
    }
    let closed = false;
    let timer: number;
    let revision: number | undefined;
    async function report() {
      const { auth, view, update } = current();
      if (!auth || !pairing) {
        return;
      }
      try {
        const heartbeat = (token: string) =>
          fetch(buildApiUrl(getApiBaseUrl(), '/api/kd/screen'), {
            method: 'POST',
            headers: {
              Authorization: 'Bearer ' + token,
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
        let response = await heartbeat(auth.accessToken);
        if (response.status === 401 && (slot === 'pass' || slot === 'launcher') && !closed) {
          setConfig(null);
          const renewed = await refreshSession(auth);
          if (closed) {
            return;
          }
          response = await heartbeat(renewed.accessToken);
        }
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
          const passEnabled = result.passEnabled === true;
          const next = slot === 'launcher' ? 'launcher' : result.view;
          setConfig({
            pairing,
            passEnabled,
            view: next === 'pass' && !passEnabled ? slot : next,
            settings: { ...defaults, ...result.settings },
          });
        } else if (!closed && [401, 403, 404, 503].includes(response.status)) {
          setConfig((previous) => (previous?.passEnabled ? null : previous));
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
  const settings = managed?.settings ?? defaults;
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
  return { view, settings, setUpdate, passEnabled: managed?.passEnabled === true };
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
