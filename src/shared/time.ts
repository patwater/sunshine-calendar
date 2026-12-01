// Date helpers. The calendar grid is drawn in the computer's local timezone.

export const MINUTE = 60_000;
export const DAY = 86_400_000;

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
}

export function addMinutes(d: Date, n: number): Date {
  return new Date(d.getTime() + n * MINUTE);
}

export function startOfWeek(d: Date, weekStartsOn: 0 | 1): Date {
  const day = startOfDay(d);
  const diff = (day.getDay() - weekStartsOn + 7) % 7;
  return addDays(day, -diff);
}

export function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

export function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Minutes since local midnight, accounting for the wall clock (DST-safe). */
export function minuteOfDay(d: Date): number {
  return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
}

/** `YYYY-MM-DD` for a local date. */
export function toDateKey(d: Date): string {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, "0"), day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Parses `YYYY-MM-DD` as a local date. */
export function fromDateKey(key: string): Date {
  const [y, m, d] = key.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** Local start/end instants of an event; all-day events span whole local days. */
export function eventBounds(e: { start: string; end: string; allDay: boolean }): { start: Date; end: Date } {
  if (e.allDay) return { start: fromDateKey(e.start), end: fromDateKey(e.end) };
  return { start: new Date(e.start), end: new Date(e.end) };
}

export function snapMinutes(value: number, step: number): number {
  return Math.round(value / step) * step;
}

export function formatTime(d: Date): string {
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export function formatHourLabel(hour: number): string {
  const d = new Date(2000, 0, 1, hour);
  return d.toLocaleTimeString(undefined, { hour: "numeric" });
}

/** Value for <input type="datetime-local">. */
export function toLocalInput(d: Date): string {
  return `${toDateKey(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function fromLocalInput(value: string): Date {
  const [date, time = "00:00"] = value.split("T");
  const [h, m] = time.split(":").map(Number);
  const d = fromDateKey(date);
  d.setHours(h, m, 0, 0);
  return d;
}

/** The local instant `minute` wall-clock minutes after midnight of `day` (DST-safe). */
export function atMinute(day: Date, minute: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, Math.round(minute));
}
