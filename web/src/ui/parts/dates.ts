import type { Locale } from "../../lib/describe";
import type { Strings } from "../strings";

const DAY = 86_400_000;
export const startOfDay = (value: Date | string | number = Date.now()) => { const date = new Date(value); date.setHours(0, 0, 0, 0); return date; };
export const dayDistance = (value: string | Date) => Math.round((startOfDay(value).getTime() - startOfDay().getTime()) / DAY);
export const addDays = (date: Date, days: number) => { const next = new Date(date); next.setDate(next.getDate() + days); return next; };
export const isoDay = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
export const tag = (locale: Locale) => (locale === "tr" ? "tr-TR" : "en-GB");

type Dated = { dueAt: string | null; dueHasTime: boolean };
/** A job with only a date is late once that day is over; one with a time, the minute it passes. */
export const isLate = (card: Dated) => !!card.dueAt && (card.dueHasTime ? new Date(card.dueAt).getTime() < Date.now() : dayDistance(card.dueAt) < 0);

export function dueText(locale: Locale, s: Strings, card: Dated) {
  if (!card.dueAt) return "";
  const date = new Date(card.dueAt);
  const days = dayDistance(date);
  const time = card.dueHasTime ? ` ${date.toLocaleTimeString(tag(locale), { hour: "2-digit", minute: "2-digit" })}` : "";
  const near = days === 0 ? s.today : days === 1 ? s.tomorrow : days === -1 ? s.yesterday : null;
  if (near) return near + time;
  const format: Intl.DateTimeFormatOptions = days > 1 && days < 7 ? { weekday: "long" } : { day: "numeric", month: "short", ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) };
  return date.toLocaleDateString(tag(locale), format) + time;
}

export function ago(locale: Locale, value: string) {
  const seconds = (new Date(value).getTime() - Date.now()) / 1000;
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
  const past = Math.abs(seconds);
  if (past < 60) return relative.format(0, "second");
  if (past < 3600) return relative.format(Math.round(seconds / 60), "minute");
  if (past < 86_400) return relative.format(Math.round(seconds / 3600), "hour");
  if (past < 7 * 86_400) return relative.format(Math.round(seconds / 86_400), "day");
  return new Date(value).toLocaleDateString(tag(locale), { day: "numeric", month: "short", ...(past > 300 * 86_400 ? { year: "numeric" } : {}) });
}
export const fullDate = (locale: Locale, value: string) => new Date(value).toLocaleString(tag(locale), { dateStyle: "long", timeStyle: "short" });
export const fileSize = (locale: Locale, bytes: number) => {
  const unit = bytes < 1e3 ? ["B", 1] as const : bytes < 1e6 ? ["kB", 1e3] as const : ["MB", 1e6] as const;
  return `${(bytes / unit[1]).toLocaleString(tag(locale), { maximumFractionDigits: 1 })} ${unit[0]}`;
};
/** Case and accents aside, the way Turkish readers type in a search box. */
export const fold = (text: string) => text.toLocaleLowerCase("tr").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
