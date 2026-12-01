process.env.TZ = "America/Los_Angeles";
import { describe, expect, it } from "vitest";
import { darkness, elevationProfile, nightRanges, peakMinute, sunTransitions } from "../src/shared/daylight";

const LA = { latitude: 34.0522, longitude: -118.2437 };

describe("daylight math", () => {
  it("finds Los Angeles sunrise and sunset near the summer solstice", () => {
    const [sunrise, sunset] = sunTransitions(new Date(2026, 5, 21), LA);
    expect(sunrise.sunrise).toBe(true);
    // Published times: about 5:42 AM and 8:08 PM PDT.
    expect(sunrise.minute).toBeGreaterThan(5 * 60 + 38);
    expect(sunrise.minute).toBeLessThan(5 * 60 + 46);
    expect(sunset.minute).toBeGreaterThan(20 * 60 + 4);
    expect(sunset.minute).toBeLessThan(20 * 60 + 12);
  });

  it("handles the spring-forward DST day on the wall clock", () => {
    const before = sunTransitions(new Date(2026, 2, 7), LA)[0].minute;
    const ranges = nightRanges(new Date(2026, 2, 8), LA);
    expect(ranges[0][0]).toBe(0);
    // Clocks jump an hour, so sunrise moves about 59 minutes later on the wall clock.
    expect(ranges[0][1] - before).toBeGreaterThan(55);
    expect(ranges[0][1] - before).toBeLessThan(62);
  });

  it("places solar noon near midday", () => {
    const peak = peakMinute(elevationProfile(new Date(2026, 0, 15), LA))!;
    expect(peak).toBeGreaterThan(12 * 60);
    expect(peak).toBeLessThan(12 * 60 + 15);
  });

  it("reports polar night and polar day", () => {
    const tromso = { latitude: 69.6492, longitude: 18.9553 };
    expect(nightRanges(new Date(2026, 11, 21), tromso).length).toBeGreaterThan(0);
    expect(nightRanges(new Date(2026, 5, 21), tromso)).toEqual([]);
  });

  it("scales darkness between the horizon and the twilight boundary", () => {
    expect(darkness(10, "civil")).toBe(0);
    expect(darkness(-6, "civil")).toBe(1);
    expect(darkness(-6, "astronomical")).toBeCloseTo((6 - 0.833) / (18 - 0.833), 5);
    expect(darkness(-20, "astronomical")).toBe(1);
  });
});
