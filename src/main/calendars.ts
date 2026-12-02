import type { CalendarEvent, CalendarSource, EventDraft, SourceProblem } from "../shared/types";
import { friendlyError, parseId, type CalendarProvider } from "./providers/provider";

/** Routes calendar requests to the provider that owns each calendar and isolates failures. */
export class Calendars {
  private sources = new Map<string, { source: CalendarSource; provider: CalendarProvider }>();

  constructor(private readonly providers: () => CalendarProvider[], private readonly hidden: () => string[]) {}

  async listSources(): Promise<{ sources: CalendarSource[]; problems: SourceProblem[] }> {
    const problems: SourceProblem[] = [];
    const next = new Map<string, { source: CalendarSource; provider: CalendarProvider }>();
    await Promise.all(this.providers().map(async (provider) => {
      try {
        for (const source of await provider.sources()) next.set(source.id, { source, provider });
      } catch (error) {
        problems.push({ connection: provider.label, message: friendlyError(error) });
        // Keep showing calendars from a provider that is temporarily unreachable.
        for (const [id, entry] of this.sources) if (entry.provider === provider) next.set(id, entry);
      }
    }));
    this.sources = next;
    return { sources: [...next.values()].map((v) => v.source), problems };
  }

  async listEvents(start: Date, end: Date): Promise<{ events: CalendarEvent[]; problems: SourceProblem[] }> {
    if (this.sources.size === 0) await this.listSources();
    const hidden = new Set(this.hidden());
    const byProvider = new Map<CalendarProvider, CalendarSource[]>();
    for (const { source, provider } of this.sources.values()) {
      if (hidden.has(source.id) || source.title.startsWith("- ")) continue;
      byProvider.set(provider, [...(byProvider.get(provider) ?? []), source]);
    }
    const problems: SourceProblem[] = [];
    const lists = await Promise.all([...byProvider].map(async ([provider, sources]) => {
      try {
        return await provider.events(start, end, sources);
      } catch (error) {
        problems.push({ connection: provider.label, message: friendlyError(error) });
        return [];
      }
    }));
    return { events: lists.flat(), problems };
  }

  private entry(sourceId: string) {
    const entry = this.sources.get(sourceId);
    if (!entry) throw new Error("That calendar is no longer available. Refresh and try again.");
    return entry;
  }

  async create(draft: EventDraft): Promise<CalendarEvent> {
    const { source, provider } = this.entry(draft.sourceId);
    if (!source.writable || !provider.create) throw new Error(`“${source.title}” is read-only.`);
    validate(draft);
    return provider.create(source, draft);
  }

  async update(id: string, draft: EventDraft): Promise<CalendarEvent> {
    const parsed = parseId(id);
    const { source, provider } = this.entry(parsed.sourceId);
    if (!source.writable || !provider.update) throw new Error(`“${source.title}” is read-only.`);
    validate(draft);
    if (draft.sourceId !== source.id) {
      // Moving between calendars: create the copy first so nothing is lost if it fails.
      const created = await this.create(draft);
      await this.delete(id);
      return created;
    }
    return provider.update(source, parsed.event!, draft);
  }

  async delete(id: string): Promise<void> {
    const parsed = parseId(id);
    const { source, provider } = this.entry(parsed.sourceId);
    if (!source.writable || !provider.delete) throw new Error(`“${source.title}” is read-only.`);
    await provider.delete(source, parsed.event!);
  }
}

function validate(d: EventDraft) {
  if (!d.title.trim()) throw new Error("Enter a title.");
  const start = d.allDay ? Date.parse(`${d.start}T00:00`) : Date.parse(d.start);
  const end = d.allDay ? Date.parse(`${d.end}T00:00`) : Date.parse(d.end);
  if (Number.isNaN(start) || Number.isNaN(end)) throw new Error("Enter valid dates.");
  if (end <= start) throw new Error("The end must be after the start.");
}
