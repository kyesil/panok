import { AlignLeft, Archive, ArchiveRestore, Building2, CalendarClock, ChevronDown, Ellipsis, Eye, EyeOff, GripVertical, Link as LinkIcon, ListChecks, MapPin, MessageSquare, Phone, Plus, Tag, Trash2, User, UserPlus, X, Mail } from "lucide";
import { monitorForElements } from "@atlaskit/pragmatic-drag-and-drop/adapter/element-adapter";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { api, ApiError, type CardDetail } from "../api";
import { queryClient, useCard, useCardActions, useLocale, useMarkRead, useMe, useOpenCard, useS, useSend, useWs, errorText } from "../data";
import { Avatar, Avatars, Bone, Confirm, Dialog, Empty, Grow, Icon, IconButton, MenuItem, MenuLine, Popover, useLeave, useUnsaved } from "../parts/base";
import { DoneRing, DueChip, LabelChips, mapsLink } from "../parts/card";
import { ago, dueText, isLate } from "../parts/dates";
import { Markdown } from "../parts/markdown";
import { ColumnOptions, DateForm, ContactOptions, LabelOptions, OrganizationOptions, PeopleOptions } from "../parts/pickers";
import { dropBefore, useSortable } from "../parts/sortable";
import { Unsaved } from "../parts/unsaved";
import { toast } from "../parts/toast";
import { Discussion } from "./comments";
import { Files, useFileDrop, useUploads } from "./files";

export function CardDialog({ id }: { id: string }) {
  const s = useS();
  const { close } = useOpenCard();
  const markRead = useMarkRead();
  const [asked, setAsked] = useState<{ until: number; seen: number } | null>(null);
  const { data: card, error } = useCard(id, !!asked);
  const answers = card?.comments.filter((comment) => comment.isAi).length ?? 0;
  // Read once it has really been seen, not when it was only asked for.
  useEffect(() => { if (card) markRead({ cardId: id }); }, [id, card?.comments.length]);
  useEffect(() => { if (asked && (answers > asked.seen || Date.now() > asked.until)) setAsked(null); }, [answers, asked, card]);
  return (
    <Dialog label={card?.title ?? s.loading} onClose={close} size="max-w-[60rem]" sheet>
      {card ? <Opened card={card} close={close} waiting={!!asked} onAsked={() => setAsked({ until: Date.now() + 120_000, seen: answers })} />
        : error ? <div className="p-6"><Empty title={errorText(s, error)}><button type="button" className="btn" onClick={close}>{s.close}</button></Empty></div>
        : <div className="space-y-4 p-6" aria-busy="true"><Bone className="h-7 w-2/3" /><Bone className="h-10 w-1/2" /><Bone className="h-40 w-full" /></div>}
    </Dialog>
  );
}

function Prop({ label, children }: { label: string; children: ReactNode }) {
  return <div className="min-w-0"><p className="mb-1 text-xs font-medium text-muted">{label}</p>{children}</div>;
}
const slot = "flex min-h-8 max-w-full items-center gap-1.5 rounded-field bg-base-200 px-2.5 py-1 text-left text-sm font-medium hover:bg-base-300/70 max-md:min-h-11";

