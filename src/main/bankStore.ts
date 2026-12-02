// The Event Bank folder store, ported from the macOS EventBankStore.
// See shared/bank.ts for the record format and merge rules.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  UNCATEGORIZED_ID, categoryFilename, categoryIdFor, decodeCategory, decodeTask, encodeCategory, encodeTask,
  isValidCategory, isValidTask, newUUID, orderedCategories, orderedTasks, positionBetween, preferredCategory,
  preferredTask, stableJSON, taskFilename, taskRank,
} from "../shared/bank";
import type { BankCategory, BankSnapshot, BankTask } from "../shared/types";
import { writeAtomic } from "./settings";

const TASKS = "records";
const CATEGORIES = "category-records";

/**
 * Finds the Mac app's default folder in Google Drive for desktop, which mounts
 * "My Drive" on a drive letter (usually G:). Falls back to Documents.
 */
export function defaultBankFolder(): { folder: string; shared: boolean } {
  if (process.platform === "win32") {
    for (const letter of "GHIJKLMNOPQRSTUVWXYZDEF") {
      const drive = `${letter}:\\My Drive`;
      try {
        if (fs.statSync(drive).isDirectory()) return { folder: path.join(drive, "Calendar Studio", "Event Bank"), shared: true };
      } catch {
        // Not mounted.
      }
    }
  }
  return { folder: path.join(os.homedir(), "Documents", "Sunshine Calendar", "Event Bank"), shared: false };
}

export class BankStore {
  private records = new Map<string, BankTask>();
  private categoryRecords = new Map<string, BankCategory>();
  private loadedFiles = new Set<string>();
  private loadedCategoryFiles = new Set<string>();
  private pendingWrites = new Map<string, BankTask>();
  private folder?: string;
  private problem?: string;
  private status = "Choose an Event Bank folder";
  private lastSnapshot = "";

  constructor(folder: string | undefined, private readonly onChange: (s: BankSnapshot) => void = () => {}) {
    if (folder) {
      try {
        this.configure(folder);
      } catch (error) {
        this.problem = (error as Error).message;
        this.status = "Event Bank folder unavailable";
      }
    }
  }

  get currentFolder() {
    return this.folder;
  }

  configure(folder: string) {
    fs.mkdirSync(path.join(folder, TASKS), { recursive: true });
    fs.mkdirSync(path.join(folder, CATEGORIES), { recursive: true });
    // Merge the current bank into the new folder without overwriting its records.
    if (this.folder && path.resolve(this.folder) !== path.resolve(folder)) {
      for (const task of this.records.values()) this.write(task, folder);
      for (const category of this.categoryRecords.values()) this.writeCategory(category, folder);
    }
    this.folder = folder;
    this.loadedFiles.clear();
    this.loadedCategoryFiles.clear();
    this.refresh();
  }

  snapshot(): BankSnapshot {
    const hidden = new Set([...this.pendingWrites.values()].filter((t) => t.state === "scheduled").map((t) => t.id));
    return {
      folder: this.folder,
      status: this.status,
      problem: this.problem,
      tasks: orderedTasks(this.records, this.categoryRecords, hidden),
      categories: orderedCategories(this.categoryRecords),
    };
  }

