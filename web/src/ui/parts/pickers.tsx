import { Bell, Building2, Check, Plus, User } from "lucide";
import { useState, type ReactNode } from "react";
import type { Card, Contact } from "../api";
import { useLocale, useMe, useS, useSend, useWs } from "../data";
import { Avatar, Icon, MenuItem, MenuTitle, Select, Swatches } from "./base";
import { addDays, fold, isoDay, startOfDay, tag } from "./dates";

type Option = { id: string; text: string; icon?: ReactNode; hint?: ReactNode };
/** A searchable list. One tap toggles; `onCreate` offers to add what was typed. */
export function Options({ title, options, chosen, onToggle, onCreate, footer }: { title: string; options: Option[]; chosen: string[]; onToggle: (id: string) => void; onCreate?: (text: string) => void; footer?: ReactNode }) {
  const s = useS();
  const [text, setText] = useState("");
  const words = fold(text.trim());
  const shown = options.filter((option) => fold(option.text).includes(words));
  const exact = options.some((option) => fold(option.text) === words);
  return (
    <>
      <MenuTitle>{title}</MenuTitle>
      {(options.length > 7 || onCreate) && <input autoFocus={matchMedia("(hover: hover)").matches} className="input input-sm mx-1 mb-1 w-[calc(100%-.5rem)] max-md:input-md" placeholder={s.find} aria-label={s.find} value={text} onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => { if (event.key !== "Enter") return; event.preventDefault(); if (shown.length && (exact || !onCreate)) onToggle(shown[0].id); else if (words && !exact) onCreate?.(text.trim()); setText(""); }} />}
      {shown.map((option) => <MenuItem key={option.id} icon={option.icon} active={chosen.includes(option.id)} onClick={() => onToggle(option.id)} hint={chosen.includes(option.id) ? <Icon of={Check} size={16} /> : option.hint}>{option.text}</MenuItem>)}
      {onCreate && words && !exact && <MenuItem icon={<Icon of={Plus} />} onClick={() => { onCreate(text.trim()); setText(""); }}>{s.createNamed(text.trim())}</MenuItem>}
      {!shown.length && !(onCreate && words) && <p className="px-2.5 py-2 text-muted">{s.none}</p>}
      {footer}
    </>
  );
}
const toggled = (list: string[], id: string) => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]);

export function PeopleOptions({ title, chosen, onChange, withNobody }: { title: string; chosen: string[]; onChange: (ids: string[]) => void; withNobody?: boolean }) {
  const { ws } = useWs();
  const s = useS();
  const { user } = useMe();
  // You first: assigning yourself is the most frequent choice.
  const people = [...ws.members].sort((a, b) => Number(b.id === user.id) - Number(a.id === user.id));
  return <Options title={title} chosen={chosen} onToggle={(id) => onChange(toggled(chosen, id))} options={[
    ...(withNobody ? [{ id: "none", text: s.nobody, icon: <Icon of={User} size={20} className="text-muted" /> }] : []),
    ...people.map((person) => ({ id: person.id, text: person.id === user.id ? `${person.name} (${s.you})` : person.name, icon: <Avatar {...person} /> })),
  ]} />;
}

export function LabelOptions({ chosen, onChange, canCreate }: { chosen: string[]; onChange: (ids: string[]) => void; canCreate?: boolean }) {
  const { ws } = useWs();
  const s = useS();
  const send = useSend();
  const [draft, setDraft] = useState<{ name: string; color: string } | null>(null);
  if (draft) return (
    <form className="space-y-3 p-2" onSubmit={async (event) => { event.preventDefault(); event.stopPropagation(); const made = await send<{ id: string }>("POST", "/labels", draft); if (made) { onChange([...chosen, made.id]); setDraft(null); } }}>
      <input autoFocus required maxLength={60} className="input w-full" aria-label={s.name} placeholder={s.name} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
      <Swatches label={s.color} value={draft.color} onChange={(color) => setDraft({ ...draft, color })} />
      <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost btn-sm" onClick={() => setDraft(null)}>{s.cancel}</button><button className="btn btn-primary btn-sm">{s.create}</button></div>
    </form>
  );
  return <Options title={s.labels} chosen={chosen} onToggle={(id) => onChange(toggled(chosen, id))} onCreate={canCreate ? (name) => setDraft({ name, color: "sky" }) : undefined}
    options={ws.labels.map((label) => ({ id: label.id, text: label.name, icon: <span data-hue={label.color} className="tint-dot size-4 rounded-selector" /> }))}
    footer={canCreate && <MenuItem icon={<Icon of={Plus} />} onClick={() => setDraft({ name: "", color: "sky" })}>{s.newLabel}</MenuItem>} />;
}

export function OrganizationOptions({ chosen, onChoose, onCreate }: { chosen: string | null; onChoose: (id: string | null) => void; onCreate?: (name: string) => void }) {
  const { ws } = useWs();
  const s = useS();
  return <Options title={s.organization} chosen={chosen ? [chosen] : []} onToggle={(id) => onChoose(id === chosen ? null : id)} onCreate={onCreate}
    options={ws.organizations.map((item) => ({ id: item.id, text: item.name, icon: <Icon of={Building2} className="text-muted" /> }))} />;
}

