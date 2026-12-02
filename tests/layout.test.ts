import { describe, expect, it } from "vitest";
import { layoutAllDay, layoutDay } from "../src/shared/layout";

describe("day layout", () => {
  it("gives non-overlapping events the full width", () => {
    const boxes = layoutDay([{ id: "a", start: 60, end: 120 }, { id: "b", start: 120, end: 180 }]);
    expect(boxes.every((b) => b.width === 1 && b.left === 0)).toBe(true);
  });

  it("splits overlapping events into columns and expands where free", () => {
    const boxes = layoutDay([
      { id: "a", start: 60, end: 240 },
      { id: "b", start: 90, end: 120 },
      { id: "c", start: 90, end: 120 },
      { id: "d", start: 150, end: 200 },
    ]);
    const byId = Object.fromEntries(boxes.map((b) => [b.id, b]));
    expect(byId.a.columns).toBe(3);
    expect(byId.b.left).toBeCloseTo(1 / 3);
    expect(byId.c.left).toBeCloseTo(2 / 3);
    // d reuses column 1 and expands into the free column 2.
    expect(byId.d.left).toBeCloseTo(1 / 3);
    expect(byId.d.width).toBeCloseTo(2 / 3);
  });

  it("stacks overlapping all-day bars into rows", () => {
    const rows = layoutAllDay([{ id: "a", first: 0, last: 2 }, { id: "b", first: 1, last: 1 }, { id: "c", first: 3, last: 4 }]);
    expect(rows.get("a")).toBe(0);
    expect(rows.get("b")).toBe(1);
    expect(rows.get("c")).toBe(0);
  });
});
