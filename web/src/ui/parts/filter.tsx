import { ArrowDownWideNarrow, CalendarClock, ChevronDown, CircleDot, Building2, Search, Tag, User, X, Check, type IconNode } from "lucide";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "wouter";
import { useS, useWs, type Filter } from "../data";
import { Icon, MenuItem, MenuTitle, Popover } from "./base";
import { LabelOptions, Options, PeopleOptions } from "./pickers";

const LISTS = ["who", "label", "org"] as const;
const SINGLES = ["q", "due", "status", "sort"] as const;

/** Filters live in the address, so a filtered view can be bookmarked or sent to a colleague. */
export function useFilter() {
  const [params, setParams] = useSearchParams();
  const text = params.toString();
  const filter = useMemo<Filter>(() => ({
    ...Object.fromEntries(LISTS.map((key) => [key, params.get(key)?.split(",").filter(Boolean)])),
    ...Object.fromEntries(SINGLES.map((key) => [key, params.get(key) ?? undefined])),
  }), [text]);
  const set = (patch: Partial<Filter>) => setParams((old) => {
    const next = new URLSearchParams(old);
    for (const [key, value] of Object.entries(patch)) { const flat = Array.isArray(value) ? value.join(",") : value; if (flat) next.set(key, String(flat)); else next.delete(key); }
    return next;
  }, { replace: true });
  const active = !!(filter.q || filter.due || filter.status || LISTS.some((key) => filter[key]?.length));
  return { filter, set, active, clear: () => set({ q: "", who: [], label: [], org: [], due: "", status: "" }) };
}

export function Chip({ icon, name, value, children, onClear, width }: { width?: number; icon: IconNode; name: string; value?: string; children: (close: () => void) => ReactNode; onClear?: () => void }) {
  const s = useS();
  return (
    <span className={`flex h-8 shrink-0 items-center rounded-field text-sm max-md:h-10 ${value ? "bg-base-100 font-medium shadow-card" : "hover:bg-base-content/[.06]"}`}>
      <Popover label={name} width={width} button={(props) => (
        <button type="button" className={`flex h-full items-center gap-1.5 rounded-field pl-2.5 ${value ? "pr-1" : "pr-2"}`} {...props}>
          <Icon of={icon} size={16} className="opacity-70" /><span className="max-w-44 truncate">{value ?? name}</span>{!value && <Icon of={ChevronDown} size={14} className="opacity-60" />}
        </button>
      )}>{children}</Popover>
      {value && onClear && <button type="button" className="grid h-full w-7 place-items-center rounded-field text-muted hover:text-base-content" aria-label={`${s.remove}: ${name}`} onClick={onClear}><Icon of={X} size={14} /></button>}
    </span>
  );
}

export const several = (names: (string | undefined)[]) => (names.length ? (names.length > 1 ? `${names[0] ?? ""} +${names.length - 1}` : names[0]) : undefined);

