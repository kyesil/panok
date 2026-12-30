import { AlignLeft, Archive, ArchiveRestore, CalendarClock, Check, Clock, ClockAlert, Ellipsis, Eye, EyeOff, Hourglass, Link as LinkIcon, ListChecks, MapPin, MessageSquare, MessageSquareText, Paperclip, Phone, Share2, type IconNode } from "lucide";
import { memo, type ReactNode } from "react";
import { stepsOf } from "../../lib/steps";
import { describeLine } from "../../lib/describe";
import type { Card, Organization } from "../api";
import { askStatus } from "../card/status";
import { useCardActions, useLocale, useMe, useOpenCard, useS, useWs } from "../data";
import { Avatars, Icon, IconButton, MenuItem, MenuLine, MenuTitle, Popover } from "./base";
import { ago, dayDistance, dueText, isLate } from "./dates";
import { toast } from "./toast";

export function LabelChips({ ids, max = 9 }: { ids: string[]; max?: number }) {
  const { ws } = useWs();
  const labels = ws.labels.filter((label) => ids.includes(label.id));
  if (!labels.length) return null;
  return <span className="flex min-w-0 flex-wrap gap-1">{labels.slice(0, max).map((label) => <span key={label.id} data-hue={label.color} className="tint max-w-40 truncate rounded-selector px-1.5 py-px text-xs font-medium">{label.name}</span>)}</span>;
}

export function DueChip({ card, plain }: { card: Pick<Card, "dueAt" | "dueHasTime" | "columnId">; plain?: boolean }) {
  const s = useS();
  const locale = useLocale();
  const { column } = useWs();
  if (!card.dueAt) return null;
  const open = column(card.columnId)?.kind === "normal";
  const late = open && isLate(card);
  const soon = open && !late && dueText(locale, s, card).startsWith(s.today);
  return (
    <time dateTime={card.dueAt} className={`inline-flex shrink-0 items-center gap-1 text-xs font-medium ${late ? "text-error" : soon ? "text-warning" : "text-muted"} ${late && !plain ? "rounded-selector bg-error/10 px-1.5 py-px" : ""}`}>
      <Icon of={CalendarClock} size={14} />{late && <span className="sr-only">{s.overdue}:</span>}{dueText(locale, s, card)}
    </time>
  );
}

/** Which board and column a card sits in. Finished and cancelled columns read differently without relying on colour alone. */
export function ColumnChip({ card, withBoard = true }: { card: Pick<Card, "boardId" | "columnId">; withBoard?: boolean }) {
  const { board, column } = useWs();
  const here = column(card.columnId);
  const parent = board(card.boardId);
  return (
    <span data-hue={parent?.color} className={`tint inline-flex max-w-full min-w-0 items-center gap-1 rounded-selector px-1.5 py-px text-xs font-medium ${here?.kind === "cancelled" ? "line-through decoration-1" : ""}`}>
      {here?.kind === "done" && <Icon of={Check} size={12} />}
      {withBoard && parent && <><span className="min-w-0 truncate font-normal">{parent.name}</span><span aria-hidden="true">·</span></>}<span className={withBoard ? "max-w-40 shrink-0 truncate" : "truncate"}>{here?.name}</span>
    </span>
  );
}

/** The last thing that happened, as one line. */
export function LastState({ card }: { card: Card }) {
  const locale = useLocale();
  const last = card.lastActivity;
  if (!last) return null;
  const who = last.actor?.split(" ")[0] ?? "Panok";
  return <span className="truncate">{who} {describeLine(locale, last.type, last.data)} · <time dateTime={card.lastActivityAt}>{ago(locale, card.lastActivityAt)}</time></span>;
}

const QUIET_DAYS = 3;
/** What a card asks of whoever looks: late, waiting, answered. One sign, the most pressing. */
function useSign(card: Card): { of: IconNode; text: string; tone: string } | null {
  const s = useS();
  const { user } = useMe();
  const { column } = useWs();
  const kind = column(card.columnId)?.kind;
  if (card.archivedAt) return { of: Archive, text: s.archived, tone: "text-muted" };
  if (kind !== "normal") return null; // The disc says so already.
  if (isLate(card)) return { of: ClockAlert, text: s.overdue, tone: "text-error" };
  if (card.dueAt && dayDistance(card.dueAt) === 0) return { of: Clock, text: s.today, tone: "text-warning" };
  if (Date.now() - Date.parse(card.lastActivityAt) > QUIET_DAYS * 86_400_000) return { of: Hourglass, text: s.stale, tone: "text-muted" };
  if (card.lastActivity && card.lastActivity.actorId !== user.id && stepsOf(card.lastActivity.type, card.lastActivity.data).some((step) => step.type === "comment.added")) return { of: MessageSquareText, text: s.newComment, tone: "text-primary" };
  return null;
}

