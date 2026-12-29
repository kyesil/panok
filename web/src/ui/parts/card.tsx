import { AlignLeft, ArrowRightLeft, CalendarClock, Check, ListChecks, MapPin, MessageSquare, Paperclip, Phone } from "lucide";
import { memo } from "react";
import { describeActivity } from "../../lib/describe";
import type { Card, Organization } from "../api";
import { useCardActions, useLocale, useOpenCard, useS, useWs } from "../data";
import { Avatars, Icon, Popover } from "./base";
import { ago, dueText, isLate } from "./dates";
import { ColumnOptions } from "./pickers";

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
  return <span className="truncate">{who} {last.type === "comment.added" ? "“" : ""}{describeActivity(locale, last.type, last.data)}{last.type === "comment.added" ? "”" : ""} · <time dateTime={card.lastActivityAt}>{ago(locale, card.lastActivityAt)}</time></span>;
}

export function DoneRing({ card, className = "" }: { card: Card; className?: string }) {
  const s = useS();
  const { column } = useWs();
  const { toggleDone } = useCardActions();
  const kind = column(card.columnId)?.kind;
  const finished = kind !== "normal";
  return (
    <button type="button" aria-label={`${finished ? s.reopen : s.complete}: ${card.title}`} title={finished ? s.reopen : s.complete} aria-pressed={kind === "done"}
      onClick={(event) => { event.stopPropagation(); void toggleDone(card); }}
      className={`ring-button relative grid size-5 shrink-0 place-items-center rounded-full border-[1.5px] before:absolute before:-inset-3 ${kind === "done" ? "border-success bg-success text-success-content" : kind === "cancelled" ? "border-muted text-muted" : "border-muted text-success hover:border-success hover:bg-success/15"} ${className}`}>
      <Icon of={Check} size={13} className={kind === "done" ? "" : "ring-check"} />
    </button>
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

/** One tap from the list: call, go there, move on. */
export function QuickActions({ card }: { card: Card }) {
  const s = useS();
  const { move } = useCardActions();
  const { phone, place, contact, organization } = useReach(card);
  const button = "btn btn-ghost btn-square btn-sm max-md:btn-md text-muted hover:text-base-content";
  return (
    <span className="flex shrink-0 justify-end md:min-w-24" onClick={(event) => event.stopPropagation()}>
      {phone && <a className={button} href={`tel:${phone.replace(/[^\d+]/g, "")}`} aria-label={`${s.call}: ${contact?.name ?? organization?.name}`} title={`${s.call}: ${contact?.name ?? organization?.name} ${phone}`}><Icon of={Phone} /></a>}
      {place && <a className={button} href={mapsLink(place)} target="_blank" rel="noreferrer" aria-label={`${s.directions}: ${place.name}`} title={s.directions}><Icon of={MapPin} /></a>}
      <Popover align="end" label={s.moveTo} button={(props) => <button type="button" className={button} aria-label={`${s.move}: ${card.title}`} title={s.move} {...props}><Icon of={ArrowRightLeft} /></button>}>
        {(close) => <ColumnOptions title={s.moveTo} boardId={card.boardId} columnId={card.columnId} onChoose={(columnId) => { close(); void move(card, columnId, null); }} />}
      </Popover>
    </span>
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
  const { ws } = useWs();
  const people = ws.members.filter((member) => card.assigneeIds.includes(member.id));
  const foot = card.dueAt || card.subtasksTotal || card.commentCount || card.fileCount || people.length;
  return (
    <>
      {card.labelIds.length > 0 && <div className="mb-1.5"><LabelChips ids={card.labelIds} /></div>}
      <div className="flex gap-2">
        <DoneRing card={card} className="mt-px" />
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
  const { ws } = useWs();
  const { open } = useOpenCard();
  const people = ws.members.filter((member) => card.assigneeIds.includes(member.id));
  const names = people.length > 1 ? `${people[0].name.split(" ")[0]} +${people.length - 1}` : people[0]?.name.split(" ")[0];
  return (
    <li className="group relative flex items-center gap-3 px-3 py-2.5 transition-colors duration-150 hover:bg-base-200/70 has-[.row-open:focus-visible]:bg-base-200 @max-3xl:flex-wrap @max-3xl:items-start @max-3xl:gap-x-2.5 @max-3xl:gap-y-0 @max-3xl:pb-1">
      <DoneRing card={card} className="z-[1] @max-3xl:mt-0.5" />
      <div className="min-w-0 flex-1 @max-3xl:basis-[calc(100%-2rem)]">
        <button type="button" className="row-open line-clamp-2 text-left font-medium before:absolute before:inset-0" onClick={() => open(card.id)}>{card.title}</button>
        <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted">
          {chip && <ColumnChip card={card} withBoard={board} />}
          <For card={card} className="max-w-72" />
          {card.labelIds.length > 0 && <span className="max-lg:hidden"><LabelChips ids={card.labelIds} max={3} /></span>}
          {names && <span className="truncate font-medium text-base-content @3xl:hidden">{names}</span>}
        </div>
        {state && <p className="mt-1 flex min-w-0 text-[.8125rem] text-muted"><LastState card={card} /></p>}
      </div>
      <span className="@max-3xl:hidden"><Counts card={card} /></span>
      <span className="w-28 text-right @max-3xl:hidden"><DueChip card={card} /></span>
      <span className="flex w-28 items-center gap-1.5 text-[.8125rem] @max-3xl:hidden">{people[0] && <><Avatars people={people.slice(0, 1)} /><span className="truncate" title={people.map((person) => person.name).join(", ")}>{names}</span></>}</span>
      <span className="flex min-w-0 flex-1 items-center gap-2.5 self-center pl-7.5 @3xl:hidden"><DueChip card={card} /><Counts card={card} /></span>
      <span className="relative z-[1] @max-3xl:-mr-2"><QuickActions card={card} /></span>
    </li>
  );
}
export const CardRows = ({ children }: { children: React.ReactNode }) => <ul className="@container divide-y divide-line/70 overflow-hidden rounded-box bg-base-100 shadow-card">{children}</ul>;
