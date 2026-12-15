import { useEffect, useEffectEvent, useState } from 'react';
import { getLatestAuthSession } from '../lib/authStorage';
import { useAuth } from '../context/AuthContext';
import { buildApiUrl, getApiBaseUrl } from '../config/api';

type Reviews =
  | {
      status: 'ok';
      averageRating: number | null;
      total: number;
      reviews: { author: string | null; rating: number; text: string }[];
    }
  | { status: 'disabled' };
type Collection = {
  status: 'recommended' | 'no_capacity';
  recommendedAt: string | null;
  generatedAt: string;
};
type TeamTotals = {
  cheques: number;
  covers: number;
  drinks: number;
  cocktails: number;
  desserts: number;
  drinksPerCover: number | null;
  dessertsPerCover: number | null;
  firstOrder: number | null;
};
type Feeds = {
  'table-plans': { data: { layouts: import('./floorLayout').PosLayout[] } };
  performance: { today: TeamTotals | null; previous: TeamTotals | null };
  reviews: Reviews;
  'collection-recommendation': Collection;
};

export function useDisplayFeed<FeedName extends keyof Feeds>(feed: FeedName, enabled = true) {
  const { session } = useAuth();
  const [value, setValue] = useState<Feeds[FeedName] | null>(null);
  const pairing = session?.refreshToken.split('.')[1] ?? session?.refreshToken;
  const currentSession = useEffectEvent(() => (session ? getLatestAuthSession(session) : null));

  useEffect(() => {
    if (!pairing || !enabled) {
      return;
    }
    setValue(null);
    const estimate = feed === 'collection-recommendation';
    let stopped = false;
    let timer: number;
    async function request() {
      const current = currentSession();
      if (!current) {
        return;
      }
      try {
        const response = await fetch(
          buildApiUrl(
            getApiBaseUrl(),
            feed === 'table-plans' ? '/api/table-plans' : '/api/kd/' + feed
          ),
          {
            method: estimate ? 'POST' : 'GET',
            headers: {
              Authorization: 'Bearer ' + current.accessToken,
              'X-Kitchen-Request': '1',
              ...(estimate ? { 'Content-Type': 'application/json' } : {}),
            },
            body: estimate
              ? JSON.stringify({
                  billId: 'foh-display-estimate',
                  order: { starters: 2, mains: 2, other: 0 },
                })
              : undefined,
            signal: AbortSignal.timeout(15000),
          }
        );
        const result = response.ok ? await response.json() : null;
        if (!stopped && (feed !== 'table-plans' || result?.data?.layouts)) {
          setValue(result);
        }
      } catch {
        if (!stopped && feed !== 'table-plans') {
          setValue(null);
        }
      } finally {
        if (!stopped) {
          timer = window.setTimeout(request, feed === 'reviews' ? 900000 : 60000);
        }
      }
    }
    void request();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [feed, pairing, enabled]);
  return enabled ? value : null;
}
