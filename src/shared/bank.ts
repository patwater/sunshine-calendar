// Event Bank records and merge rules, ported from the macOS app's EventBankStore.
//
// Each revision is a separate JSON file named `<id>-<revision>.json` inside
// `records/` (tasks) or `category-records/` (categories). Records are never
// overwritten, so independent edits from different computers merge, and
// terminal (scheduled/removed) records beat stale offline edits.
//
// The on-disk encoding matches Swift's default JSONEncoder: dates are seconds
// since 2001-01-01T00:00:00Z ("reference date") and UUIDs are uppercase strings.
// Every non-optional field is always written, because Swift's synthesized
// decoder requires them even when the Swift property has a default value.

import type { BankCategory, BankSnapshot, BankTask } from "./types";

export const UNCATEGORIZED_ID = "00000000-0000-0000-0000-000000000001";
export const MAX_TASK_MINUTES = 10080;

/** Seconds between the Unix epoch and Apple's reference date (2001-01-01Z). */
const APPLE_EPOCH_OFFSET = 978_307_200;

export function toAppleDate(iso: string): number {
  return Date.parse(iso) / 1000 - APPLE_EPOCH_OFFSET;
}

export function fromAppleDate(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) return new Date((value + APPLE_EPOCH_OFFSET) * 1000).toISOString();
  // Tolerate ISO strings written by other tools.
  if (typeof value === "string" && !Number.isNaN(Date.parse(value))) return new Date(value).toISOString();
  throw new Error("Invalid date");
}

export function newUUID(): string {
  return crypto.randomUUID().toUpperCase();
}

function uuid(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error("Invalid UUID");
  }
  return value.toUpperCase();
}

function str(value: unknown, fallback?: string): string {
  if (typeof value === "string") return value;
  if (fallback !== undefined) return fallback;
  throw new Error("Expected a string");
}

function num(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  throw new Error("Expected a number");
}

export function isValidTask(task: BankTask): boolean {
  return task.schemaVersion === 1 && task.title.trim().length > 0 && Number.isInteger(task.minutes) &&
    task.minutes >= 1 && task.minutes <= MAX_TASK_MINUTES;
}

export function isValidCategory(category: BankCategory): boolean {
  return category.title.trim().length > 0 && Number.isFinite(category.position);
}

export function decodeTask(json: unknown): BankTask {
  const o = json as Record<string, unknown>;
  const state = str(o.state);
  if (state !== "pending" && state !== "scheduled" && state !== "removed") throw new Error("Invalid state");
  const task: BankTask = {
    schemaVersion: num(o.schemaVersion) as 1,
    id: uuid(o.id),
    title: str(o.title),
    minutes: num(o.minutes),
    calendarID: str(o.calendarID),
    calendarTitle: str(o.calendarTitle),
    account: str(o.account),
    notes: str(o.notes, ""),
    createdAt: fromAppleDate(o.createdAt),
    updatedAt: fromAppleDate(o.updatedAt),
    revision: uuid(o.revision),
    version: num(o.version),
    state,
  };
  if (typeof o.url === "string") task.url = o.url;
  if (typeof o.position === "number") task.position = o.position;
  if (o.categoryID != null) task.categoryID = uuid(o.categoryID);
  if (o.scheduledStart != null) task.scheduledStart = fromAppleDate(o.scheduledStart);
  if (typeof o.scheduledEventID === "string") task.scheduledEventID = o.scheduledEventID;
  return task;
}

export function encodeTask(task: BankTask): Record<string, unknown> {
  const o: Record<string, unknown> = {
    account: task.account,
    calendarID: task.calendarID,
    calendarTitle: task.calendarTitle,
    createdAt: toAppleDate(task.createdAt),
    id: task.id.toUpperCase(),
    minutes: task.minutes,
    notes: task.notes,
    revision: task.revision.toUpperCase(),
    schemaVersion: 1,
    state: task.state,
    title: task.title,
    updatedAt: toAppleDate(task.updatedAt),
    version: task.version,
  };
  if (task.url) o.url = task.url;
  if (task.position !== undefined) o.position = task.position;
  if (task.categoryID) o.categoryID = task.categoryID.toUpperCase();
  if (task.scheduledStart) o.scheduledStart = toAppleDate(task.scheduledStart);
  if (task.scheduledEventID) o.scheduledEventID = task.scheduledEventID;
  return o;
}

export function decodeCategory(json: unknown): BankCategory {
  const o = json as Record<string, unknown>;
  return {
    id: uuid(o.id),
    title: str(o.title),
    position: num(o.position),
    revision: uuid(o.revision),
    version: num(o.version),
    updatedAt: fromAppleDate(o.updatedAt),
    deleted: o.deleted === true,
  };
}

