// Read-only iCalendar (.ics) subscriptions. Outlook can publish any calendar
// as an ICS link (Outlook on the web → Settings → Calendar → Shared calendars
// → Publish a calendar), which makes this the simplest way to bring in a work
// calendar when the organization blocks third-party app sign-in.

import ICAL from "ical.js";
import type { CalendarEvent, CalendarSource, IcsFeed } from "../../shared/types";
import { toDateKey } from "../../shared/time";
import { eventId, parseId, sourceId, type CalendarProvider } from "./provider";
import type { Fetch } from "./graph";

const MAX_OCCURRENCES = 20_000;

function timeValue(t: ICAL.Time): string {
  if (t.isDate) return `${t.year}-${String(t.month).padStart(2, "0")}-${String(t.day).padStart(2, "0")}`;
  return t.toJSDate().toISOString();
}

export function parseIcs(text: string, source: string, rangeStart: Date, rangeEnd: Date): CalendarEvent[] {
  const root = new ICAL.Component(ICAL.parse(text));
  for (const tz of root.getAllSubcomponents("vtimezone")) {
    try {
      ICAL.TimezoneService.register(tz);
    } catch {
      // Ignore malformed timezone definitions; times fall back to floating.
    }
  }
  const masters = new Map<string, ICAL.Event>();
  const exceptions: ICAL.Event[] = [];
  for (const component of root.getAllSubcomponents("vevent")) {
    const event = new ICAL.Event(component);
    if (event.isRecurrenceException()) exceptions.push(event);
    else masters.set(event.uid, event);
  }
  for (const ex of exceptions) {
    const master = masters.get(ex.uid);
    if (master) master.relateException(ex);
    else masters.set(`${ex.uid}#${ex.recurrenceId}`, ex);
  }

  const results: CalendarEvent[] = [];
  const push = (item: ICAL.Event, start: ICAL.Time, end: ICAL.Time | null, key: string, recurring: boolean) => {
    if (String(item.component.getFirstPropertyValue("status") ?? "").toUpperCase() === "CANCELLED") return;
    const allDay = start.isDate;
    let finish = end;
    if (!finish) {
      finish = start.clone();
      if (allDay) finish.day += 1;
    }
    const s = timeValue(start), e = timeValue(finish);
    const startDate = allDay ? new Date(`${s}T00:00`) : new Date(s);
    const endDate = allDay ? new Date(`${e}T00:00`) : new Date(e);
    if (!(startDate < rangeEnd && endDate > rangeStart)) return;
    const urlValue = item.component.getFirstPropertyValue("url");
    results.push({
      id: eventId(source, key),
      sourceId: source,
      title: item.summary || "(No title)",
      start: s,
      end: allDay && e <= s ? toDateKey(new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + 1)) : e,
      allDay,
      location: item.location || undefined,
      notes: item.description || undefined,
      url: typeof urlValue === "string" ? urlValue : undefined,
      writable: false,
      recurring,
      hasGuests: item.attendees.length > 0,
    });
  };

  for (const [key, event] of masters) {
    if (!event.startDate) continue;
    if (!event.isRecurring()) {
      push(event, event.startDate, event.endDate, key, false);
      continue;
    }
    const iterator = event.iterator();
    for (let count = 0, next = iterator.next(); next && count < MAX_OCCURRENCES; next = iterator.next(), count++) {
      if (next.toJSDate() >= rangeEnd) break;
      const details = event.getOccurrenceDetails(next);
      push(details.item, details.startDate, details.endDate, `${key}@${next.toString()}`, true);
    }
  }
  return results;
}

export class IcsProvider implements CalendarProvider {
  readonly kind = "ics" as const;
  readonly label = "Calendar subscriptions";
  private cache = new Map<string, { at: number; text: string }>();

  constructor(private readonly feeds: () => IcsFeed[], private readonly fetch: Fetch) {}

  async sources(): Promise<CalendarSource[]> {
    return this.feeds().map((f) => ({
      id: sourceId("ics", "subscriptions", f.id), kind: "ics" as const, title: f.name, account: "Subscribed",
      color: f.color, writable: false,
      readOnlyReason: "This is a subscribed calendar: its events come from a published feed. Change them at the source.",
    }));
  }

  private async text(feed: IcsFeed): Promise<string> {
    const cached = this.cache.get(feed.id);
    if (cached && Date.now() - cached.at < 5 * 60_000) return cached.text;
    const url = feed.url.replace(/^webcals?:\/\//i, "https://");
    const response = await this.fetch(url, { headers: { Accept: "text/calendar, */*" } });
    if (!response.ok) throw new Error(`“${feed.name}” returned ${response.status}. Check that the link is still published.`);
    const text = await response.text();
    if (!text.includes("BEGIN:VCALENDAR")) throw new Error(`“${feed.name}” isn't an iCalendar feed. Use the ICS link, not the HTML link.`);
    this.cache.set(feed.id, { at: Date.now(), text });
    return text;
  }

  invalidate() {
    this.cache.clear();
  }

  async events(start: Date, end: Date, sources: CalendarSource[]): Promise<CalendarEvent[]> {
    const feeds = new Map(this.feeds().map((f) => [f.id, f]));
    const lists = await Promise.all(sources.map(async (s) => {
      const feed = feeds.get(parseId(s.id).calendar);
      if (!feed) return [];
      return parseIcs(await this.text(feed), s.id, start, end);
    }));
    return lists.flat();
  }
}
