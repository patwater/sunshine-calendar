import type { CalendarEvent, CalendarSource, EventDraft, ProviderKind } from "../../shared/types";

/**
 * A calendar backend. Source and event IDs are namespaced so the renderer
 * can treat calendars from every backend uniformly:
 *   source: `${kind}|${account}|${calendar}`
 *   event:  `${source}|${event}`
 * with each part URI-encoded.
 */
export interface CalendarProvider {
  kind: ProviderKind;
  /** Shown when this provider fails, e.g. "Outlook (desktop)". */
  label: string;
  sources(): Promise<CalendarSource[]>;
  events(start: Date, end: Date, sources: CalendarSource[]): Promise<CalendarEvent[]>;
  create?(source: CalendarSource, draft: EventDraft): Promise<CalendarEvent>;
  update?(source: CalendarSource, rawEventId: string, draft: EventDraft): Promise<CalendarEvent>;
  delete?(source: CalendarSource, rawEventId: string): Promise<void>;
}

export function sourceId(kind: ProviderKind, account: string, calendar: string): string {
  return [kind, encodeURIComponent(account), encodeURIComponent(calendar)].join("|");
}

export function eventId(source: string, raw: string): string {
  return `${source}|${encodeURIComponent(raw)}`;
}

export function parseId(id: string): { kind: ProviderKind; account: string; calendar: string; event?: string; sourceId: string } {
  const [kind, account, calendar, event] = id.split("|");
  if (!kind || account === undefined || calendar === undefined) throw new Error("Unrecognized calendar identifier.");
  return {
    kind: kind as ProviderKind,
    account: decodeURIComponent(account),
    calendar: decodeURIComponent(calendar),
    event: event === undefined ? undefined : decodeURIComponent(event),
    sourceId: [kind, account, calendar].join("|"),
  };
}

export const PALETTE = ["#f5a623", "#4a90d9", "#7ed321", "#d0021b", "#9013fe", "#50e3c2", "#f8789a", "#8b572a", "#417505", "#bd10e0"];

export function friendlyError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