/** How far along its board a column is: dashed where it starts, fuller with every step, ticked at the end. */
export function StageDisc({ card }: { card: Pick<Card, "boardId" | "columnId"> }) {
  const { board, column } = useWs();
  const here = board(card.boardId);
  const now = column(card.columnId);
  const working = here?.columns.filter((item) => item.kind === "normal") ?? [];
  const part = Math.max(0, working.findIndex((item) => item.id === card.columnId)) / Math.max(1, working.length);
  return (
    <span data-hue={here?.color} className={now?.kind === "done" ? "text-success" : now?.kind === "cancelled" ? "text-muted" : ""}>
      <svg viewBox="0 0 20 20" width={20} height={20} fill="none" stroke={now?.kind === "normal" ? "var(--tint-ink)" : "currentColor"} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx={10} cy={10} r={8} strokeDasharray={now?.kind === "normal" && !part ? "2.2 4.08" : undefined} fill={now?.kind === "done" ? "currentColor" : undefined} />
        {now?.kind === "done" ? <path d="m6.5 10.3 2.4 2.3 4.6-4.9" stroke="var(--color-base-100)" /> : now?.kind === "cancelled" ? <path d="m7.3 7.3 5.4 5.4m0-5.4-5.4 5.4" />
          : part > 0 && <circle cx={10} cy={10} r={2.5} strokeWidth={5} strokeLinecap="butt" pathLength={1} strokeDasharray={`${part} 1`} transform="rotate(-90 10 10)" />}
      </svg>
    </span>
  );
}

/** At the start of every card, to look at and not to press: how far it is, and below that what it asks for. */
export function CardSign({ card }: { card: Card }) {
  const sign = useSign(card);
  const stage = useWs().column(card.columnId)?.name;
  return (
    <span className="flex w-6 shrink-0 flex-col items-center gap-1 pt-0.5">
      <span title={stage}><StageDisc card={card} /><span className="sr-only">{stage}</span></span>
      {sign && <span title={sign.text} className={sign.tone}><Icon of={sign.of} size={16} /><span className="sr-only">{sign.text}</span></span>}
    </span>
  );
}

