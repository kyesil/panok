import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { CalendarRange, Layers, ListFilter, Search, User } from "lucide";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "wouter";
import { EVENT_KINDS, type EventKind } from "../../lib/steps";
import { get, type Activity } from "../api";
import { errorText, useLocale, useS, useWs } from "../data";
import { ActivityRow } from "../parts/activity";
import { Empty, Icon, MenuItem, MenuTitle, Rows } from "../parts/base";
import { addDays, dayDistance, isoDay, startOfDay, tag } from "../parts/dates";
import { Chip, several } from "../parts/filter";
import { Options, PeopleOptions } from "../parts/pickers";
import { Head } from "./head";

const KINDS = Object.keys(EVENT_KINDS) as EventKind[];
const KEYS = ["q", "who", "board", "kind", "from", "to"] as const;
type Key = (typeof KEYS)[number];
/** A day as it is written in the address, at its first moment here. */
const dayOf = (value: string) => { const date = new Date(`${value}T00:00`); return Number.isNaN(date.getTime()) ? null : date; };

/** Everything that happened in the workspace, by when, by whom, where and what. */
export function EventsView() {
  const s = useS();
  const locale = useLocale();
  const { id, ws, member, board } = useWs();
  // In the address, so that what was found can be sent to a colleague.
  const [params, setParams] = useSearchParams();
  const value = (key: Key) => params.get(key) ?? "";
  const list = (key: Key) => value(key).split(",").filter(Boolean);
  const set = (patch: Partial<Record<Key, string>>) => setParams((old) => {
    const next = new URLSearchParams(old);
    for (const [key, text] of Object.entries(patch)) { if (text) next.set(key, text); else next.delete(key); }
    return next;
  }, { replace: true });
  const [text, setText] = useState(value("q"));
  useEffect(() => { if (!value("q")) setText(""); }, [value("q")]);
  // Asks once someone has stopped typing.
  useEffect(() => { if (text.trim() === value("q")) return; const timer = setTimeout(() => set({ q: text.trim() }), 350); return () => clearTimeout(timer); }, [text]);
  const active = KEYS.some((key) => value(key));
  const from = dayOf(value("from")), to = dayOf(value("to"));
  const query = String(new URLSearchParams(Object.entries({
    q: value("q"), actorIds: value("who"), boardIds: value("board"), kinds: value("kind"), from: from?.toISOString() ?? "", to: to ? addDays(to, 1).toISOString() : "",
  }).filter(([, one]) => one)));
  const found = useInfiniteQuery({
    queryKey: ["activity", id, "events", query], initialPageParam: 0, placeholderData: keepPreviousData,
    queryFn: ({ pageParam }) => get<{ items: Activity[]; more: boolean }>(`/w/${id}/events?${query}${pageParam ? `&before=${pageParam}` : ""}`),
    getNextPageParam: (page) => (page.more ? page.items.at(-1)!.id : undefined),
  });
  const days = useMemo(() => {
    const groups: { day: string; items: Activity[] }[] = [];
    for (const item of found.data?.pages.flatMap((page) => page.items) ?? []) { const day = isoDay(new Date(item.createdAt)); if (groups.at(-1)?.day === day) groups.at(-1)!.items.push(item); else groups.push({ day, items: [item] }); }
    return groups;
  }, [found.data]);
  const dayName = (day: string) => {
    const date = dayOf(day)!, away = dayDistance(date);
    return away === 0 ? s.today : away === -1 ? s.yesterday : date.toLocaleDateString(tag(locale), { weekday: "long", day: "numeric", month: "long", ...(date.getFullYear() !== new Date().getFullYear() && { year: "numeric" }) });
  };
  const short = (date: Date) => date.toLocaleDateString(tag(locale), { day: "numeric", month: "short", ...(date.getFullYear() !== new Date().getFullYear() && { year: "numeric" }) });
  const today = isoDay(startOfDay()), back = (count: number) => isoDay(addDays(startOfDay(), 1 - count));
  const ranges = [{ name: s.today, from: today }, { name: s.lastDays, from: back(7) }, { name: s.last30Days, from: back(30) }].map((range) => ({ ...range, on: value("from") === range.from && value("to") === today }));
  const range = ranges.find((one) => one.on)?.name ?? (from && to ? (from.getTime() === to.getTime() ? short(from) : `${short(from)} – ${short(to)}`) : from ? s.sinceDay(short(from)) : to ? s.untilDay(short(to)) : undefined);
  const toggle = (key: Key, one: string) => set({ [key]: (list(key).includes(one) ? list(key).filter((item) => item !== one) : [...list(key), one]).join(",") });
  return (
    <>
      <Head title={s.events} action={null}>
        <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none] max-md:-mx-2.5 max-md:flex-wrap max-md:px-2.5" role="group" aria-label={s.filters}>
          <label className="flex h-8 w-72 shrink-0 items-center gap-1.5 rounded-field bg-base-100 px-2.5 shadow-card max-md:h-10 max-md:w-full">
            <Icon of={Search} size={16} className="text-muted" /><input type="search" maxLength={200} className="w-full min-w-0 bg-transparent text-sm outline-none" placeholder={s.findEvents} aria-label={s.findEvents} value={text} onChange={(event) => setText(event.target.value)} />
          </label>
          <Chip icon={CalendarRange} name={s.dateRange} value={range} onClear={() => set({ from: "", to: "" })}>{(close) => <>
            <MenuTitle>{s.dateRange}</MenuTitle>
            {ranges.map((one) => <MenuItem key={one.name} active={one.on} onClick={() => { set({ from: one.from, to: today }); close(); }}>{one.name}</MenuItem>)}
            <div className="grid grid-cols-2 gap-2 px-2.5 pt-2 pb-2.5">
              <label className="text-xs font-medium">{s.fromDay}<input type="date" max={value("to") || undefined} className="input input-sm mt-1 w-full px-2" value={value("from")} onChange={(event) => set({ from: event.target.value })} /></label>
              <label className="text-xs font-medium">{s.toDay}<input type="date" min={value("from") || undefined} className="input input-sm mt-1 w-full px-2" value={value("to")} onChange={(event) => set({ to: event.target.value })} /></label>
            </div></>}</Chip>
          {ws.members.length > 1 && <Chip icon={User} name={s.person} value={several(list("who").map((one) => member(one)?.name))} onClear={() => set({ who: "" })}>{() => <PeopleOptions title={s.person} chosen={list("who")} onChange={(who) => set({ who: who.join(",") })} />}</Chip>}
          {ws.boards.length > 1 && <Chip icon={Layers} name={s.board} value={several(list("board").map((one) => board(one)?.name))} onClear={() => set({ board: "" })}>{() => <Options title={s.board} chosen={list("board")} options={ws.boards.map((one) => ({ id: one.id, text: one.name }))} onToggle={(one) => toggle("board", one)} />}</Chip>}
          <Chip icon={ListFilter} name={s.eventKind} value={several(KINDS.filter((kind) => list("kind").includes(kind)).map((kind) => s.eventKinds[kind]))} onClear={() => set({ kind: "" })}>{() => <Options title={s.eventKind} chosen={list("kind")} options={KINDS.map((kind) => ({ id: kind, text: s.eventKinds[kind] }))} onToggle={(kind) => toggle("kind", kind)} />}</Chip>
          {active && <button type="button" className="btn btn-ghost btn-sm max-md:btn-md shrink-0 font-medium" onClick={() => { setText(""); set(Object.fromEntries(KEYS.map((key) => [key, ""]))); }}>{s.clearAll}</button>}
        </div>
      </Head>
      <div className={`max-w-3xl px-2.5 pb-10 transition-opacity md:px-6 ${found.isPlaceholderData ? "opacity-60" : ""}`} aria-busy={found.isFetching}>
        {found.error && !found.data ? <Empty title={errorText(s, found.error)}><button type="button" className="btn" onClick={() => void found.refetch()}>{s.retry}</button></Empty>
          : !found.data ? <Rows count={8} /> : !days.length ? <Empty title={active ? s.eventsNone : s.noActivity} />
          : days.map(({ day, items }) => <section key={day} className="mb-4"><h2 className="mb-1 px-2 font-semibold">{dayName(day)}</h2><ul>{items.map((item) => <ActivityRow key={item.id} item={item} />)}</ul></section>)}
        {found.hasNextPage && <div className="mt-4 text-center"><button type="button" className="btn" disabled={found.isFetchingNextPage} onClick={() => void found.fetchNextPage()}>{s.showMore}</button></div>}
      </div>
    </>
  );
}