function Opened({ card, close, waiting, onAsked }: { card: CardDetail; close: () => void; waiting: boolean; onAsked: () => void }) {
  const s = useS();
  const locale = useLocale();
  const { user } = useMe();
  const { ws, board, column, member, id: wsId } = useWs();
  const { patch, choose, move } = useCardActions();
  const send = useSend();
  const leave = useLeave();
  const area = useRef<HTMLDivElement>(null);
  const { busy, upload } = useUploads(`/cards/${card.id}/files`);
  const over = useFileDrop(area, upload);
  const [deleting, setDeleting] = useState(false);
  const here = board(card.boardId);
  const watching = card.watcherIds.includes(user.id);
  const people = (ids: string[]) => ids.map((id) => member(id)).filter((item) => !!item);
  const organization = ws.organizations.find((item) => item.id === card.organizationId);
  const contact = ws.contacts.find((item) => item.id === card.contactId);
  const phone = contact?.phone || organization?.phone;
  const mail = contact?.email || organization?.email;
  const open = column(card.columnId)?.kind === "normal";
  // Someone without an institution stays on the card when one is chosen.
  const setOrganization = (organizationId: string | null) => void patch(card.id, { organizationId }, { organizationId, contactId: contact && (!contact.organizationId || contact.organizationId === organizationId) ? contact.id : null });

  return (
    <div ref={area} data-hue={here?.color} className="relative">
      {over && <div className="absolute inset-2 z-20 grid place-items-center rounded-2xl border-2 border-dashed border-primary bg-base-100/90 text-lg font-semibold">{s.dropFiles}</div>}
      <header className="tint-ground sticky top-0 z-10 flex items-center gap-1 rounded-t-2xl px-3 py-2 max-md:rounded-none max-md:pt-[calc(.5rem+env(safe-area-inset-top))] md:static md:px-5">
        <Popover label={s.moveTo} width={280} button={(props) => <button type="button" className="flex min-w-0 items-center gap-1.5 rounded-field px-2 py-1.5 text-sm font-medium hover:bg-base-content/[.07] max-md:py-2.5" {...props}><span className="min-w-0 shrink-[99] truncate font-normal opacity-80">{here?.name}</span><span aria-hidden="true">·</span><span className="min-w-0 truncate">{column(card.columnId)?.name}</span><Icon of={ChevronDown} size={14} /></button>}>
          {(shut) => <ColumnOptions title={s.moveTo} boardId={card.boardId} columnId={card.columnId} onChoose={(columnId) => { shut(); void move(card, columnId, null); }} />}
        </Popover>
        <span className="tabular text-xs opacity-70 max-sm:hidden">#{card.number}</span>
        <span className="flex-1" />
        <button type="button" aria-pressed={watching} className="btn btn-ghost btn-sm max-md:btn-md font-medium" onClick={() => void patch(card.id, { watching: !watching }, { watcherIds: watching ? card.watcherIds.filter((id) => id !== user.id) : [...card.watcherIds, user.id] })}><Icon of={watching ? EyeOff : Eye} size={16} /><span className="max-sm:sr-only">{watching ? s.unfollow : s.follow}</span></button>
        <IconButton of={MessageSquare} label={s.comment} className="md:hidden" onClick={() => { const place = document.getElementById("discussion"); place?.scrollIntoView({ block: "start" }); place?.querySelector("textarea")?.focus({ preventScroll: true }); }} />
        <Popover align="end" width={232} label={s.more} button={(props) => <IconButton of={Ellipsis} label={s.more} {...props} />}>
          {(shut) => <>
            <MenuItem icon={<Icon of={LinkIcon} />} onClick={async () => { shut(); await navigator.clipboard.writeText(`${location.origin}/ui/w/${wsId}/c/${card.id}`); toast({ text: s.copied }); }}>{s.copyLink}</MenuItem>
            {card.archivedAt
              ? <><MenuItem icon={<Icon of={ArchiveRestore} />} onClick={() => { shut(); void patch(card.id, { archived: false }); }}>{s.restore}</MenuItem><MenuLine /><MenuItem tone="error" icon={<Icon of={Trash2} />} onClick={() => { shut(); setDeleting(true); }}>{s.deleteCard}</MenuItem></>
              : <MenuItem icon={<Icon of={Archive} />} onClick={async () => { shut(); if (await patch(card.id, { archived: true })) { close(); toast({ text: s.archivedToast, action: { label: s.undo, run: () => patch(card.id, { archived: false }) } }); } }}>{s.archive}</MenuItem>}
          </>}
        </Popover>
        <IconButton of={X} label={s.close} onClick={() => leave(close)} />
      </header>
      {card.archivedAt && <p className="flex flex-wrap items-center justify-between gap-2 bg-warning/12 px-5 py-2 text-sm">{s.archived}<button type="button" className="btn btn-sm" onClick={() => void patch(card.id, { archived: false })}>{s.restore}</button></p>}

      <div className="grid md:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="space-y-6 px-2.5 py-5 md:px-6">
          <div className="flex gap-3">
            <DoneRing card={card} className="mt-1.5 !size-6" />
            <Title key={card.id} title={card.title} onSave={(title) => patch(card.id, { title }, { title })} />
          </div>

          <div className="flex flex-wrap gap-x-5 gap-y-3.5">
            <Prop label={s.assignees}>
              <Popover label={s.assignees} button={(props) => <button type="button" className={slot} {...props}>{card.assigneeIds.length ? <><Avatars people={people(card.assigneeIds)} max={5} /><span className="truncate">{people(card.assigneeIds).length === 1 ? people(card.assigneeIds)[0].name : null}</span></> : <><Icon of={UserPlus} size={16} />{s.assign}</>}</button>}>
                {() => <PeopleOptions title={s.assignees} chosen={card.assigneeIds} onChange={(ids) => void choose(card, "assigneeIds", ids)} />}
              </Popover>
            </Prop>
            <Prop label={s.dueDate}>
              <Popover label={s.dueDate} width={300} button={(props) => <button type="button" className={`${slot} ${open && isLate(card) ? "text-error" : ""}`} {...props}><Icon of={CalendarClock} size={16} />{card.dueAt ? <>{open && isLate(card) && <span className="sr-only">{s.overdue}:</span>}{dueText(locale, s, card)}</> : s.setDate}</button>}>
                {(shut) => <DateForm full value={card} onDone={shut} onChange={(value) => void patch(card.id, value, value as Partial<CardDetail>)} />}
              </Popover>
            </Prop>
            <Prop label={s.labels}>
              <Popover label={s.labels} button={(props) => <button type="button" className={slot} aria-label={s.editLabels} {...props}>{card.labelIds.length ? <LabelChips ids={card.labelIds} /> : <><Icon of={Tag} size={16} />{s.add}</>}</button>}>
                {() => <LabelOptions canCreate chosen={card.labelIds} onChange={(ids) => void choose(card, "labelIds", ids)} />}
              </Popover>
            </Prop>
            <Prop label={s.watchers}>
              <Popover label={s.watchers} button={(props) => <button type="button" className={slot} {...props}>{card.watcherIds.length ? <Avatars people={people(card.watcherIds)} max={5} /> : <><Icon of={Eye} size={16} />{s.none}</>}</button>}>
                {() => <PeopleOptions title={s.watchers} chosen={card.watcherIds} onChange={(watcherIds) => void patch(card.id, { watcherIds }, { watcherIds })} />}
              </Popover>
            </Prop>
          </div>

          <section aria-label={s.organization} className="rounded-box border border-line">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 p-2">
              <Popover label={s.organization} button={(props) => <button type="button" className="flex min-h-9 min-w-0 items-center gap-2.5 rounded-field px-2 text-left font-medium hover:bg-base-200 max-md:min-h-11" {...props}><Icon of={Building2} className="text-muted" /><span className="truncate">{organization?.name ?? <span className="text-muted">{s.chooseOrganization}</span>}</span></button>}>
                {(shut) => <OrganizationOptions chosen={card.organizationId} onChoose={(organizationId) => { shut(); setOrganization(organizationId); }}
                  onCreate={async (name) => { shut(); const made = await send<{ id: string }>("POST", "/organizations", { name }); if (made) setOrganization(made.id); }} />}
              </Popover>
              <Popover label={s.contact} button={(props) => <button type="button" className="flex min-h-9 min-w-0 items-center gap-2 rounded-field px-2 text-left hover:bg-base-200 max-md:min-h-11" {...props}><Icon of={User} size={16} className="text-muted" /><span className="truncate">{contact ? <>{contact.name}{contact.title && <span className="text-muted">, {contact.title}</span>}</> : <span className="text-muted">{s.chooseContact}</span>}</span></button>}>
                {(shut) => <ContactOptions organizationId={card.organizationId} chosen={card.contactId} onChoose={(person) => { shut(); void patch(card.id, { contactId: person?.id ?? null }, { contactId: person?.id ?? null, organizationId: person?.organizationId ?? card.organizationId }); }} />}
              </Popover>
              <span className="flex-1" />
              {phone && <a className="btn btn-sm max-md:btn-md" href={`tel:${phone.replace(/[^\d+]/g, "")}`}><Icon of={Phone} size={16} />{s.call}</a>}
              {mail && <a className="btn btn-ghost btn-square btn-sm max-md:btn-md" href={`mailto:${mail}`} aria-label={`${s.email}: ${mail}`} title={mail}><Icon of={Mail} size={16} /></a>}
            </div>
            {organization && (organization.address || organization.lat != null) && <div className="flex items-center gap-3 border-t border-line py-2 pr-2 pl-4"><p className="min-w-0 flex-1 text-sm text-muted">{organization.address}</p><a className="btn btn-sm max-md:btn-md" href={mapsLink(organization)} target="_blank" rel="noreferrer"><Icon of={MapPin} size={16} />{s.directions}</a></div>}
          </section>

          <Description key={`d${card.id}`} text={card.description} cardId={card.id} />
          <Subtasks card={card} />
          <Files card={card} busy={busy} upload={upload} />
          <p className="text-xs text-muted">{s.createdBy(member(card.createdBy)?.name ?? "Panok", ago(locale, card.createdAt))}</p>
        </div>
        <aside className="border-line bg-base-200/50 px-4 py-5 max-md:border-t md:rounded-br-2xl md:border-l md:px-5"><Discussion card={card} waiting={waiting} onAsked={onAsked} /></aside>
      </div>
      {deleting && <Confirm title={s.deleteCard} text={s.deleteCardAsk} action={s.delete} onClose={() => setDeleting(false)} onYes={async () => { if (await send("DELETE", `/cards/${card.id}`)) close(); }} />}
    </div>
  );
}