  /** Re-reads the folder; called on a timer and before every write. */
  refresh(): BankSnapshot {
    const folder = this.folder;
    if (!folder) return this.emit();
    try {
      for (const [id, task] of this.pendingWrites) {
        this.write(task, folder);
        this.records.set(id, task);
        this.pendingWrites.delete(id);
      }
      let unreadable = false;
      const load = <T>(dir: string, loaded: Set<string>, decode: (v: unknown) => T, valid: (v: T) => boolean, merge: (v: T) => void) => {
        if (!fs.existsSync(dir)) return;
        for (const name of fs.readdirSync(dir)) {
          if (!name.endsWith(".json") || name.startsWith(".")) continue;
          const file = path.join(dir, name);
          if (loaded.has(file)) continue;
          try {
            const value = decode(JSON.parse(fs.readFileSync(file, "utf8")));
            if (!valid(value)) { unreadable = true; continue; }
            merge(value);
            loaded.add(file);
          } catch {
            // Possibly still syncing; retry on the next refresh.
            unreadable = true;
          }
        }
      };
      load(path.join(folder, TASKS), this.loadedFiles, decodeTask, isValidTask, (task) => {
        const existing = this.records.get(task.id);
        this.records.set(task.id, existing ? preferredTask(existing, task) : task);
      });
      load(path.join(folder, CATEGORIES), this.loadedCategoryFiles, decodeCategory, isValidCategory, (c) => {
        const existing = this.categoryRecords.get(c.id);
        this.categoryRecords.set(c.id, existing ? preferredCategory(existing, c) : c);
      });
      this.problem = unreadable ? "Some bank files haven’t loaded yet. They will be retried." : undefined;
      this.status = this.statusLine();
    } catch (error) {
      this.problem = `Bank changes are waiting to save. ${(error as Error).message}`;
      this.status = "Event Bank folder unavailable";
    }
    return this.emit();
  }

  private statusLine() {
    const count = orderedTasks(this.records, this.categoryRecords).length;
    const place = this.folder && /[\\/]My Drive[\\/]/i.test(this.folder) ? "Google Drive folder" : "Folder on this PC";
    return `${place} · ${count} task${count === 1 ? "" : "s"}`;
  }

  private emit(): BankSnapshot {
    const snapshot = this.snapshot();
    const key = JSON.stringify(snapshot);
    if (key !== this.lastSnapshot) {
      this.lastSnapshot = key;
      this.onChange(snapshot);
    }
    return snapshot;
  }

  private write(task: BankTask, folder: string) {
    // Every revision gets a new file, so edits on different computers never overwrite each other.
    const file = path.join(folder, TASKS, taskFilename(task));
    writeAtomic(file, stableJSON(encodeTask(task)));
    this.loadedFiles.add(file);
  }

  private writeCategory(category: BankCategory, folder: string) {
    const file = path.join(folder, CATEGORIES, categoryFilename(category));
    writeAtomic(file, stableJSON(encodeCategory(category)));
    this.loadedCategoryFiles.add(file);
  }

  private requireFolder(): string {
    if (!this.folder) throw new Error("Choose an Event Bank folder first.");
    return this.folder;
  }

  saveTask(draft: BankTask, expectedRevision?: string): BankSnapshot {
    this.refresh();
    const folder = this.requireFolder();
    const task: BankTask = { ...draft, title: draft.title.trim(), id: draft.id.toUpperCase() };
    if (!isValidTask(task)) throw new Error("Enter a title and a duration between 1 minute and 7 days.");
    const existing = this.records.get(task.id);
    if (existing) {
      if (existing.state !== "pending") throw new Error("This task was already scheduled or removed on another computer.");
      if (expectedRevision && expectedRevision !== existing.revision) throw new Error("This task changed on another computer. Close the editor and open it again.");
    }
    task.version = (existing?.version ?? 0) + 1;
    task.updatedAt = new Date().toISOString();
    task.revision = newUUID();
    this.write(task, folder);
    this.records.set(task.id, task);
    this.status = this.statusLine();
    return this.emit();
  }

  removeTask(id: string): BankSnapshot {
    const task = this.records.get(id);
    if (!task || task.state !== "pending") return this.snapshot();
    return this.saveTask({ ...task, state: "removed" }, task.revision);
  }

  reorderTask(id: string, before: string | null, destination: string | null): BankSnapshot {
    this.refresh();
    const tasks = this.snapshot().tasks;
    const task = tasks.find((t) => t.id === id);
    if (!task || before === id) return this.snapshot();
    const targetCategory = before ? this.records.get(before) : undefined;
    const category = destination ?? (targetCategory ? categoryIdFor(targetCategory, this.categoryRecords) : categoryIdFor(task, this.categoryRecords));
    if (!this.snapshot().categories.some((c) => c.id === category)) throw new Error("This category is no longer available.");
    const remaining = tasks.filter((t) => t.id !== id && categoryIdFor(t, this.categoryRecords) === category);
    const index = before ? remaining.findIndex((t) => t.id === before) : remaining.length;
    if (index < 0) return this.snapshot();
    const lower = index > 0 ? taskRank(remaining[index - 1]) : undefined;
    const upper = index < remaining.length ? taskRank(remaining[index]) : undefined;
    const moved: BankTask = {
      ...task,
      categoryID: category === UNCATEGORIZED_ID ? undefined : category,
      position: positionBetween(lower, upper, taskRank(task)),
    };
    return this.saveTask(moved, task.revision);
  }

