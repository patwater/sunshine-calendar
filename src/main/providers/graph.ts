// Outlook.com and Microsoft 365 calendars through Microsoft Graph.
// https://learn.microsoft.com/graph/api/resources/calendar
// https://learn.microsoft.com/graph/api/user-list-calendarview

import type { CalendarEvent, CalendarSource, EventDraft, MicrosoftAccount, ResponseStatus, ShowAs } from "../../shared/types";
import { eventId, parseId, sourceId, type CalendarProvider } from "./provider";

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface GraphAuth {
  accounts(): Promise<MicrosoftAccount[]>;
  token(homeAccountId: string): Promise<string>;
}

const GRAPH = "https://graph.microsoft.com/v1.0";
const EVENT_FIELDS = "id,subject,start,end,isAllDay,location,body,webLink,attendees,isOrganizer,responseStatus,type,showAs,isCancelled";

const NAMED_COLORS: Record<string, string> = {
  auto: "#4a90d9", lightBlue: "#4a90d9", lightGreen: "#5fb35f", lightOrange: "#f29d38", lightGray: "#8e9aa6",
  lightYellow: "#e8c12e", lightTeal: "#2fb3a8", lightPink: "#e86fa0", lightBrown: "#a5774f", lightRed: "#e05b5b", maxColor: "#4a90d9",
};

interface GraphDateTime { dateTime: string; timeZone: string }
interface GraphEvent {
  id: string;
  subject?: string;
  start: GraphDateTime;
  end: GraphDateTime;
  isAllDay: boolean;
  location?: { displayName?: string };
  body?: { contentType: string; content: string };
  webLink?: string;
  attendees?: unknown[];
  isOrganizer?: boolean;
  responseStatus?: { response?: string };
  type?: string;
  showAs?: string;
  isCancelled?: boolean;
}
interface GraphCalendar {
  id: string;
  name: string;
  color?: string;
  hexColor?: string;
  canEdit?: boolean;
  isDefaultCalendar?: boolean;
  owner?: { address?: string; name?: string };
}

export class GraphError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export class GraphProvider implements CalendarProvider {
  readonly kind = "graph" as const;
  readonly label = "Outlook (Microsoft account)";

  constructor(private readonly auth: GraphAuth, private readonly fetch: Fetch, private readonly localTimeZone: () => string) {}

