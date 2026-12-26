import { activeFoodCall } from '../lib/dispatchSummary';
import type { ActiveOrderCard } from '../types/kitchenDisplay';
import { minute } from './service';

export const defaultThresholds = { food: 15, call: 30, drinks: 45 };
type TimerLabel = 'Food' | 'Call' | 'Drinks';
export type Thresholds = typeof defaultThresholds;

export function orderTimers(
  order: ActiveOrderCard,
  now: number,
  limits: Thresholds = defaultThresholds
) {
  const timers: { label: TimerLabel; minutes: number; tone: string; complete: boolean }[] = [];
  function add(
    label: TimerLabel,
    from: string | undefined,
    to: string | undefined,
    threshold: number
  ) {
    if (!from) {
      return;
    }
    const minutes = Math.floor(((to ? Date.parse(to) : now) - Date.parse(from)) / minute);
    if (!Number.isFinite(minutes) || minutes < 0) {
      return;
    }
    const tone =
      minutes >= threshold ? 'red' : minutes >= Math.ceil((threshold * 2) / 3) ? 'gold' : 'mint';
    timers.push({ label, minutes, tone, complete: Boolean(to) });
  }
  const sent = order.dispatch?.completedAt != null;
  if (!sent && (order.foodOrderedAt || order.status === 'active')) {
    add('Food', order.firstDrinkAt, order.foodOrderedAt ?? undefined, limits.food);
  }
  if (order.hasStarters && order.foodOrderedAt && activeFoodCall(order)) {
    const call = order.tableCalls.find(
      (event) => Date.parse(event.calledAt) >= Date.parse(order.foodOrderedAt!)
    );
    add('Call', order.foodOrderedAt, call?.calledAt, limits.call);
  }
  add('Drinks', order.lastDrinkAt, undefined, limits.drinks);
  return timers;
}
