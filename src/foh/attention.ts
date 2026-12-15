import { minute, type Summary } from './service';
import { orderTimers, type Thresholds } from './timers';
import { seatingMinutes } from './changes';

export function attention(
  summary: Summary,
  now: number,
  limits: Thresholds,
  hadCheque: Set<string>
) {
  const groups = { Food: [], Drinks: [], Call: [], Turn: [] } as Record<
    'Food' | 'Drinks' | 'Call' | 'Turn',
    { ref: string; mins: number; urgent: boolean; label: string }[]
  >;
  const active = new Set<string>();
  const flagged = new Set<string>();
  for (const row of summary.tables) {
    const { order, joinedOrder, ref } = row;
    if (!row.occupied) {
      continue;
    }
    active.add(ref);
    const add = (group: keyof typeof groups, mins: number, urgent: boolean, label: string) => {
      groups[group].push({ ref, mins, urgent, label });
      flagged.add(ref);
    };
    if (row.conflict || order?.delayed || joinedOrder?.delayed) {
      flagged.add(ref);
      continue;
    }
    if (row.requiresTable || row.deadline <= now + 15 * minute) {
      const mins = Math.ceil((row.actionAt - now) / minute);
      add(
        'Turn',
        mins,
        row.requiresTable && (row.tight || mins <= 5),
        row.requiresTable ? 'Next' : 'End'
      );
    }
    if (!order && joinedOrder) {
      continue;
    }
    const seated = seatingMinutes(row, now);
    if (!order && row.seated && hadCheque.has(row.seated.id)) {
      continue;
    }
    if (!order && seated !== null && seated >= 5 && seated < 20) {
      add('Drinks', seated, false, 'No bill');
    }
    if (!order) {
      continue;
    }
    if (!order.firstDrinkAt && order.foodOrderedAt) {
      const age = seated ?? Math.floor((now - Date.parse(order.createdAt)) / minute);
      if (age >= 5) {
        add('Drinks', age, false, 'None');
      }
    }
    for (const timer of orderTimers(order, now, limits)) {
      if (!timer.complete && timer.tone !== 'mint') {
        add(
          timer.label,
          timer.minutes,
          timer.tone === 'red',
          timer.label === 'Drinks' ? 'Last' : ''
        );
      }
    }
  }
  for (const [key, items] of Object.entries(groups)) {
    items.sort(
      (a, b) =>
        Number(b.urgent) - Number(a.urgent) || (key === 'Turn' ? a.mins - b.mins : b.mins - a.mins)
    );
  }
  return {
    groups,
    flagged: flagged.size,
    active: active.size,
  };
}