  private async request<T>(account: string, path: string, init: RequestInit = {}, attempt = 0): Promise<T> {
    const token = await this.auth.token(account);
    const url = path.startsWith("https://") ? path : `${GRAPH}${path}`;
    const response = await this.fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        Prefer: 'outlook.timezone="UTC", outlook.body-content-type="text"',
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.headers as Record<string, string> | undefined),
      },
    });
    if ((response.status === 429 || response.status === 503) && attempt < 2) {
      const wait = Math.min(10, Number(response.headers.get("Retry-After")) || 2);
      await new Promise((r) => setTimeout(r, wait * 1000));
      return this.request(account, path, init, attempt + 1);
    }
    if (response.status === 204) return undefined as T;
    const text = await response.text();
    const json = text ? JSON.parse(text) : undefined;
    if (!response.ok) {
      const message = json?.error?.message ?? `Microsoft Graph returned ${response.status}.`;
      throw new GraphError(response.status === 403 ? `Outlook denied access: ${message}` : message, response.status);
    }
    return json as T;
  }

  private async paged<T>(account: string, path: string): Promise<T[]> {
    const items: T[] = [];
    let next: string | undefined = path;
    for (let page = 0; next && page < 50; page++) {
      const body: { value: T[]; "@odata.nextLink"?: string } = await this.request(account, next);
      items.push(...body.value);
      next = body["@odata.nextLink"];
    }
    return items;
  }

  async sources(): Promise<CalendarSource[]> {
    const accounts = await this.auth.accounts();
    const results = await Promise.all(accounts.map(async (account) => {
      const calendars = await this.paged<GraphCalendar>(account.homeAccountId, "/me/calendars?$top=100&$select=id,name,color,hexColor,canEdit,isDefaultCalendar,owner");
      return calendars.map((c): CalendarSource => ({
        id: sourceId("graph", account.homeAccountId, c.id),
        kind: "graph",
        title: c.name,
        account: account.username,
        color: c.hexColor || NAMED_COLORS[c.color ?? "auto"] || NAMED_COLORS.auto,
        writable: c.canEdit !== false,
        readOnlyReason: c.canEdit === false
          ? `${c.owner?.name || c.owner?.address || "The owner"} shared this calendar with view-only access. Ask them for edit permission in Outlook.`
          : undefined,
      }));
    }));
    return results.flat();
  }

  async events(start: Date, end: Date, sources: CalendarSource[]): Promise<CalendarEvent[]> {
    const range = `startDateTime=${encodeURIComponent(start.toISOString())}&endDateTime=${encodeURIComponent(end.toISOString())}`;
    const lists = await Promise.all(sources.map(async (source) => {
      const { account, calendar } = parseId(source.id);
      const path = `/me/calendars/${encodeURIComponent(calendar)}/calendarView?${range}&$top=200&$select=${EVENT_FIELDS}`;
      const items = await this.paged<GraphEvent>(account, path);
      return items.map((e) => mapGraphEvent(e, source));
    }));
    return lists.flat();
  }

  async create(source: CalendarSource, draft: EventDraft): Promise<CalendarEvent> {
    const { account, calendar } = parseId(source.id);
    const body = { ...draftTimes(draft, this.localTimeZone()), subject: draft.title, location: { displayName: draft.location ?? "" }, ...(draft.notes ? { body: { contentType: "text", content: draft.notes } } : {}) };
    const created = await this.request<GraphEvent>(account, `/me/calendars/${encodeURIComponent(calendar)}/events`, { method: "POST", body: JSON.stringify(body) });
    return mapGraphEvent(created, source);
  }

  async update(source: CalendarSource, raw: string, draft: EventDraft): Promise<CalendarEvent> {
    const { account } = parseId(source.id);
    const path = `/me/events/${encodeURIComponent(raw)}`;
    const current = mapGraphEvent(await this.request<GraphEvent>(account, `${path}?$select=${EVENT_FIELDS}`), source);
    // Patch only what changed. In particular, never rewrite the body unless
    // the notes were edited: Outlook bodies are often HTML (meeting links,
    // formatting) and Sunshine edits them as plain text.
    const patch: Record<string, unknown> = {};
    if (draft.title !== current.title) patch.subject = draft.title;
    if (draft.start !== current.start || draft.end !== current.end || draft.allDay !== current.allDay) Object.assign(patch, draftTimes(draft, this.localTimeZone()));
    if ((draft.location ?? "") !== (current.location ?? "")) patch.location = { displayName: draft.location ?? "" };
    if ((draft.notes ?? "") !== (current.notes ?? "")) patch.body = { contentType: "text", content: draft.notes ?? "" };
    if (Object.keys(patch).length === 0) return current;
    const updated = await this.request<GraphEvent>(account, path, { method: "PATCH", body: JSON.stringify(patch) });
    return mapGraphEvent(updated, source);
  }

  async delete(source: CalendarSource, raw: string): Promise<void> {
    const { account } = parseId(source.id);
    await this.request(account, `/me/events/${encodeURIComponent(raw)}`, { method: "DELETE" });
  }
}

function utc(dateTime: string): string {
  // With `Prefer: outlook.timezone="UTC"` Graph returns e.g. 2026-12-01T17:00:00.0000000 without a zone.
  return new Date(/[zZ]|[+-]\d\d:\d\d$/.test(dateTime) ? dateTime : `${dateTime}Z`).toISOString();
}

const RESPONSES: Record<string, ResponseStatus> = {
  organizer: "organizer", accepted: "accepted", tentativelyAccepted: "maybe", declined: "declined", notResponded: "unanswered", none: "none",
};

export function mapGraphEvent(e: GraphEvent, source: CalendarSource): CalendarEvent {
  const hasGuests = (e.attendees?.length ?? 0) > 0;
  const organizer = e.isOrganizer !== false;
  return {
    id: eventId(source.id, e.id),
    sourceId: source.id,
    title: e.subject || "(No title)",
    start: e.isAllDay ? e.start.dateTime.slice(0, 10) : utc(e.start.dateTime),
    end: e.isAllDay ? e.end.dateTime.slice(0, 10) : utc(e.end.dateTime),
    allDay: e.isAllDay,
    location: e.location?.displayName || undefined,
    notes: e.body?.content?.trim() || undefined,
    webLink: e.webLink,
    // Attendees can't reschedule someone else's meeting.
    writable: source.writable && organizer,
    recurring: e.type === "occurrence" || e.type === "exception" || e.type === "seriesMaster",
    hasGuests,
    response: RESPONSES[e.responseStatus?.response ?? "none"] ?? "none",
    showAs: (e.showAs as ShowAs) ?? "busy",
  };
}

export function draftTimes(d: EventDraft, timeZone: string): Record<string, unknown> {
  if (d.allDay) {
    return {
      isAllDay: true,
      start: { dateTime: `${d.start.slice(0, 10)}T00:00:00`, timeZone },
      end: { dateTime: `${d.end.slice(0, 10)}T00:00:00`, timeZone },
    };
  }
  const plain = (iso: string) => new Date(iso).toISOString().replace("Z", "");
  return { isAllDay: false, start: { dateTime: plain(d.start), timeZone: "UTC" }, end: { dateTime: plain(d.end), timeZone: "UTC" } };
}