export function encodeCategory(c: BankCategory): Record<string, unknown> {
  return {
    deleted: c.deleted,
    id: c.id.toUpperCase(),
    position: c.position,
    revision: c.revision.toUpperCase(),
    title: c.title,
    updatedAt: toAppleDate(c.updatedAt),
    version: c.version,
  };
}

/** Pretty JSON with sorted keys, matching the Mac app's output closely enough for diffing. */
export function stableJSON(value: Record<string, unknown>): string {
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) sorted[key] = value[key];
  return JSON.stringify(sorted, null, 2) + "\n";
}

export function taskFilename(task: BankTask): string {
  return `${task.id.toUpperCase()}-${task.revision.toUpperCase()}.json`;
}

export function categoryFilename(c: BankCategory): string {
  return `${c.id.toUpperCase()}-${c.revision.toUpperCase()}.json`;
}

/** Terminal records win over stale edits from a computer that was offline. */
export function preferredTask(a: BankTask, b: BankTask): BankTask {
  if ((a.state === "pending") !== (b.state === "pending")) return a.state === "pending" ? b : a;
  if (a.version !== b.version) return a.version > b.version ? a : b;
  if (a.updatedAt !== b.updatedAt) return Date.parse(a.updatedAt) > Date.parse(b.updatedAt) ? a : b;
  return a.revision > b.revision ? a : b;
}

export function preferredCategory(a: BankCategory, b: BankCategory): BankCategory {
  if (a.deleted !== b.deleted) return a.deleted ? a : b;
  if (a.version !== b.version) return a.version > b.version ? a : b;
  if (a.updatedAt !== b.updatedAt) return Date.parse(a.updatedAt) > Date.parse(b.updatedAt) ? a : b;
  return a.revision > b.revision ? a : b;
}

export function uncategorized(): BankCategory {
  return { id: UNCATEGORIZED_ID, title: "Uncategorized", position: 0, revision: newUUID(), version: 1, updatedAt: new Date(0).toISOString(), deleted: false };
}

const createdSeconds = (task: BankTask) => Date.parse(task.createdAt) / 1000;
export const taskRank = (task: BankTask) => task.position ?? createdSeconds(task);

/** Live categories in display order, with Uncategorized always last. */
export function orderedCategories(records: Map<string, BankCategory>): BankCategory[] {
  const values = [...records.values()].filter((c) => !c.deleted && c.id !== UNCATEGORIZED_ID);
  values.push(records.get(UNCATEGORIZED_ID) ?? uncategorized());
  // Matches the Mac ordering, which places Uncategorized by its stored position.
  return values.sort((a, b) => (a.position === b.position ? (a.id < b.id ? -1 : 1) : a.position - b.position));
}

export function categoryIdFor(task: BankTask, categories: Map<string, BankCategory>): string {
  const id = task.categoryID;
  if (!id) return UNCATEGORIZED_ID;
  const category = categories.get(id);
  return category && !category.deleted ? id : UNCATEGORIZED_ID;
}

export function orderedTasks(records: Map<string, BankTask>, categories: Map<string, BankCategory>, hidden: Set<string> = new Set()): BankTask[] {
  const order = new Map(orderedCategories(categories).map((c, i) => [c.id, i]));
  return [...records.values()]
    .filter((t) => t.state === "pending" && !hidden.has(t.id))
    .sort((x, y) => {
      const cx = order.get(categoryIdFor(x, categories)) ?? 0;
      const cy = order.get(categoryIdFor(y, categories)) ?? 0;
      if (cx !== cy) return cx - cy;
      const a = taskRank(x), b = taskRank(y);
      return a === b ? (x.id < y.id ? -1 : 1) : a - b;
    });
}

/** Position between neighbours, as in the Mac app's reorder logic. */
export function positionBetween(lower: number | undefined, upper: number | undefined, fallback: number): number {
  if (lower !== undefined && upper !== undefined) return lower + (upper - lower) / 2;
  if (lower !== undefined) return lower + 1;
  if (upper !== undefined) return upper - 1;
  return fallback;
}

export function durationLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60), remainder = minutes % 60;
  if (hours === 0) return `${minutes}m`;
  return remainder === 0 ? `${hours}h` : `${hours}h ${remainder}m`;
}

export function totalMinutes(snapshot: BankSnapshot): number {
  return snapshot.tasks.reduce((sum, t) => sum + t.minutes, 0);
}
