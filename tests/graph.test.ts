import { describe, expect, it } from "vitest";
import { GraphProvider, draftTimes } from "../src/main/providers/graph";

const account = { homeAccountId: "home.1", username: "pat@example.com" };
const auth = { accounts: async () => [account], token: async () => "token" };

function fakeGraph(routes: Record<string, unknown>, log: Array<{ method: string; url: string; body?: unknown }>) {
  return async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    log.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const key = Object.keys(routes).find((k) => `${method} ${url}`.includes(k));
    if (!key) return new Response(JSON.stringify({ error: { message: "not found" } }), { status: 404 });
    return new Response(JSON.stringify(routes[key]), { status: 200 });
  };
}

const calendars = { value: [
  { id: "CAL1", name: "Calendar", hexColor: "#ff8800", canEdit: true },
  { id: "CAL2", name: "Team", color: "lightTeal", canEdit: false, owner: { name: "Jordan" } },
] };
const meeting = {
  id: "EV1", subject: "Board prep", isAllDay: false,
  start: { dateTime: "2026-12-01T17:00:00.0000000", timeZone: "UTC" }, end: { dateTime: "2026-12-01T18:00:00.0000000", timeZone: "UTC" },
  body: { contentType: "text", content: "Agenda\r\nTeams link" }, attendees: [{}], isOrganizer: true,
  responseStatus: { response: "organizer" }, type: "occurrence", showAs: "busy", webLink: "https://outlook.office.com/x",
};

describe("Microsoft Graph provider", () => {
  it("maps calendars, colors, and read-only sharing", async () => {
    const provider = new GraphProvider(auth, fakeGraph({ "/me/calendars?": calendars }, []), () => "America/Los_Angeles");
    const sources = await provider.sources();
    expect(sources.map((s) => [s.title, s.color, s.writable])).toEqual([["Calendar", "#ff8800", true], ["Team", "#2fb3a8", false]]);
    expect(sources[1].readOnlyReason).toContain("Jordan");
    expect(sources[0].account).toBe("pat@example.com");
  });

  it("reads a calendar view as UTC instants", async () => {
    const log: Array<{ method: string; url: string }> = [];
    const provider = new GraphProvider(auth, fakeGraph({ "/me/calendars?": calendars, "/calendarView?": { value: [meeting] } }, log), () => "UTC");
    const [source] = await provider.sources();
    const [event] = await provider.events(new Date("2026-11-29T08:00:00Z"), new Date("2026-12-06T08:00:00Z"), [source]);
    expect(event.start).toBe("2026-12-01T17:00:00.000Z");
    expect(event.recurring).toBe(true);
    expect(event.hasGuests).toBe(true);
    expect(event.writable).toBe(true);
    expect(log.at(-1)!.url).toContain("startDateTime=2026-11-29T08%3A00%3A00.000Z");
  });

  it("patches only the fields that changed and leaves the body alone", async () => {
    const log: Array<{ method: string; url: string; body?: unknown }> = [];
    const provider = new GraphProvider(auth, fakeGraph({ "/me/calendars?": calendars, "GET https://graph.microsoft.com/v1.0/me/events/EV1": meeting, "PATCH": meeting }, log), () => "UTC");
    const [source] = await provider.sources();
    await provider.update(source, "EV1", {
      sourceId: source.id, title: "Board prep", allDay: false, notes: "Agenda\r\nTeams link".trim(),
      start: "2026-12-01T18:00:00.000Z", end: "2026-12-01T19:00:00.000Z",
    });
    const patch = log.find((l) => l.method === "PATCH")!;
    expect(patch.body).toEqual({
      isAllDay: false,
      start: { dateTime: "2026-12-01T18:00:00.000", timeZone: "UTC" },
      end: { dateTime: "2026-12-01T19:00:00.000", timeZone: "UTC" },
    });
  });

  it("writes all-day events as local dates", () => {
    expect(draftTimes({ sourceId: "x", title: "t", allDay: true, start: "2026-12-24", end: "2026-12-26" }, "America/Los_Angeles")).toEqual({
      isAllDay: true,
      start: { dateTime: "2026-12-24T00:00:00", timeZone: "America/Los_Angeles" },
      end: { dateTime: "2026-12-26T00:00:00", timeZone: "America/Los_Angeles" },
    });
  });
});
