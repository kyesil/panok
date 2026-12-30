import { ChevronLeft, ChevronRight } from "lucide";
import { useState } from "react";
import { useLocale, useS } from "../data";
import type { Strings } from "../strings";
import { IconButton } from "./base";
import { addDays, isoDay, startOfDay, tag } from "./dates";

type Days = { from: string; to: string };

/** The ranges people ask for most. Whole days, both ends included; weeks begin on Monday. */
export function quickRanges(s: Strings): (Days & { name: string })[] {
  const now = startOfDay(), monday = addDays(now, -((now.getDay() + 6) % 7)), first = new Date(now.getFullYear(), now.getMonth(), 1);
  const span = (name: string, from: Date, to = now) => ({ name, from: isoDay(from), to: isoDay(to) });
  return [
    span(s.today, now), span(s.yesterday, addDays(now, -1), addDays(now, -1)),
    span(s.thisWeek, monday), span(s.lastWeek, addDays(monday, -7), addDays(monday, -1)), span(s.lastDays, addDays(now, -6)),
    span(s.thisMonth, first), span(s.lastMonth, new Date(now.getFullYear(), now.getMonth() - 1, 1), addDays(first, -1)), span(s.last30Days, addDays(now, -29)),
  ];
}
/** On a Monday "today" and "this week" are the same day: the first name counts. */
export const quickName = (s: Strings, { from, to }: Days) => quickRanges(s).find((one) => one.from === from && one.to === to)?.name;

/** A month to choose days from, with the usual ranges above it. The first click is a day of its own, a second one makes it a range. */
export function RangePicker({ from, to, onChange, onDone }: Days & { onChange: (days: Days) => void; onDone: () => void }) {
  const s = useS();
  const locale = useLocale();
  const today = isoDay(startOfDay());
  const [month, setMonth] = useState(() => { const day = new Date(`${to || from || today}T00:00`), known = Number.isNaN(+day) ? new Date() : day; return new Date(known.getFullYear(), known.getMonth(), 1); });
  /** The first of two days, once it has been clicked. */
  const [start, setStart] = useState<string | null>(null);
  const blank = (month.getDay() + 6) % 7, count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const go = (step: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + step, 1));
  const chosen = quickName(s, { from, to });
  const touch = (day: string) => {
    if (!start) { setStart(day); onChange({ from: day, to: day }); return; }
    onChange(day < start ? { from: day, to: start } : { from: start, to: day });
    onDone();
  };
  return (
    <div className="p-1">
      <ul className="mb-2 flex flex-wrap gap-1">{quickRanges(s).map((one) => <li key={one.name}><button type="button" aria-pressed={one.name === chosen} onClick={() => { onChange({ from: one.from, to: one.to }); onDone(); }}
        className={`h-7 rounded-field px-2 text-xs outline-1 max-md:h-9 max-md:text-sm ${one.name === chosen ? "bg-primary/10 font-semibold outline-primary" : "outline-line hover:bg-base-content/[.05]"}`}>{one.name}</button></li>)}</ul>
      <div className="flex items-center"><h3 className="flex-1 pl-1.5 font-semibold first-letter:uppercase" aria-live="polite">{month.toLocaleDateString(tag(locale), { month: "long", year: "numeric" })}</h3>
        <IconButton of={ChevronLeft} label={s.prevMonth} onClick={() => go(-1)} /><IconButton of={ChevronRight} label={s.nextMonth} disabled={isoDay(month).slice(0, 7) >= today.slice(0, 7)} onClick={() => go(1)} /></div>
      <div className="grid grid-cols-7 text-center text-xs text-muted" aria-hidden>{Array.from({ length: 7 }, (_, index) => <span key={index} className="py-1.5">{new Date(2024, 0, 1 + index).toLocaleDateString(tag(locale), { weekday: "short" })}</span>)}</div>
      <div className="grid grid-cols-7 gap-y-0.5">{Array.from({ length: count }, (_, index) => {
        const date = new Date(month.getFullYear(), month.getMonth(), index + 1), day = isoDay(date);
        const inside = !!(from || to) && (!from || day >= from) && day <= (to || today), edge = inside && (day === from || day === to);
        return <span key={day} style={index ? undefined : { gridColumnStart: blank + 1 }} className={`${inside ? "bg-primary/15" : ""} ${day === from ? "rounded-l-field" : ""} ${day === to ? "rounded-r-field" : ""}`}>
          <button type="button" disabled={day > today} aria-pressed={inside} aria-current={day === today ? "date" : undefined} aria-label={date.toLocaleDateString(tag(locale), { day: "numeric", month: "long", weekday: "long" })} onClick={() => touch(day)}
            className={`tabular h-8 w-full rounded-field text-sm disabled:opacity-35 max-md:h-10 ${edge ? "bg-primary font-semibold text-primary-content" : day === today ? "font-semibold outline-1 -outline-offset-1 outline-primary" : "enabled:hover:bg-base-content/10"}`}>{index + 1}</button></span>;
      })}</div>
    </div>
  );
}
