import fs from "node:fs";
import type { CalendarEvent, CalendarSource, EventDraft } from "../../shared/types";
import { writeAtomic } from "../settings";
import { eventId, sourceId, type CalendarProvider } from "./provider";

interface StoredEvent {
  id: string;
  calendar: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location?: string;
  notes?: string;
  url?: string;
}

interface LocalFile {
  calendars: Array<{ id: string; title: string; color: string }>;
  events: StoredEvent[];
}

const ACCOUNT = "On this PC";

/** An editable calendar stored as JSON in the app's user-data folder. */
export class LocalProvider implements CalendarProvider {
  readonly kind = "local" as const;
  readonly label = "Sunshine calendar on this PC";
  private data: LocalFile;

  constructor(private readonly file: string) {
    try {
      this.data = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      this.data = { calendars: [{ id: "personal", title: "Sunshine", color: "#f5a623" }], events: [] };
    }
  }

  private save() {
    writeAtomic(this.file, JSON.stringify(this.data, null, 2));
  }

  private toSource(c: LocalFile["calendars"][number]): CalendarSource {
    return { id: sourceId("local", ACCOUNT, c.id), kind: "local", title: c.title, account: ACCOUNT, color: c.color, writable: true };
  }

  private toEvent(e: StoredEvent): CalendarEvent {
    const source = sourceId("local", ACCOUNT, e.calendar);
    return {
      id: eventId(source, e.id), sourceId: source, title: e.title, start: e.start, end: e.end, allDay: e.allDay,
      location: e.location, notes: e.notes, url: e.url, writable: true, recurring: false, hasGuests: false,
    };
  }

  async sources() {
    return this.data.calendars.map((c) => this.toSource(c));
  }

  async events(start: Date, end: Date, sources: CalendarSource[]) {
    const visible = new Set(sources.map((s) => s.id));
    return this.data.events
      .map((e) => this.toEvent(e))
      .filter((e) => visible.has(e.sourceId) && overlaps(e, start, end));
  }

  async create(source: CalendarSource, draft: EventDraft) {
    const calendar = source.id.split("|")[2];
    const stored: StoredEvent = { id: crypto.randomUUID(), calendar: decodeURIComponent(calendar), ...fields(draft) };
    this.data.events.push(stored);
    this.save();
    return this.toEvent(stored);
  }

  async update(source: CalendarSource, raw: string, draft: EventDraft) {
    const index = this.data.events.findIndex((e) => e.id === raw);
    if (index < 0) throw new Error("This event no longer exists.");
    const calendar = decodeURIComponent(source.id.split("|")[2]);
    this.data.events[index] = { ...this.data.events[index], calendar, ...fields(draft) };
    this.save();
    return this.toEvent(this.data.events[index]);
  }

  async delete(_source: CalendarSource, raw: string) {
    this.data.events = this.data.events.filter((e) => e.id !== raw);
    this.save();
  }
}

function fields(d: EventDraft) {
  return { title: d.title, start: d.start, end: d.end, allDay: d.allDay, location: d.location || undefined, notes: d.notes || undefined, url: d.url || undefined };
}

function overlaps(e: { start: string; end: string; allDay: boolean }, start: Date, end: Date): boolean {
  const s = e.allDay ? new Date(`${e.start}T00:00`) : new Date(e.start);
  const f = e.allDay ? new Date(`${e.end}T00:00`) : new Date(e.end);
  return s < end && f > start;
}
