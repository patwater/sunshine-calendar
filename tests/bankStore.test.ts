import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { newUUID } from "../src/shared/bank";
import { BankStore } from "../src/main/bankStore";
import type { BankTask } from "../src/shared/types";

function draft(title: string, minutes = 30): BankTask {
  const now = new Date().toISOString();
  return { schemaVersion: 1, id: newUUID(), title, minutes, calendarID: "local|x|y", calendarTitle: "Sunshine", account: "On this PC", notes: "", createdAt: now, updatedAt: now, revision: newUUID(), version: 0, state: "pending" };
}

describe("Event Bank folder", () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "bank-"));

  it("writes one file per revision in the Mac layout and merges across instances", () => {
    const a = new BankStore(folder);
    const task = draft("Write grant report", 90);
    a.saveTask(task);
    a.saveTask({ ...a.snapshot().tasks[0], title: "Write grant report v2" }, a.snapshot().tasks[0].revision);
    expect(fs.readdirSync(path.join(folder, "records"))).toHaveLength(2);
    const written = JSON.parse(fs.readFileSync(path.join(folder, "records", fs.readdirSync(path.join(folder, "records"))[0]), "utf8"));
    expect(typeof written.createdAt).toBe("number");

    // A second computer sees the latest revision.
    const b = new BankStore(folder);
    expect(b.snapshot().tasks.map((t) => t.title)).toEqual(["Write grant report v2"]);
  });

  it("rejects stale edits and hides scheduled tasks", () => {
    const store = new BankStore(folder);
    const [task] = store.snapshot().tasks;
    expect(() => store.saveTask({ ...task, title: "stale" }, newUUID())).toThrow(/changed on another computer/);
    store.markScheduled(task.id, new Date().toISOString(), "event-1");
    expect(store.snapshot().tasks).toHaveLength(0);
    expect(new BankStore(folder).snapshot().tasks).toHaveLength(0);
  });

  it("reorders within and across categories", () => {
    const store = new BankStore(fs.mkdtempSync(path.join(os.tmpdir(), "bank-")));
    for (const t of ["A", "B", "C"]) store.saveTask(draft(t));
    const ids = Object.fromEntries(store.snapshot().tasks.map((t) => [t.title, t.id]));
    store.reorderTask(ids.C, ids.A, null);
    expect(store.snapshot().tasks.map((t) => t.title)).toEqual(["C", "A", "B"]);
    const cat = { id: newUUID(), title: "Errands", position: -1, revision: newUUID(), version: 0, updatedAt: new Date().toISOString(), deleted: false };
    store.saveCategory(cat);
    store.reorderTask(ids.B, null, cat.id);
    expect(store.snapshot().tasks.map((t) => t.title)).toEqual(["B", "C", "A"]);
    store.removeCategory(cat.id);
    expect(store.snapshot().categories.map((c) => c.title)).toEqual(["Uncategorized"]);
  });

  it("undo restores a removed task under a new id instead of reviving the tombstone", () => {
    const store = new BankStore(fs.mkdtempSync(path.join(os.tmpdir(), "bank-")));
    store.saveTask(draft("Call plumber"));
    const [task] = store.snapshot().tasks;
    store.removeTask(task.id);
    const restored = store.restoreTask(task);
    expect(restored.id).not.toBe(task.id);
    expect(store.snapshot().tasks.map((t) => t.title)).toEqual(["Call plumber"]);
  });
});