export function FilterBar({ sorts, defaultSort, statuses, dates = true, count, total, children }: { dates?: boolean; sorts: string[]; defaultSort: string; statuses?: boolean; count?: number; total?: number; children?: ReactNode }) {
  const s = useS();
  const { ws, member } = useWs();
  const { filter, set, active, clear } = useFilter();
  const [text, setText] = useState(filter.q ?? "");
  useEffect(() => { if (!filter.q) setText(""); }, [filter.q]);
  useEffect(() => { if (text === (filter.q ?? "")) return; const timer = setTimeout(() => set({ q: text }), 250); return () => clearTimeout(timer); }, [text]);
  const dues: Record<string, string> = { overdue: s.overdue, today: s.dueToday, week: s.dueWeek, any: s.dueAny, none: s.dueNone };
  const states: Record<string, string> = { open: s.stOpen, done: s.stDone, cancelled: s.stCancelled, all: s.stAll };
  const orders: Record<string, string> = { position: s.soPosition, activity: s.soActivity, moved: s.soMoved, due: s.soDue, created: s.soCreated, title: s.soTitle };
  const sort = filter.sort ?? defaultSort;
  return (
    <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none] max-md:-mx-4 max-md:px-4" role="group" aria-label={s.filters}>
      <label className="flex h-8 w-40 shrink-0 items-center gap-1.5 rounded-field bg-base-100 px-2.5 shadow-card max-md:h-10 max-md:w-36">
        <Icon of={Search} size={16} className="text-muted" /><input type="search" className="w-full min-w-0 bg-transparent text-sm outline-none" placeholder={s.searchShort} aria-label={s.searchShort} value={text} onChange={(event) => setText(event.target.value)} />
      </label>
      <Chip icon={User} name={s.person} value={several((filter.who ?? []).map((id) => (id === "none" ? s.nobody : member(id)?.name)))} onClear={() => set({ who: [] })}>{() => <PeopleOptions withNobody title={s.person} chosen={filter.who ?? []} onChange={(who) => set({ who })} />}</Chip>
      {dates && <Chip icon={CalendarClock} name={s.date} value={filter.due && dues[filter.due]} onClear={() => set({ due: "" })}>{(close) => <Options title={s.date} chosen={filter.due ? [filter.due] : []} options={Object.entries(dues).map(([id, name]) => ({ id, text: name }))} onToggle={(due) => { set({ due: due === filter.due ? "" : due }); close(); }} />}</Chip>}
      {ws.labels.length > 0 && <Chip icon={Tag} name={s.label} value={several((filter.label ?? []).map((id) => ws.labels.find((item) => item.id === id)?.name))} onClear={() => set({ label: [] })}>{() => <LabelOptions chosen={filter.label ?? []} onChange={(label) => set({ label })} />}</Chip>}
      {ws.organizations.length > 0 && <Chip icon={Building2} name={s.organization} value={several((filter.org ?? []).map((id) => ws.organizations.find((item) => item.id === id)?.name))} onClear={() => set({ org: [] })}>
        {() => <Options title={s.organization} chosen={filter.org ?? []} options={ws.organizations.map((item) => ({ id: item.id, text: item.name }))} onToggle={(id) => { const old = filter.org ?? []; set({ org: old.includes(id) ? old.filter((item) => item !== id) : [...old, id] }); }} />}</Chip>}
      {statuses && <Chip icon={CircleDot} name={s.status} value={states[filter.status ?? "open"]}>{(close) => <Options title={s.status} chosen={[filter.status ?? "open"]} options={Object.entries(states).map(([id, name]) => ({ id, text: name }))} onToggle={(status) => { set({ status: status === "open" ? "" : status }); close(); }} />}</Chip>}
      {active && <button type="button" className="btn btn-ghost btn-sm max-md:btn-md shrink-0 font-medium" onClick={clear}>{s.clearAll}</button>}
      <span className="min-w-2 flex-1" />
      {count !== undefined && <span className="tabular shrink-0 px-1 text-xs text-muted" aria-live="polite">{total !== undefined && total !== count ? s.countSome(count, total) : s.count(count)}</span>}
      {sorts.length > 1 && <Popover align="end" label={s.sort} width={208} button={(props) => <button type="button" className="flex h-8 shrink-0 items-center gap-1.5 rounded-field px-2.5 text-sm hover:bg-base-content/[.06] max-md:h-10" {...props}><Icon of={ArrowDownWideNarrow} size={16} className="opacity-70" />{orders[sort]}</button>}>
        {(close) => <><MenuTitle>{s.sort}</MenuTitle>{sorts.map((id) => <MenuItem key={id} active={id === sort} hint={id === sort ? <Icon of={Check} size={16} /> : undefined} onClick={() => { set({ sort: id === defaultSort ? "" : id }); close(); }}>{orders[id]}</MenuItem>)}</>}
      </Popover>}
      {children}
    </div>
  );
}
