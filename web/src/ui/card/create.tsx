import { Building2, CalendarClock, ChevronDown, Tag, User, UserPlus } from "lucide";
import { useState } from "react";
import { useLocale, useMe, useS, useSend, useSetPrefs, useWs, useOpenCard } from "../data";
import { Avatar, Avatars, Dialog, DialogHead, Grow, Icon, Popover } from "../parts/base";
import { LabelChips } from "../parts/card";
import { dueText } from "../parts/dates";
import { ColumnOptions, DateForm, LabelOptions, Options, OrganizationOptions, PeopleOptions, type DueValue } from "../parts/pickers";
import { toast } from "../parts/toast";

/** "+ Kart" from anywhere: a title is enough, the rest is one tap each. */
export function NewCard({ boardId, day, organizationId: startOrganization, onClose }: { boardId?: string; day?: string; organizationId?: string; onClose: () => void }) {
  const s = useS();
  const locale = useLocale();
  const { ws, member, board, column } = useWs();
  const { user } = useMe();
  const { open } = useOpenCard();
  const setPrefs = useSetPrefs();
  const send = useSend();
  const [cardId] = useState(() => crypto.randomUUID());
  const first = board(boardId ?? "") ?? ws.boards.find((item) => item.id === user.prefs[`lastBoard:${ws.id}`]) ?? ws.boards[0];
  const [where, setWhere] = useState({ boardId: first?.id ?? "", columnId: (first?.columns.find((item) => item.kind === "normal") ?? first?.columns[0])?.id ?? "" });
  const [title, setTitle] = useState("");
  const [assigneeIds, setAssignees] = useState<string[]>([]);
  const [labelIds, setLabels] = useState<string[]>([]);
  const [organizationId, chooseOrganization] = useState<string | null>(startOrganization ?? null);
  const [contactId, setContact] = useState<string | null>(null);
  const setOrganization = (id: string | null) => { chooseOrganization(id); setContact(null); };
  const [due, setDue] = useState<DueValue>({ dueAt: day ? new Date(`${day}T09:00`).toISOString() : null, dueHasTime: false, remindMinutes: null });
  const [busy, setBusy] = useState(false);
  const chip = "btn btn-sm max-md:btn-md font-medium max-w-full";
  return (
    <Dialog label={s.newCard} onClose={onClose} size="max-w-lg">
      <DialogHead title={s.addCard} onClose={onClose} />
      {/* Only the title is inside the form: the date and label pickers hold forms of their own, and browsers do not report the sending of a form within a form. */}
      <div className="px-5 pb-5">
      <form id="new-card" onSubmit={async (event) => {
        event.preventDefault();
        if (!title.trim() || busy) return;
        setBusy(true);
        const made = await send<{ id: string }>("POST", "/cards", { id: cardId, columnId: where.columnId, title: title.trim(), assigneeIds, labelIds, organizationId, contactId, dueAt: due.dueAt, dueHasTime: due.dueHasTime, remindMinutes: due.remindMinutes });
        setBusy(false);
        if (!made) return;
        void setPrefs({ [`lastBoard:${ws.id}`]: where.boardId });
        onClose();
        toast({ text: `${title.trim()} · ${column(where.columnId)?.name}`, action: { label: s.addDetails, run: () => open(made.id) } });
      }}>
        <Grow autoFocus required maxLength={300} aria-label={s.cardTitle} placeholder={s.cardTitle} value={title} className="textarea min-h-12 py-2.5 text-base" onChange={(event) => setTitle(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.form!.requestSubmit(); } }} />
      </form>
        <div className="mt-3 flex flex-wrap gap-2">
          <Popover label={s.column} button={(props) => <button type="button" className={chip} data-hue={board(where.boardId)?.color} {...props}><span className="tint-dot size-2.5 rounded-[3px]" /><span className="truncate">{board(where.boardId)?.name} · {column(where.columnId)?.name}</span><Icon of={ChevronDown} size={14} /></button>}>{(shut) => <ColumnOptions title={s.column} boardId={where.boardId} columnId={where.columnId} onChoose={(columnId, boardId) => { setWhere({ boardId, columnId }); shut(); }} />}</Popover>
          <Popover label={s.assignees} button={(props) => <button type="button" className={chip} {...props}>{assigneeIds.length ? <Avatars size={20} people={assigneeIds.map((id) => member(id)!)} /> : <Icon of={UserPlus} size={16} />}{assigneeIds.length === 1 ? member(assigneeIds[0])?.name : s.assign}</button>}>{() => <PeopleOptions title={s.assignees} chosen={assigneeIds} onChange={setAssignees} />}</Popover>
          {!assigneeIds.length && <button type="button" className={chip} onClick={() => setAssignees([user.id])}>{s.assignMe}</button>}
          <Popover label={s.dueDate} width={292} button={(props) => <button type="button" className={chip} {...props}><Icon of={CalendarClock} size={16} />{due.dueAt ? dueText(locale, s, due) : s.date}</button>}>{(shut) => <DateForm full start={false} value={due} onChange={setDue} onDone={shut} />}</Popover>
          <Popover label={s.organization} button={(props) => <button type="button" className={chip} {...props}><Icon of={Building2} size={16} /><span className="truncate">{ws.organizations.find((item) => item.id === organizationId)?.name ?? s.organization}</span></button>}>
            {(shut) => <OrganizationOptions chosen={organizationId} onChoose={(id) => { setOrganization(id); shut(); }} onCreate={async (name) => { const made = await send<{ id: string }>("POST", "/organizations", { name }); if (made) { setOrganization(made.id); shut(); } }} />}</Popover>
          {organizationId && <Popover label={s.contact} button={(props) => <button type="button" className={chip} {...props}><Icon of={User} size={16} /><span className="truncate">{ws.contacts.find((item) => item.id === contactId)?.name ?? s.contact}</span></button>}>
            {(shut) => <Options title={s.contact} chosen={contactId ? [contactId] : []} options={ws.contacts.filter((item) => item.organizationId === organizationId).map((item) => ({ id: item.id, text: item.name, icon: <Avatar {...item} /> }))} onToggle={(id) => { setContact(id === contactId ? null : id); shut(); }}
              onCreate={async (name) => { const made = await send<{ id: string }>("POST", `/organizations/${organizationId}/contacts`, { name }); if (made) { setContact(made.id); shut(); } }} />}</Popover>}
          <Popover label={s.labels} button={(props) => <button type="button" className={chip} {...props}>{labelIds.length ? <LabelChips ids={labelIds} max={3} /> : <><Icon of={Tag} size={16} />{s.labels}</>}</button>}>{() => <LabelOptions canCreate chosen={labelIds} onChange={setLabels} />}</Popover>
        </div>
        <div className="mt-5 flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={onClose}>{s.cancel}</button><button form="new-card" className="btn btn-primary" disabled={!title.trim() || busy || !where.columnId}>{s.addCard}</button></div>
      </div>
    </Dialog>
  );
}