function Title({ title, onSave }: { title: string; onSave: (title: string) => Promise<unknown> }) {
  const s = useS();
  const [text, setText] = useState(title);
  useEffect(() => setText(title), [title]);
  const save = async () => { const next = text.replace(/\s+/g, " ").trim(); if (!next) setText(title); else if (next !== title && !(await onSave(next))) setText(title); };
  return <h2 className="min-w-0 flex-1"><Grow aria-label={s.cardTitle} maxLength={300} value={text} onChange={(event) => setText(event.target.value)} onBlur={() => void save()}
    onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setText(title); requestAnimationFrame(() => (event.target as HTMLElement).blur()); } }}
    className="-mx-1.5 rounded-field bg-transparent px-1.5 py-0.5 text-xl leading-7 font-semibold hover:bg-base-200 focus:bg-base-100" /></h2>;
}

/** Saves itself when the writer moves on, against the text they started from. If a colleague was quicker, both texts stay in view until someone decides. */
function Description({ text, cardId }: { text: string; cardId: string }) {
  const s = useS();
  const { id, sync } = useWs();
  const [draft, edit] = useState<string | null>(null);
  const [theirs, setTheirs] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const base = useRef(text);
  const running = useRef<Promise<boolean> | null>(null);
  const gone = useRef(false);
  /** Already told: closing after that is meant. */
  const failed = useRef(false);
  // What a save under way must know, however often the screen was drawn since it began.
  const live = useRef({ draft, theirs });
  live.current = { draft, theirs };
  const setDraft = (next: string | null) => { if (draft === null || next === null) { base.current = text; setTheirs(null); } live.current.draft = next; failed.current = false; edit(next); };
  const write = async () => {
    while (live.current.draft !== null && live.current.draft !== base.current) {
      const sent = live.current.draft;
      try { await api("PATCH", `/w/${id}/cards/${cardId}`, { description: sent, descriptionWas: base.current }); } catch (error) {
        failed.current = true;
        const conflict = error instanceof ApiError && error.code === "conflict";
        if (conflict) { base.current = (error.details as { description: string }).description; setTheirs(base.current); }
        // The field is no longer there to show it: the words are handed back.
        if (gone.current) toast({ text: `${s.description}: ${s.notSaved}`, tone: "error", action: { label: s.copy, run: () => navigator.clipboard.writeText(sent) } });
        else if (!conflict) toast({ text: errorText(s, error), tone: "error" });
        return false;
      }
      base.current = sent;
      setTheirs(null);
      queryClient.setQueryData<CardDetail>(["card", id, cardId], (old) => old && { ...old, description: sent });
      void sync();
    }
    return true;
  };
  const save = () => (running.current ??= write().finally(() => { running.current = null; }));
  const done = async () => { if (await save()) setDraft(null); };
  // Over a colleague's text only on purpose, never by leaving the field.
  const rest = async () => theirs === null && save();
  useUnsaved(draft !== null && draft !== base.current, rest);
  const last = useRef(save);
  last.current = save;
  useLayoutEffect(() => { gone.current = false; return () => { gone.current = true; if (!failed.current) void last.current(); }; }, []);
  return (
    <section aria-label={s.description}>
      <header className="mb-2 flex items-center justify-between"><h3 className="flex items-center gap-2 font-semibold"><Icon of={AlignLeft} className="text-muted" />{s.description}</h3>{text && draft === null && <button type="button" className="btn btn-ghost btn-sm max-md:btn-md" onClick={() => setDraft(text)}>{s.edit}</button>}</header>
      {draft !== null ? <div>
        <Grow inputRef={box} autoFocus value={draft} aria-label={s.description} placeholder={s.descriptionHint} maxLength={50_000} className="textarea min-h-32 text-sm max-md:text-base" onChange={(event) => setDraft(event.target.value)}
          // Closed a moment later: what was pressed to leave the field must not move from under the finger. Another window in front is not leaving.
          onBlur={() => void rest().then((ok) => { if (ok) setTimeout(() => { if (!gone.current && document.activeElement !== box.current && live.current.draft === base.current) setDraft(null); }, 250); })}
          onKeyDown={(event) => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) void done(); if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); if (draft === base.current) setDraft(null); } }} />
        {theirs !== null && <div role="alert" className="mt-2 space-y-2 rounded-box bg-warning/12 p-3 text-sm"><p className="font-medium">{s.descriptionConflict}</p><p className="text-xs font-medium text-muted">{s.theirText}</p><Markdown text={theirs || "–"} className="max-h-40 overflow-y-auto" /></div>}
        <div className="mt-2 flex gap-2" onMouseDown={(event) => event.preventDefault()}><button type="button" className="btn btn-primary btn-sm max-md:btn-md" onClick={() => void done()}>{theirs === null ? s.save : s.saveMine}</button><button type="button" className="btn btn-ghost btn-sm max-md:btn-md" onClick={() => { if (theirs !== null) void sync(); setDraft(null); }}>{theirs === null ? s.cancel : s.useTheirs}</button></div>
      </div> : text ? <Markdown text={text} className="max-w-[70ch] text-sm" />
        : <button type="button" className="w-full rounded-box bg-base-200 px-3 py-3 text-left text-sm text-muted hover:bg-base-300/70" onClick={() => setDraft("")}>{s.descriptionHint}</button>}
    </section>
  );
}