export const mapsLink = (place: Pick<Organization, "name" | "address" | "lat" | "lng">) =>
  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place.lat != null && place.lng != null ? `${place.lat},${place.lng}` : [place.name, place.address].filter(Boolean).join(", "))}`;

function useReach(card: Card) {
  const { ws } = useWs();
  const organization = ws.organizations.find((item) => item.id === card.organizationId);
  const contact = ws.contacts.find((item) => item.id === card.contactId);
  return { organization, contact, phone: contact?.phone || organization?.phone || null, place: organization && (organization.address || organization.lat != null) ? organization : null };
}

/** One tap from a wide line: call, go there. */
function QuickActions({ card }: { card: Card }) {
  const s = useS();
  const { phone, place, contact, organization } = useReach(card);
  const button = "btn btn-ghost btn-square btn-sm max-md:btn-md text-muted hover:text-base-content";
  return <>
    {phone && <a className={button} href={`tel:${phone.replace(/[^\d+]/g, "")}`} aria-label={`${s.call}: ${contact?.name ?? organization?.name}`} title={`${s.call}: ${contact?.name ?? organization?.name} ${phone}`}><Icon of={Phone} /></a>}
    {place && <a className={button} href={mapsLink(place)} target="_blank" rel="noreferrer" aria-label={`${s.directions}: ${place.name}`} title={s.directions}><Icon of={MapPin} /></a>}
  </>;
}

/** The way to a card for someone else: the system's own share sheet on a touch screen, the clipboard elsewhere. */
export function ShareItem({ card, close }: { card: Pick<Card, "id" | "title">; close: () => void }) {
  const s = useS();
  const { ws } = useWs();
  const sheet = !!navigator.share && matchMedia("(pointer: coarse)").matches;
  const share = async () => {
    close();
    const url = `${location.origin}/ui/w/${ws.id}/c/${card.id}`;
    if (sheet) try { return await navigator.share({ title: card.title, url }); } catch (error) { if ((error as Error).name === "AbortError") return; }
    await navigator.clipboard.writeText(url);
    toast({ text: s.copied });
  };
  return <MenuItem icon={<Icon of={sheet ? Share2 : LinkIcon} />} onClick={() => void share()}>{sheet ? s.shareLink : s.copyLink}</MenuItem>;
}

/** Everything that can be done to a card without opening it, behind three dots in its corner. `more` comes last: a board adds the order of its cards. */
export function CardMenu({ card, button, more }: { card: Card; button?: string; more?: (close: () => void) => ReactNode }) {
  const s = useS();
  const { user } = useMe();
  const { board } = useWs();
  const { patch } = useCardActions();
  const { phone, place, contact, organization } = useReach(card);
  const watching = card.watcherIds.includes(user.id);
  const link = "flex min-h-9 w-full items-center gap-2.5 rounded-field px-2.5 py-1.5 hover:bg-base-200 focus-visible:-outline-offset-2 max-md:min-h-11";
  return (
    <Popover align="end" width={more ? 300 : 264} label={`${s.more}: ${card.title}`} button={(props) => <IconButton of={Ellipsis} label={`${s.more}: ${card.title}`} className={button} {...props} />}>
      {(close) => <>
        {!card.archivedAt && <>
          <MenuTitle>{s.status}</MenuTitle>
          {board(card.boardId)?.columns.map((item) => {
            const here = item.id === card.columnId;
            return <MenuItem key={item.id} active={here} icon={<StageDisc card={{ boardId: card.boardId, columnId: item.id }} />} hint={here && <Icon of={Check} size={16} />} onClick={() => { close(); if (!here) askStatus(card, item.id); }}>{item.name}</MenuItem>;
          })}
          <MenuLine /></>}
        {phone && <a className={link} href={`tel:${phone.replace(/[^\d+]/g, "")}`} onClick={close}><Icon of={Phone} /><span className="min-w-0 truncate">{s.call}: {contact?.phone ? contact.name : organization?.name}</span></a>}
        {place && <a className={link} href={mapsLink(place)} target="_blank" rel="noreferrer" onClick={close}><Icon of={MapPin} /><span className="min-w-0 truncate">{s.directions}: {place.name}</span></a>}
        <ShareItem card={card} close={close} />
        <MenuItem icon={<Icon of={watching ? EyeOff : Eye} />} onClick={() => { close(); void patch(card.id, { watching: !watching }, { watcherIds: watching ? card.watcherIds.filter((id) => id !== user.id) : [...card.watcherIds, user.id] }); }}>{watching ? s.unfollow : s.follow}</MenuItem>
        {card.archivedAt
          ? <MenuItem icon={<Icon of={ArchiveRestore} />} onClick={() => { close(); void patch(card.id, { archived: false }); }}>{s.restore}</MenuItem>
          : <MenuItem icon={<Icon of={Archive} />} onClick={async () => { close(); if (await patch(card.id, { archived: true })) toast({ text: s.archivedToast, action: { label: s.undo, run: () => patch(card.id, { archived: false }) } }); }}>{s.archive}</MenuItem>}
        {more?.(close)}
      </>}
    </Popover>
  );
}

/** Who the job is for: the institution, then the person there. */
function For({ card, className = "" }: { card: Card; className?: string }) {
  const { organization, contact } = useReach(card);
  if (!organization && !contact) return null;
  return <span className={`truncate ${className}`}>{organization?.name}{organization && contact && <span aria-hidden="true"> · </span>}{contact?.name}</span>;
}

function Counts({ card, text = true }: { card: Card; /** The sign for a description, where its words are not on show. */ text?: boolean }) {
  return (
    <span className="flex items-center gap-2.5 text-xs text-muted">
      {text && card.hasDescription && <Icon of={AlignLeft} size={14} />}
      {card.subtasksTotal > 0 && <span className={`tabular inline-flex items-center gap-1 ${card.subtasksDone === card.subtasksTotal ? "text-success" : ""}`}><Icon of={ListChecks} size={14} />{card.subtasksDone}/{card.subtasksTotal}</span>}
      {card.commentCount > 0 && <span className="tabular inline-flex items-center gap-1"><Icon of={MessageSquare} size={14} />{card.commentCount}</span>}
      {card.fileCount > 0 && <span className="tabular inline-flex items-center gap-1"><Icon of={Paperclip} size={14} />{card.fileCount}</span>}
    </span>
  );
}

/** A card as it lies on a board. */
export const BoardCard = memo(function BoardCard({ card }: { card: Card }) {
  const { member } = useWs();
  const people = card.assigneeIds.map((id) => member(id)).filter((person) => !!person);
  const foot = card.dueAt || card.subtasksTotal || card.commentCount || card.fileCount || people.length;
  return (
    <>
      {card.labelIds.length > 0 && <div className="mb-1.5"><LabelChips ids={card.labelIds} /></div>}
      <div className="flex gap-2">
        <CardSign card={card} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium break-words">{card.title}</p>
          {card.excerpt && <p className="mt-0.5 line-clamp-2 text-[.8125rem] leading-[1.125rem] break-words text-muted">{card.excerpt}</p>}
          <For card={card} className="mt-1 block text-xs font-medium text-base-content/80" />
        </div>
      </div>
      {!!foot && <div className="mt-2 flex min-h-6 flex-wrap items-center gap-x-2.5 gap-y-1"><DueChip card={card} /><Counts card={card} text={false} /><span className="ml-auto"><Avatars people={people} /></span></div>}
    </>
  );
});

/** A card as a line: used by the home queue, the card list and the board's list view. */
export function CardRow({ card, chip = true, state = true, board = true }: { card: Card; chip?: boolean; state?: boolean; board?: boolean }) {
  const { member } = useWs();
  const { open } = useOpenCard();
  const people = card.assigneeIds.map((id) => member(id)).filter((person) => !!person);
  const foot = card.dueAt || (card.hasDescription && !state) || card.subtasksTotal || card.commentCount || card.fileCount;
  const names = people.length > 1 ? `${people[0].name.split(" ")[0]} +${people.length - 1}` : people[0]?.name.split(" ")[0];
  return (
    <li className="group relative flex items-center gap-3 px-3 py-2.5 transition-colors duration-150 hover:bg-base-200/70 has-[.row-open:focus-visible]:bg-base-200 @max-3xl:flex-wrap @max-3xl:items-start @max-3xl:gap-x-2.5 @max-3xl:gap-y-1">
      <CardSign card={card} />
      <div className="min-w-0 flex-1 @max-3xl:basis-[calc(100%-2.5rem)]">
        <button type="button" className="row-open line-clamp-2 text-left @max-3xl:mr-9 font-medium before:absolute before:inset-0" onClick={() => open(card.id)}>{card.title}</button>
        <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted">
          {chip && <ColumnChip card={card} withBoard={board} />}
          <For card={card} className="max-w-72" />
          {card.labelIds.length > 0 && <span className="max-lg:hidden"><LabelChips ids={card.labelIds} max={3} /></span>}
          {names && <span className="truncate font-medium text-base-content @3xl:hidden">{names}</span>}
        </div>
        {state && <p className="mt-1 flex min-w-0 items-center gap-2 text-[.8125rem] text-muted"><LastState card={card} />{card.hasDescription && <Icon of={AlignLeft} size={14} className="shrink-0 @3xl:hidden" />}</p>}
      </div>
      <span className="@max-3xl:hidden"><Counts card={card} /></span>
      <span className="w-28 text-right @max-3xl:hidden"><DueChip card={card} /></span>
      <span className="flex w-28 items-center gap-1.5 text-[.8125rem] @max-3xl:hidden">{people[0] && <><Avatars people={people.slice(0, 1)} /><span className="truncate" title={people.map((person) => person.name).join(", ")}>{names}</span></>}</span>
      {!!foot && <span className="flex min-w-0 basis-full items-center gap-2.5 pl-8.5 @3xl:hidden"><DueChip card={card} /><Counts card={card} text={!state} /></span>}
      <span className="z-[1] flex items-center justify-end @max-3xl:absolute @max-3xl:top-1 @max-3xl:right-1 @3xl:min-w-24"><span className="contents @max-3xl:hidden"><QuickActions card={card} /></span><CardMenu card={card} /></span>
    </li>
  );
}
export const CardRows = ({ children }: { children: React.ReactNode }) => <ul className="@container divide-y divide-line/70 overflow-hidden rounded-box bg-base-100 shadow-card">{children}</ul>;
