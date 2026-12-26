import { project, type PassBill } from './dispatch';

export function workload(bills: PassBill[], now: number) {
  const unique = [...new Map(bills.map((bill) => [bill.billId, bill])).values()];
  const records = unique.map((bill) => ({ bill, ...project(bill) }));
  const kitchen = records.filter((row) => row.remaining > 0);
  const byTime = (bill: PassBill) => (bill.collectionAt ? Date.parse(bill.collectionAt) : Infinity);
  const bags = records
    .filter((row) => row.takeaway)
    .sort((left, right) => byTime(left.bill) - byTime(right.bill));
  const preparing = bags.filter((row) => row.remaining > 0);
  const ready = bags.filter((row) => row.completedAt != null);
  return {
    kitchen,
    preparing,
    ready,
    kitchenCheques: kitchen.filter((row) => row.bill.serviceType === 'dine_in').length,
    dishes: kitchen.reduce((count, row) => count + row.remaining, 0),
    kitchenOverdue: preparing.filter((row) => byTime(row.bill) < now).length,
    collectionOverdue: ready.filter((row) => byTime(row.bill) < now).length,
  };
}
