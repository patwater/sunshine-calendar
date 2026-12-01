// Port of the macOS app's DaylightMath.
// NOAA General Solar Position Calculations, 90.833° apparent sunrise:
// https://www.gml.noaa.gov/grad/solcalc/solareqns.PDF
// All "minute" values are wall-clock minutes from local midnight (0–1440),
// which matches the calendar's 24-hour drawing grid. Sampling absolute instants
// built in local time also handles DST, polar day/night, and locations whose
// solar day crosses local midnight.

import type { TwilightMode } from "./types";

export interface SunCoordinate {
  latitude: number;
  longitude: number;
}

const DEG = Math.PI / 180;
const APPARENT_HORIZON = -0.833;

export function darkestElevation(mode: TwilightMode): number {
  return mode === "civil" ? -6 : -18;
}

function dayOfYearUTC(date: Date): { ordinal: number; days: number } {
  const year = date.getUTCFullYear();
  const start = Date.UTC(year, 0, 1);
  const ordinal = Math.floor((date.getTime() - start) / 86_400_000) + 1;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return { ordinal, days: leap ? 366 : 365 };
}

/** Sine of the solar elevation angle. */
export function solarHeight(date: Date, c: SunCoordinate): number {
  const hour = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  const { ordinal, days } = dayOfYearUTC(date);
  const gamma = ((2 * Math.PI) / days) * (ordinal - 1 + (hour - 12) / 24);
  const equation =
    229.18 *
    (0.000075 + 0.001868 * Math.cos(gamma) - 0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) - 0.040849 * Math.sin(2 * gamma));
  const declination =
    0.006918 - 0.399912 * Math.cos(gamma) + 0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) + 0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) + 0.00148 * Math.sin(3 * gamma);
  const solarMinutes = hour * 60 + equation + 4 * c.longitude;
  const angle = (solarMinutes / 4 - 180) * DEG;
  const lat = c.latitude * DEG;
  return Math.sin(lat) * Math.sin(declination) + Math.cos(lat) * Math.cos(declination) * Math.cos(angle);
}

export function solarElevation(date: Date, c: SunCoordinate): number {
  return Math.asin(Math.max(-1, Math.min(1, solarHeight(date, c)))) / DEG;
}

/**
 * 0 above apparent sunrise/sunset, rising to 1 at the twilight boundary
 * (-6° civil or -18° astronomical). Solar geometry, not measured lux.
 */
export function darkness(elevation: number, mode: TwilightMode): number {
  return Math.min(1, Math.max(0, (APPARENT_HORIZON - elevation) / (-darkestElevation(mode) + APPARENT_HORIZON)));
}

function instantAt(day: Date, minute: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minute);
}

/** Solar elevation in degrees every `step` minutes from local midnight through the next midnight. */
export function elevationProfile(day: Date, c: SunCoordinate, step = 5): number[] {
  const values: number[] = [];
  for (let minute = 0; minute <= 1440; minute += step) values.push(solarElevation(instantAt(day, minute), c));
  return values;
}

/** Night ranges (sun below apparent horizon) for a local day, in minutes from midnight. */
export function nightRanges(day: Date, c: SunCoordinate): Array<[number, number]> {
  const threshold = Math.sin(APPARENT_HORIZON * DEG);
  const height = (minute: number) => solarHeight(instantAt(day, minute), c) - threshold;
  const ranges: Array<[number, number]> = [];
  let previous = height(0);
  let nightStart: number | null = previous < 0 ? 0 : null;
  for (let minute = 5; minute <= 1440; minute += 5) {
    const current = height(minute);
    if (previous < 0 !== current < 0) {
      const crossing = minute - 5 + (5 * -previous) / (current - previous);
      if (current < 0) nightStart = crossing;
      else if (nightStart !== null) {
        ranges.push([nightStart, crossing]);
        nightStart = null;
      }
    }
    previous = current;
  }
  if (nightStart !== null) ranges.push([nightStart, 1440]);
  return ranges;
}

/** Sunrise and sunset minutes within a local day. */
export function sunTransitions(day: Date, c: SunCoordinate): Array<{ minute: number; sunrise: boolean }> {
  const result: Array<{ minute: number; sunrise: boolean }> = [];
  for (const [from, to] of nightRanges(day, c)) {
    if (from > 0) result.push({ minute: from, sunrise: false });
    if (to < 1440) result.push({ minute: to, sunrise: true });
  }
  return result.sort((a, b) => a.minute - b.minute);
}

/** Minute of solar noon, refined with a parabolic fit around the highest sample. */
export function peakMinute(profile: number[]): number | null {
  if (profile.length < 2) return null;
  const step = 1440 / (profile.length - 1);
  let peak = 0;
  for (let i = 1; i < profile.length; i++) if (profile[i] > profile[peak]) peak = i;
  if (peak === 0 || peak === profile.length - 1) return peak * step;
  const a = profile[peak - 1], b = profile[peak], cc = profile[peak + 1];
  const denominator = a - 2 * b + cc;
  const adjustment = Math.abs(denominator) > 1e-7 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - cc)) / denominator)) : 0;
  return (peak + adjustment) * step;
}

/**
 * CSS linear-gradient stops that darken a day column by solar depression.
 * `rgb` is "r,g,b" for the night tint; `maxAlpha` is the darkest opacity.
 */
export function daylightGradient(profile: number[], mode: TwilightMode, rgb: string, maxAlpha: number): string {
  if (profile.length < 2) return "none";
  const stops = profile.map((elevation, index) => {
    const alpha = (maxAlpha * darkness(elevation, mode)).toFixed(3);
    const percent = ((index / (profile.length - 1)) * 100).toFixed(2);
    return `rgba(${rgb},${alpha}) ${percent}%`;
  });
  return `linear-gradient(to bottom, ${stops.join(", ")})`;
}

/** A reasonable default location when none is configured, keyed by IANA timezone. */
export function fallbackCoordinate(timeZone: string): { name: string; latitude: number; longitude: number } | undefined {
  const table: Record<string, [string, number, number]> = {
    "America/Los_Angeles": ["Los Angeles", 34.0522, -118.2437],
    "America/Denver": ["Denver", 39.7392, -104.9903],
    "America/Phoenix": ["Phoenix", 33.4484, -112.074],
    "America/Chicago": ["Chicago", 41.8781, -87.6298],
    "America/New_York": ["New York", 40.7128, -74.006],
    "Europe/London": ["London", 51.5072, -0.1276],
    "Europe/Paris": ["Paris", 48.8566, 2.3522],
    "Europe/Berlin": ["Berlin", 52.52, 13.405],
    "Asia/Tokyo": ["Tokyo", 35.6762, 139.6503],
    "Australia/Sydney": ["Sydney", -33.8688, 151.2093],
  };
  const hit = table[timeZone];
  return hit ? { name: hit[0], latitude: hit[1], longitude: hit[2] } : undefined;
}
