import { describe, expect, it } from "vitest";
import { OUTLOOK_SCRIPT, OutlookDesktopProvider } from "../src/main/providers/outlookDesktop";

describe("classic Outlook bridge", () => {
  it("lists calendar folders and maps items, keeping recurring occurrences distinct", async () => {
    const calls: Array<Record<string, string>> = [];
    const runner = async (_script: string, env: Record<string, string>) => {
      calls.push(env);
      if (env.SUNSHINE_MODE === "sources") {
        return "﻿" + JSON.stringify([{ entryId: "E1", storeId: "S1", name: "Calendar", path: "Calendar", store: "pat@contoso.com" }]);
      }
      const folder = JSON.parse(env.SUNSHINE_FOLDERS)[0].key;
      return JSON.stringify([
        { folder, entryId: "M1", subject: "1:1", start: "2026-12-01T17:00:00.0000000Z", end: "2026-12-01T17:30:00.0000000Z", allDay: false, location: "Room 4", recurring: true, busy: 2, meeting: 1, response: 1 },
        { folder, entryId: "M1", subject: "1:1", start: "2026-12-08T17:00:00.0000000Z", end: "2026-12-08T17:30:00.0000000Z", allDay: false, location: "", recurring: true, busy: 2, meeting: 1, response: 1 },
        { folder, entryId: "M2", subject: "Holiday", start: "2026-12-25", end: "2026-12-26", allDay: true, location: "", recurring: false, busy: 0, meeting: 0, response: 0 },
      ]);
    };
    const provider = new OutlookDesktopProvider(runner);
    const sources = await provider.sources();
    expect(sources[0]).toMatchObject({ title: "Calendar", writable: false, account: "pat@contoso.com · Outlook desktop" });
    const events = await provider.events(new Date("2026-11-29"), new Date("2026-12-31"), sources);
    expect(new Set(events.map((e) => e.id)).size).toBe(3);
    expect(events[0]).toMatchObject({ title: "1:1", hasGuests: true, response: "organizer", location: "Room 4" });
    expect(events[2]).toMatchObject({ allDay: true, start: "2026-12-25", showAs: "free" });
    expect(calls[1].SUNSHINE_START).toBe("2026-11-29T00:00:00.000Z");
  });

  it("explains when classic Outlook is missing", async () => {
    const provider = new OutlookDesktopProvider(async () => '{"error":"no-outlook","message":"Class not registered"}');
    await expect(provider.sources()).rejects.toThrow(/new Outlook/);
  });

  it("passes data through environment variables, not the script text", () => {
    expect(OUTLOOK_SCRIPT).toContain("$env:SUNSHINE_FOLDERS");
    expect(OUTLOOK_SCRIPT).not.toContain("${");
  });
});
