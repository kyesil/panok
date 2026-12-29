import { Ban, Check, ChevronLeft, ChevronRight, Plus } from "lucide";
import { useMemo } from "react";
import { useSearchParams } from "wouter";
import type { Card } from "../api";
import { errorText, useCards, useLocale, useNow, useOpenCard, useS, useWs } from "../data";
import { Empty, Icon, IconButton, Rows } from "../parts/base";
import { CardRow, CardRows } from "../parts/card";
import { addDays, isLate, isoDay, startOfDay, tag } from "../parts/dates";
import { FilterBar, useFilter } from "../parts/filter";
import { ListOrCalendar } from "./cards";
import { Head, useShell } from "./head";

export function CalendarView() {
  const s = useS();
  const locale = useLocale();
  const { newCard } = useShell();
  const { board, column } = useWs();
  const { open } = useOpenCard();
  const { filter } = useFilter();
  useNow();
  // The day lives in the address: coming back from a card, or sending the link, shows the same day.
  const [params, setParams] = useSearchParams();
  const asked = params.get("day") ?? "";
  const chosen = /^\d{4}-\d\d-\d\d$/.test(asked) && !Number.isNaN(+new Date(`${asked}T12:00`)) ? asked : isoDay(startOfDay());
  const setChosen = (day: string) => setParams((old) => { const next = new URLSearchParams(old); next.set("day", day); return next; }, { replace: true });
  const month = useMemo(() => { const day = startOfDay(`${chosen}T12:00`); day.setDate(1); return day; }, [chosen.slice(0, 7)]);
  const first = addDays(month, -((month.getDay() + 6) % 7));
  const weeks = Math.ceil(((month.getDay() + 6) % 7 + new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) / 7);
  const days = Array.from({ length: weeks * 7 }, (_, index) => addDays(first, index));
  const { data, error, refetch } = useCards({ ...filter, status: filter.status ?? "all", due: "any", sort: "due", limit: 1000, dueFrom: first.toISOString(), dueTo: addDays(first, weeks * 7).toISOString() });
  const byDay = useMemo(() => {
    const map = new Map<string, Card[]>();
    for (const card of data?.cards ?? []) {
      const end = startOfDay(card.dueAt!);
      let day = card.startAt ? startOfDay(card.startAt) : end;
      if (day < first) day = first;
      for (; day <= end; day = addDays(day, 1)) { const key = isoDay(day); map.set(key, [...(map.get(key) ?? []), card]); }
    }
    return map;
  }, [data, month]);
  const go = (step: number) => { const next = new Date(month.getFullYear(), month.getMonth() + step, 1); setChosen(isoDay(next)); };
  const list = byDay.get(chosen) ?? [];
  const today = isoDay(new Date());
  return (
    <>
      <Head title={s.calendar} tools={<ListOrCalendar value="calendar" />}>
        <FilterBar dates={false} sorts={[]} defaultSort="due" />
        <div className="flex items-center gap-1"><h2 className="mr-2 min-w-40 text-lg font-semibold first-letter:uppercase">{month.toLocaleDateString(tag(locale), { month: "long", year: "numeric" })}</h2>
          <IconButton of={ChevronLeft} label={s.prevMonth} onClick={() => go(-1)} /><IconButton of={ChevronRight} label={s.nextMonth} onClick={() => go(1)} />
          <button type="button" className="btn btn-ghost btn-sm max-md:btn-md" onClick={() => setChosen(today)}>{s.today}</button></div>
      </Head>
      <div className="px-2.5 pb-10 md:px-6">
        <div className="overflow-hidden rounded-box bg-base-100 shadow-card">
          <div className="grid grid-cols-7 border-b border-line text-xs font-medium text-muted">{days.slice(0, 7).map((day) => <span key={+day} className="px-2 py-2 max-md:text-center">{day.toLocaleDateString(tag(locale), { weekday: "short" })}</span>)}</div>
          <div className="grid grid-cols-7">
            {days.map((day, index) => {
              const key = isoDay(day);
              const cards = byDay.get(key) ?? [];
              const outside = day.getMonth() !== month.getMonth();
              return (
                <div key={key} className={`relative min-h-14 border-line p-1 md:min-h-28 ${index % 7 ? "border-l" : ""} ${index > 6 ? "border-t" : ""} ${key === chosen ? "bg-primary/[.07]" : outside ? "bg-base-200/50" : ""}`}>
                  <button type="button" aria-pressed={key === chosen} aria-label={`${day.toLocaleDateString(tag(locale), { day: "numeric", month: "long", weekday: "long" })}, ${s.count(cards.length)}`} className="absolute inset-0 focus-visible:-outline-offset-2" onClick={() => setChosen(key)} />
                  <span className={`tabular pointer-events-none relative inline-grid size-6 place-items-center rounded-full text-xs ${key === today ? "bg-primary font-semibold text-primary-content" : outside ? "text-muted" : "font-medium"}`}>{day.getDate()}</span>
                  <ul className="relative mt-0.5 space-y-0.5 max-md:hidden">{cards.slice(0, 3).map((card) => { const kind = column(card.columnId)?.kind; const done = kind !== "normal"; return <li key={card.id} data-hue={board(card.boardId)?.color}><button type="button" className={`tint block w-full truncate rounded-selector px-1.5 py-0.5 text-left text-[.8125rem] hover:brightness-97 ${done ? "" : "font-medium"} ${kind === "cancelled" ? "line-through decoration-1" : ""}`} onClick={() => open(card.id)}>{done && <Icon of={kind === "done" ? Check : Ban} size={12} className="mr-1 inline-block align-[-1px]" />}{!done && isLate(card) && <><span aria-hidden="true" className="font-bold text-error">! </span><span className="sr-only">{s.overdue}: </span></>}{card.dueHasTime && isoDay(new Date(card.dueAt!)) === key && <time className="font-normal">{new Date(card.dueAt!).toLocaleTimeString(tag(locale), { hour: "2-digit", minute: "2-digit" })} </time>}{card.title}</button></li>; })}
                    {cards.length > 3 && <li className="px-1.5 text-xs text-muted">{s.moreOnDay(cards.length - 3)}</li>}</ul>
                  {cards.length > 0 && <span className="pointer-events-none absolute inset-x-0 bottom-1.5 flex justify-center gap-0.5 md:hidden">{cards.slice(0, 3).map((card) => <span key={card.id} data-hue={board(card.boardId)?.color} className="tint-dot size-1.5 rounded-full" />)}</span>}
                </div>
              );
            })}
          </div>
        </div>
        <section className="mt-6">
          <header className="mb-2 flex items-center justify-between px-1"><h2 className="font-semibold first-letter:uppercase">{new Date(`${chosen}T12:00`).toLocaleDateString(tag(locale), { weekday: "long", day: "numeric", month: "long" })}</h2><button type="button" className="btn btn-ghost btn-sm max-md:btn-md" onClick={() => newCard({ day: chosen })}><Icon of={Plus} size={16} />{s.addCard}</button></header>
          {error && !data ? <Empty title={errorText(s, error)}><button type="button" className="btn" onClick={() => void refetch()}>{s.retry}</button></Empty> : !data ? <Rows count={2} /> : list.length ? <CardRows>{list.map((card) => <CardRow key={card.id} card={card} />)}</CardRows> : <p className="px-1 text-sm text-muted">{s.nothingOnDay}</p>}
        </section>
      </div>
    </>
  );
}
