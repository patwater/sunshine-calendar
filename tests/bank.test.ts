import { describe, expect, it } from "vitest";
import {
  UNCATEGORIZED_ID, decodeCategory, decodeTask, encodeTask, fromAppleDate, orderedCategories, orderedTasks,
  preferredTask, toAppleDate, taskFilename,
} from "../src/shared/bank";
import type { BankCategory, BankTask } from "../src/shared/types";

// A record shaped exactly like the macOS app's JSONEncoder output.
const swiftRecord = {
  account: "Google",
  calendarID: "6C2D1C0E-0000-4000-8000-000000000001",
  calendarTitle: "Deep work",
  createdAt: 786326400.5,
  id: "0f8e2c4a-1111-4222-8333-444455556666",
  minutes: 45,
  notes: "Outline the chapter",
  position: 3,
  revision: "AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE",
  schemaVersion: 1,
  state: "pending",
  title: "Write",
  updatedAt: 786326460,
  version: 2,
};

describe("Event Bank records", () => {
  it("converts Apple reference dates", () => {
    expect(fromAppleDate(0)).toBe("2001-01-01T00:00:00.000Z");
    expect(toAppleDate("2025-12-02T00:00:00.000Z")).toBe(786326400);
  });

  it("decodes a Mac record and round-trips it unchanged", () => {
    const task = decodeTask(swiftRecord);
    expect(task.id).toBe("0F8E2C4A-1111-4222-8333-444455556666");
    expect(task.createdAt).toBe("2025-12-02T00:00:00.500Z");
    const encoded = encodeTask(task);
    expect(encoded).toEqual({ ...swiftRecord, id: task.id });
    expect(taskFilename(task)).toBe("0F8E2C4A-1111-4222-8333-444455556666-AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE.json");
  });

  it("always writes every field Swift requires", () => {
    const encoded = encodeTask(decodeTask({ ...swiftRecord, notes: "" }));
    for (const key of ["schemaVersion", "id", "title", "minutes", "calendarID", "calendarTitle", "account", "notes", "createdAt", "updatedAt", "revision", "version", "state"]) {
      expect(encoded).toHaveProperty(key);
    }
  });

  it("rejects malformed records", () => {
    expect(() => decodeTask({ ...swiftRecord, state: "lost" })).toThrow();
    expect(() => decodeTask({ ...swiftRecord, id: "nope" })).toThrow();
  });

  it("lets terminal records beat stale pending edits", () => {
    const pending = decodeTask({ ...swiftRecord, version: 9 });
    const scheduled = decodeTask({ ...swiftRecord, version: 3, state: "scheduled" });
    expect(preferredTask(pending, scheduled).state).toBe("scheduled");
    const newer = decodeTask({ ...swiftRecord, version: 4 });
    expect(preferredTask(decodeTask(swiftRecord), newer).version).toBe(4);
  });

  it("orders tasks by category then position, with Uncategorized last", () => {
    const cat: BankCategory = decodeCategory({ id: "11111111-1111-4111-8111-111111111111", title: "Errands", position: -5, revision: "22222222-2222-4222-8222-222222222222", version: 1, updatedAt: 0, deleted: false });
    const categories = new Map([[cat.id, cat]]);
    const make = (id: string, position: number, categoryID?: string): BankTask => ({ ...decodeTask({ ...swiftRecord, id, position }), categoryID });
    const a = make("00000000-0000-4000-8000-00000000000A", 2);
    const b = make("00000000-0000-4000-8000-00000000000B", 1);
    const c = make("00000000-0000-4000-8000-00000000000C", 9, cat.id);
    const records = new Map([a, b, c].map((t) => [t.id, t]));
    expect(orderedTasks(records, categories).map((t) => t.id)).toEqual([c.id, b.id, a.id]);
    expect(orderedCategories(categories).map((x) => x.id)).toEqual([cat.id, UNCATEGORIZED_ID]);
  });
});
