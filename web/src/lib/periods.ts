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
