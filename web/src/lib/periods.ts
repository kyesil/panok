/** Days, weeks, months and years as someone lives them: in their own time zone, ending at the hour they chose. Pure: safe on client and server. */
export const PERIODS = ["day", "week", "month", "year"] as const;
export type Period = (typeof PERIODS)[number];
export const SUMMARY_HOUR = 18;

const DAY = 86_400_000;
/** The same clock, read as if it were UTC. Days can then be counted without summer time getting in the way. */
function wall(at: number, timeZone: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(at).map((part) => [part.type, Number(part.value)]));
  return Date.UTC(parts.year!, parts.month! - 1, parts.day!, parts.hour!, parts.minute!, parts.second!);
}
function instant(clock: number, timeZone: string) {
  let at = clock;
  // The offset is that of the moment itself, so it is asked again once we are near it.
  for (let round = 0; round < 2; round++) at = clock - (wall(at, timeZone) - at);
  return at;
}

/** A week ends on Friday, a month on its last day, a year on 31 December. */
function closes(period: Period, day: number) {
  const date = new Date(day), next = new Date(day + DAY);
  return period === "day" || (period === "week" ? date.getUTCDay() === 5 : period === "month" ? next.getUTCDate() === 1 : next.getUTCMonth() === 0 && next.getUTCDate() === 1);
}

/** The last time such a period ended, up to and including `at`. */
export function lastEnd(period: Period, at: Date, timeZone: string, hour = SUMMARY_HOUR): Date {
  let day = Math.floor(wall(at.getTime(), timeZone) / DAY) * DAY;
  for (;; day -= DAY) {
    if (!closes(period, day)) continue;
    const end = instant(day + hour * 3_600_000, timeZone);
    if (end <= at.getTime()) return new Date(end);
  }
}
const before = (at: Date) => new Date(at.getTime() - 1);

/** The one going on now, up to now, or the one before it. */
export function periodAt(period: Period, which: "current" | "last", now: Date, timeZone: string, hour = SUMMARY_HOUR): { from: Date; to: Date } {
  const start = lastEnd(period, now, timeZone, hour);
  return which === "current" ? { from: start, to: now } : { from: lastEnd(period, before(start), timeZone, hour), to: start };
}

/** Midnight at the start of a day written as 2026-12-31, `later` days on. */
export const dayStart = (day: string, timeZone: string, later = 0) => new Date(instant(Date.parse(`${day}T00:00:00Z`) + later * DAY, timeZone));

/** The days people mean by "last week" or "this month": whole ones, weeks from Monday to Sunday. Both ends are included. */
export function calendar(now: Date, timeZone: string) {
  const today = Math.floor(wall(now.getTime(), timeZone) / DAY) * DAY, date = new Date(today);
  const day = (at: number) => new Date(at).toISOString().slice(0, 10), monday = today - ((date.getUTCDay() + 6) % 7) * DAY;
  const month = (step: number) => Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + step, 1);
  const span = (from: number, to: number) => ({ from: day(from), to: day(to - DAY) });
  return {
    today: day(today), weekday: date.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" }),
    lastWeek: span(monday - 7 * DAY, monday), thisWeek: span(monday, monday + 7 * DAY), nextWeek: span(monday + 7 * DAY, monday + 14 * DAY),
    lastMonth: span(month(-1), month(0)), thisMonth: span(month(0), month(1)),
  };
}