  /** Called only after the calendar confirms the event was saved. */
  markScheduled(id: string, start: string, eventID: string | null): BankSnapshot {
    const current = this.records.get(id);
    if (!current) throw new Error("The bank task could not be found.");
    const task: BankTask = {
      ...current, state: "scheduled", scheduledStart: start, scheduledEventID: eventID ?? undefined,
      version: current.version + 1, updatedAt: new Date().toISOString(), revision: newUUID(),
    };
    // Hide immediately, even if the synced folder is temporarily unavailable.
    this.records.set(id, task);
    this.pendingWrites.set(id, task);
    try {
      this.write(task, this.requireFolder());
      this.pendingWrites.delete(id);
    } catch {
      this.problem = "The event is scheduled. Its removal from the bank is waiting to sync.";
    }
    return this.emit();
  }

  /** Writes a desired state as a new revision (undo/redo). Never revives a tombstone in place. */
  restoreTask(desired: BankTask): BankTask {
    this.refresh();
    const folder = this.requireFolder();
    const current = this.records.get(desired.id);
    const task: BankTask = { ...desired };
    if (desired.state === "pending" && current && current.state !== "pending") task.id = newUUID();
    task.version = (this.records.get(task.id)?.version ?? 0) + 1;
    task.updatedAt = new Date().toISOString();
    task.revision = newUUID();
    this.write(task, folder);
    this.records.set(task.id, task);
    this.status = this.statusLine();
    this.emit();
    return task;
  }

  saveCategory(draft: BankCategory, expectedRevision?: string): BankSnapshot {
    this.refresh();
    const folder = this.requireFolder();
    const category: BankCategory = { ...draft, id: draft.id.toUpperCase(), title: draft.title.trim() };
    if (!isValidCategory(category)) throw new Error("Enter a category name.");
    if (category.id === UNCATEGORIZED_ID) { category.title = "Uncategorized"; category.deleted = false; }
    const existing = this.categoryRecords.get(category.id);
    if (existing) {
      if (existing.deleted) throw new Error("This category was removed on another computer.");
      if (expectedRevision && expectedRevision !== existing.revision) throw new Error("This category changed on another computer. Open it again before saving.");
    }
    category.version = (existing?.version ?? 0) + 1;
    category.updatedAt = new Date().toISOString();
    category.revision = newUUID();
    this.writeCategory(category, folder);
    this.categoryRecords.set(category.id, category);
    return this.emit();
  }

  removeCategory(id: string): BankSnapshot {
    const category = this.categoryRecords.get(id);
    if (id === UNCATEGORIZED_ID || !category || category.deleted) return this.snapshot();
    return this.saveCategory({ ...category, deleted: true }, category.revision);
  }

  reorderCategory(id: string, before: string | null): BankSnapshot {
    this.refresh();
    const categories = this.snapshot().categories;
    const category = categories.find((c) => c.id === id);
    if (!category || id === before) return this.snapshot();
    const others = categories.filter((c) => c.id !== id);
    const index = before ? others.findIndex((c) => c.id === before) : others.length;
    if (index < 0) return this.snapshot();
    const lower = index > 0 ? others[index - 1].position : undefined;
    const upper = index < others.length ? others[index].position : undefined;
    const moved = { ...category, position: positionBetween(lower, upper, category.position) };
    // Uncategorized has no stored record until it is first moved.
    const expected = this.categoryRecords.get(id)?.revision;
    return this.saveCategory(moved, expected);
  }
}