type Sub = CardDetail["subtasks"][number];
function Subtasks({ card }: { card: CardDetail }) {
  const s = useS();
  const send = useSend();
  const [title, setTitle] = useState("");
  const [unsaved, setUnsaved] = useState<{ key: string; text: string }[]>([]);
  useUnsaved(!!title.trim() || unsaved.length > 0);
  const add = async (text: string) => { if (!(await send("POST", `/cards/${card.id}/subtasks`, { title: text }))) setUnsaved((old) => [...old, { key: crypto.randomUUID(), text }]); };
  const done = card.subtasks.filter((item) => item.doneAt).length;
  const order = card.subtasks.map((item) => item.id);
  useEffect(() => monitorForElements({
    canMonitor: ({ source }) => source.data.type === "subtask",
    onDrop: (drop) => { const beforeId = dropBefore(drop, "subtask", order); if (beforeId !== undefined && beforeId !== drop.source.data.id) void send("PATCH", `/cards/${card.id}/subtasks/${drop.source.data.id}`, { beforeId }); },
  }), [order.join(), card.id, send]);
  return (
    <section aria-label={s.subtasks}>
      <header className="mb-2 flex items-center gap-2"><Icon of={ListChecks} className="text-muted" /><h3 className="font-semibold">{s.subtasks}</h3>
        {card.subtasks.length > 0 && <><progress className="progress progress-success ml-2 h-1.5 w-28" value={done} max={card.subtasks.length} aria-label={s.subtasks} /><span className="tabular text-xs text-muted">{done}/{card.subtasks.length}</span></>}</header>
      <ul>{card.subtasks.map((item, index) => <Subtask key={item.id} card={card} item={item} index={index} />)}</ul>
      {unsaved.map((item) => <Unsaved key={item.key} text={item.text} onRetry={() => { setUnsaved((old) => old.filter((other) => other.key !== item.key)); void add(item.text); }} onDiscard={() => setUnsaved((old) => old.filter((other) => other.key !== item.key))} />)}
      <form className="mt-1 flex items-center gap-2" onSubmit={async (event) => { event.preventDefault(); const text = title.trim(); if (!text) return; setTitle(""); await add(text); }}>
        <span className="grid w-6 place-items-center text-muted"><Icon of={Plus} size={16} /></span>
        <input className="h-9 min-w-0 flex-1 rounded-field bg-transparent px-1.5 text-sm hover:bg-base-200 focus:bg-base-100 max-md:h-11 max-md:text-base" maxLength={300} placeholder={s.addSubtask} aria-label={s.addSubtask} value={title} onChange={(event) => setTitle(event.target.value)} />
        {title.trim() && <button className="btn btn-primary btn-sm">{s.add}</button>}
      </form>
    </section>
  );
}
function Subtask({ card, item, index }: { card: CardDetail; item: Sub; index: number }) {
  const s = useS();
  const send = useSend();
  const { member } = useWs();
  const [text, setText] = useState(item.title);
  const [checked, setChecked] = useState(!!item.doneAt);
  useEffect(() => { setText(item.title); setChecked(!!item.doneAt); }, [item.title, item.doneAt]);
  const grip = useRef<HTMLButtonElement>(null);
  const { ref, edge, dragging } = useSortable<HTMLLIElement>({ type: "subtask", id: item.id, handle: grip });
  const path = `/cards/${card.id}/subtasks/${item.id}`;
  const who = member(item.assigneeId);
  return (
    <li ref={ref} className={`group relative flex items-center gap-2 rounded-field hover:bg-base-200 ${dragging ? "opacity-40" : ""}`}>
      {edge && <span className={`drop-line inset-x-0 h-0.5 ${edge === "top" ? "-top-px" : "-bottom-px"}`} />}
      <button ref={grip} type="button" aria-label={`${s.reorder}: ${item.title}`} title={s.reorder} className="absolute -left-4 cursor-grab text-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 max-md:hidden"
        onKeyDown={(event) => { const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 2 : 0; const to = index + step; if (!step || to < 0 || to > card.subtasks.length) return; event.preventDefault(); void send("PATCH", path, { beforeId: card.subtasks[to]?.id ?? null }); }}><Icon of={GripVertical} size={14} /></button>
      <input type="checkbox" className="checkbox checkbox-success checkbox-sm mx-0.5 max-md:checkbox-md" aria-label={item.title} checked={checked} onChange={async (event) => { const next = event.target.checked; setChecked(next); if (!(await send("PATCH", path, { done: next }))) setChecked(!next); }} />
      <input className={`h-9 min-w-0 flex-1 rounded-field bg-transparent px-1.5 text-sm max-md:h-11 max-md:text-base ${checked ? "text-muted line-through" : ""}`} maxLength={300} aria-label={s.name} value={text} onChange={(event) => setText(event.target.value)}
        onBlur={() => { const next = text.trim(); if (!next) setText(item.title); else if (next !== item.title) void send("PATCH", path, { title: next }).then((ok) => { if (!ok) setText(item.title); }); }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } }} />
      <Popover align="end" label={s.assign} button={(props) => <button type="button" className={`grid size-8 shrink-0 place-items-center rounded-field max-md:size-11 ${who ? "" : "text-muted opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 max-md:opacity-100"}`} aria-label={who ? who.name : s.assign} {...props}>{who ? <Avatar {...who} size={22} /> : <Icon of={UserPlus} size={16} />}</button>}>
        {(shut) => <PeopleOptions title={s.assign} chosen={item.assigneeId ? [item.assigneeId] : []} onChange={(ids) => { shut(); void send("PATCH", path, { assigneeId: ids.at(-1) ?? null }); }} />}
      </Popover>
      <IconButton of={X} size={16} label={`${s.delete}: ${item.title}`} className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 max-md:opacity-100" onClick={() => void send("DELETE", path)} />
    </li>
  );
}