/** The institution's own people and those without one. While no institution is chosen, everybody. */
export function ContactOptions({ organizationId, chosen, onChoose }: { organizationId: string | null; chosen: string | null; onChoose: (contact: Pick<Contact, "id" | "organizationId"> | null) => void }) {
  const { ws } = useWs();
  const s = useS();
  const send = useSend();
  const people = ws.contacts.filter((item) => !organizationId || !item.organizationId || item.organizationId === organizationId);
  const under = (item: Contact) => (organizationId ? item.title : ws.organizations.find((other) => other.id === item.organizationId)?.name ?? item.title);
  return <Options title={s.contact} chosen={chosen ? [chosen] : []} onToggle={(id) => onChoose(id === chosen ? null : people.find((item) => item.id === id) ?? null)}
    onCreate={async (name) => { const made = await send<{ id: string }>("POST", "/contacts", { name, organizationId }); if (made) onChoose({ id: made.id, organizationId }); }}
    options={people.map((item) => ({ id: item.id, text: item.name, icon: <Avatar {...item} />, hint: under(item) ? <span className="max-w-28 truncate text-xs text-muted">{under(item)}</span> : undefined }))} />;
}

/** Every column of every board, the card's own board first. The keyboard and touch way to do what dragging does. */
export function ColumnOptions({ boardId, columnId, onChoose, title }: { boardId: string; columnId?: string; onChoose: (columnId: string, boardId: string) => void; title: string }) {
  const { ws } = useWs();
  const boards = [...ws.boards].sort((a, b) => Number(b.id === boardId) - Number(a.id === boardId));
  return (
    <>
      <MenuTitle>{title}</MenuTitle>
      {boards.map((board) => (
        <div key={board.id}>
          {boards.length > 1 && <h4 data-hue={board.color} className="mt-1 flex items-center gap-2 px-2.5 py-1 font-medium"><span className="tint-dot size-2.5 rounded-[3px]" />{board.name}</h4>}
          {board.columns.map((column) => <MenuItem key={column.id} active={column.id === columnId} onClick={() => onChoose(column.id, board.id)} hint={column.id === columnId ? <Icon of={Check} size={16} /> : undefined}>{column.name}</MenuItem>)}
        </div>
      ))}
    </>
  );
}

export type DueValue = { dueAt: string | null; dueHasTime: boolean; startAt?: string | null; remindMinutes?: number | null };
const clock = (value: string) => { const date = new Date(value); return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`; };
/** A date without a time is kept as 09:00 local, so its reminder arrives in the morning and not at midnight. */
const at = (day: string, time: string) => new Date(`${day}T${time || "09:00"}`).toISOString();

export function DateForm({ value, onChange, onDone, full, start: withStart = full }: { value: DueValue; onChange: (value: DueValue) => void; onDone: () => void; /** With a reminder, saved by the button. */ full?: boolean; start?: boolean }) {
  const s = useS();
  const locale = useLocale();
  const [day, setDay] = useState(value.dueAt ? isoDay(new Date(value.dueAt)) : "");
  const [time, setTime] = useState(value.dueAt && value.dueHasTime ? clock(value.dueAt) : "");
  const [start, setStart] = useState(value.startAt ? isoDay(new Date(value.startAt)) : "");
  const [remind, setRemind] = useState(value.remindMinutes ?? -1);
  const today = startOfDay();
  const monday = addDays(today, ((8 - today.getDay()) % 7) || 7);
  const quick = [{ text: s.today, date: today }, { text: s.tomorrow, date: addDays(today, 1) }, { text: monday.toLocaleDateString(tag(locale), { weekday: "long" }), date: monday }];
  const save = (day: string, time: string) => {
    if (!day) return;
    onChange({ dueAt: at(day, time), dueHasTime: !!time, ...(withStart ? { startAt: start && start <= day ? new Date(`${start}T00:00`).toISOString() : null } : {}), ...(full ? { remindMinutes: remind < 0 ? null : remind } : {}) });
    onDone();
  };
  // Never open this inside another form: browsers do not report the sending of a form within a form, and the page would reload.
  return (
    <form className="space-y-3 p-2" onSubmit={(event) => { event.preventDefault(); event.stopPropagation(); save(day, time); }}>
      <div className="flex flex-wrap gap-1.5">{quick.map((item) => <button key={item.text} type="button" className="btn btn-sm max-md:btn-md flex-1" onClick={() => (full ? setDay(isoDay(item.date)) : save(isoDay(item.date), time))}>{item.text}</button>)}</div>
      <div className="grid grid-cols-[1fr_6.75rem] gap-2">
        <label className="text-xs font-medium">{s.dueDate}<input required type="date" className="input mt-1 w-full" value={day} onChange={(event) => setDay(event.target.value)} /></label>
        <label className="text-xs font-medium">{s.time}<input type="time" className="input mt-1 w-full" value={time} onChange={(event) => setTime(event.target.value)} /></label>
      </div>
      {full && <>
        {withStart && <label className="block text-xs font-medium">{s.startDate} <span className="font-normal text-muted">({s.optional})</span><input type="date" max={day || undefined} className="input mt-1 w-full" value={start} onChange={(event) => setStart(event.target.value)} /></label>}
        <label className="block text-xs font-medium"><span className="flex items-center gap-1.5"><Icon of={Bell} size={14} />{s.reminder}</span>
          <Select className="mt-1 w-full" value={remind} onChange={(event) => setRemind(Number(event.target.value))}>
            {([[-1, s.remNone], [0, s.remAt], [15, s.rem15], [60, s.rem60], [180, s.rem180], [1440, s.rem1440], [2880, s.rem2880]] as const).map(([minutes, text]) => <option key={minutes} value={minutes}>{text}</option>)}
          </Select>
          {!time && remind >= 0 && <span className="mt-1 block font-normal text-muted">{s.remDateOnly}</span>}
        </label>
      </>}
      <div className="flex justify-between gap-2">
        {value.dueAt ? <button type="button" className="btn btn-ghost btn-sm text-error" onClick={() => { onChange({ dueAt: null, dueHasTime: false, startAt: null, remindMinutes: null }); onDone(); }}>{s.removeDate}</button> : <span />}
        <button className="btn btn-primary btn-sm">{s.save}</button>
      </div>
    </form>
  );
}
export type { Card };
