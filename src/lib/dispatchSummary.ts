import type {
  ActiveOrderCard,
  KitchenDisplayResponse,
  PrintCategorySummary,
} from '../types/kitchenDisplay';

export function activeFoodCall(order: ActiveOrderCard) {
  if (!order.dispatch) {
    return true;
  }
  const { remaining, remainingById, stamps } = order.dispatch;
  return (
    remaining > 0 &&
    !stamps.mains &&
    order.items.some((item) => item.course === 'mains' && remainingById[item.billItemId] > 0)
  );
}

function outstanding(order: ActiveOrderCard): ActiveOrderCard[] {
  const progress = order.dispatch;
  if (!progress) {
    return [order];
  }
  if (!progress.remaining) {
    return [];
  }
  const categories = new Map<string, PrintCategorySummary>();
  const items = order.items.flatMap((item) => {
    const quantity = progress.remainingById[item.billItemId];
    if (!Number.isFinite(quantity) || quantity <= 0) {
      return [];
    }
    const label = item.printCategoryLabel || item.printCategory || 'Uncategorised';
    const key = item.printCategoryId || label;
    const count = (categories.get(key)?.count ?? 0) + quantity;
    categories.set(key, { key, label, count });
    return [{ ...item, quantity }];
  });
  return [{ ...order, items, categorySummary: [...categories.values()] }];
}

export function dispatchSummary(data: KitchenDisplayResponse | null, now: number) {
  const raw = data?.activeOrders ?? { inHouse: [], takeaway: [], unassigned: [] };
  const enabled = [...raw.inHouse, ...raw.takeaway, ...raw.unassigned].some(
    (order) => order.dispatch
  );
  const unique = (orders: ActiveOrderCard[]) =>
    enabled ? Array.from(new Map(orders.map((order) => [order.billId, order])).values()) : orders;
  const inHouse = unique(raw.inHouse).flatMap(outstanding);
  const bags = unique(raw.takeaway);
  const ready = bags.filter((order) => order.dispatch?.completedAt != null);
  const preparing = bags.filter((order) => order.dispatch?.completedAt == null);
  const takeaway = preparing.flatMap(outstanding);
  const unassigned = raw.unassigned.flatMap(outstanding);
  const due = (order: ActiveOrderCard) => Date.parse(order.collectionAt ?? '') < now;
  const dishes = [...inHouse, ...takeaway, ...unassigned].reduce(
    (count, order) => count + order.items.reduce((total, item) => total + item.quantity, 0),
    0
  );
  return {
    enabled,
    inHouse,
    takeaway,
    unassigned,
    ready,
    preparing,
    dishes,
    kitchenOverdue: takeaway.filter(due).length,
    collectionOverdue: ready.filter(due).length,
  };
}
