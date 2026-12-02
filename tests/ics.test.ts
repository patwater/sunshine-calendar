process.env.TZ = "America/Los_Angeles";
import { describe, expect, it } from "vitest";
import { parseIcs } from "../src/main/providers/ics";

// Shaped like an Outlook "publish calendar" feed: Windows timezone names with VTIMEZONE blocks.
const feed = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:Microsoft Exchange Server 2010
BEGIN:VTIMEZONE
TZID:Pacific Standard Time
BEGIN:STANDARD
DTSTART:16010101T020000
TZOFFSETFROM:-0700
TZOFFSETTO:-0800
RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=1SU;BYMONTH=11
END:STANDARD
BEGIN:DAYLIGHT
DTSTART:16010101T020000
TZOFFSETFROM:-0800
TZOFFSETTO:-0700
RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=2SU;BYMONTH=3
END:DAYLIGHT
END:VTIMEZONE
BEGIN:VEVENT
UID:standup
SUMMARY:Standup
DTSTART;TZID=Pacific Standard Time:20261102T090000
DTEND;TZID=Pacific Standard Time:20261102T091500
RRULE:FREQ=WEEKLY;BYDAY=MO,WE
EXDATE;TZID=Pacific Standard Time:20261202T090000
END:VEVENT
BEGIN:VEVENT
UID:standup
RECURRENCE-ID;TZID=Pacific Standard Time:20261130T090000
SUMMARY:Standup (moved)
DTSTART;TZID=Pacific Standard Time:20261130T100000
DTEND;TZID=Pacific Standard Time:20261130T101500
END:VEVENT
BEGIN:VEVENT
UID:holiday
SUMMARY:Office closed
DTSTART;VALUE=DATE:20261203
DTEND;VALUE=DATE:20261204
END:VEVENT
END:VCALENDAR`;

describe("ICS feeds", () => {
  const events = parseIcs(feed, "ics|subscriptions|work", new Date(2026, 10, 29), new Date(2026, 11, 6));

  it("expands recurrences, applies exceptions, and honors EXDATE", () => {
    const standups = events.filter((e) => e.title.startsWith("Standup"));
    // Nov 30 (moved) and Dec 2 (excluded): only the moved occurrence remains this week.
    expect(standups.map((e) => [e.title, new Date(e.start).getHours()])).toEqual([["Standup (moved)", 10]]);
    expect(standups[0].recurring).toBe(true);
  });

  it("converts Windows-named timezones through their VTIMEZONE definition", () => {
    const moved = events.find((e) => e.title === "Standup (moved)")!;
    expect(moved.start).toBe("2026-11-30T18:00:00.000Z");
  });

  it("keeps all-day events as dates", () => {
    const holiday = events.find((e) => e.title === "Office closed")!;
    expect(holiday).toMatchObject({ allDay: true, start: "2026-12-03", end: "2026-12-04", writable: false });
  });
});
