// Lays out overlapping timed events within one day column.
// Events that overlap form a cluster; each event takes the first free column,
// then expands rightward across columns that stay free for its whole span.

export interface LayoutInput {
  id: string;
  start: number; // minutes from local midnight
  end: number;
}

export interface LayoutBox {
  id: string;
  start: number;
  end: number;
  /** Fractions of the column width. */
  left: number;
  width: number;
  column: number;
  columns: number;
}

/** Minimum visual height in minutes, so short events stay clickable. */
const MIN_SPAN = 15;

export function layoutDay(items: LayoutInput[]): LayoutBox[] {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end || (a.id < b.id ? -1 : 1));
  const result: LayoutBox[] = [];
  let cluster: Array<LayoutInput & { column: number; visualEnd: number }> = [];
  let clusterEnd = -Infinity;

  const flush = () => {
    if (cluster.length === 0) return;
    const columns = Math.max(...cluster.map((c) => c.column)) + 1;
    for (const item of cluster) {
      let span = 1;
      // Expand into following columns if no event there overlaps this one.
      for (let next = item.column + 1; next < columns; next++) {
        const blocked = cluster.some((o) => o.column === next && o.start < item.visualEnd && o.visualEnd > item.start);
        if (blocked) break;
        span++;
      }
      result.push({ id: item.id, start: item.start, end: item.end, column: item.column, columns, left: item.column / columns, width: span / columns });
    }
    cluster = [];
  };

  for (const item of sorted) {
    const visualEnd = Math.max(item.end, item.start + MIN_SPAN);
    if (item.start >= clusterEnd) {
      flush();
      clusterEnd = -Infinity;
    }
    const columnEnds: number[] = [];
    for (const placed of cluster) columnEnds[placed.column] = Math.max(columnEnds[placed.column] ?? -Infinity, placed.visualEnd);
    let column = 0;
    while (columnEnds[column] !== undefined && columnEnds[column] > item.start) column++;
    cluster.push({ ...item, column, visualEnd });
    clusterEnd = Math.max(clusterEnd, visualEnd);
  }
  flush();
  return result;
}

export interface AllDayInput {
  id: string;
  /** Inclusive first and last day index within the visible range. */
  first: number;
  last: number;
}

/** Assigns all-day bars to rows so overlapping spans never share a row. */
export function layoutAllDay(items: AllDayInput[]): Map<string, number> {
  const rows: number[] = []; // last occupied day index per row
  const result = new Map<string, number>();
  const sorted = [...items].sort((a, b) => a.first - b.first || b.last - b.first - (a.last - a.first));
  for (const item of sorted) {
    let row = 0;
    while (rows[row] !== undefined && rows[row] >= item.first) row++;
    rows[row] = item.last;
    result.set(item.id, row);
  }
  return result;
}
