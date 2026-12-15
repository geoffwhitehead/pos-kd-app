import type { Summary } from './service';

export type PosLayout = {
  name: string;
  elements: { billReference?: number | null; posX: number; posY: number }[];
};

type Position = { gridRow: number; gridColumn: number };
type Floor = Summary['floors'][number];
type Arrangement = { lines: number; columns: number; positions: Map<string, Position> };

// POS stores row in posX and column in posY. Discard furniture and empty
// aisles, preserving gaps between tables in otherwise occupied rows/columns.
function arrange(floor: Floor, layouts: PosLayout[]): Arrangement | null {
  const refs = new Set(floor.rows.map((row) => row.ref));
  const candidates = layouts
    .map((layout) =>
      layout.elements.filter((el) => el.billReference != null && refs.has(String(el.billReference)))
    )
    .filter(
      (elements) =>
        elements.length === refs.size &&
        new Set(elements.map((el) => el.billReference)).size === refs.size
    );
  if (candidates.length !== 1) {
    return null;
  }
  const tables = candidates[0];
  const axis = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);
  const rows = axis(tables.map((el) => el.posX));
  const columns = axis(tables.map((el) => el.posY));
  if (
    columns.length > 6 ||
    new Set(tables.map((el) => el.posX + ',' + el.posY)).size !== tables.length
  ) {
    return null;
  }
  const positions = new Map(
    tables.map((el) => [
      String(el.billReference),
      {
        gridRow: rows.indexOf(el.posX) + 1,
        gridColumn: columns.indexOf(el.posY) + 1,
      },
    ])
  );
  return { positions, lines: rows.length, columns: columns.length };
}

export function floorLayout(summary: Summary, layouts?: PosLayout[]) {
  const columns = Math.max(4, Math.ceil(Math.sqrt(summary.tables.length * 0.63)));
  const plans = layouts?.length ? summary.floors.map((floor) => arrange(floor, layouts)) : [];
  const usable =
    plans.length > 0 &&
    plans.every((plan) => plan !== null) &&
    plans.reduce((count, plan) => count + (plan?.lines ?? 0), 0) <= 9;
  return summary.floors.map((floor, index) => {
    const plan = usable ? plans[index] : null;
    return {
      ...floor,
      columns: plan?.columns ?? columns,
      lines: plan?.lines ?? Math.ceil(floor.rows.length / columns),
      positions: plan?.positions,
    };
  });
}
