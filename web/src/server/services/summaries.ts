import { and, eq, isNull, lt, sql, type SQL } from "drizzle-orm";
import { formatDate, localeFor, type Locale } from "../../lib/describe";
import { lastEnd, periodAt, SUMMARY_HOUR, type Period } from "../../lib/periods";
import { db, t } from "../db";
import { env } from "../env";
import { AppError, found } from "../errors";
import type { Ctx } from "./access";
import { listCards, type CardSummary } from "./cards";

type Item = { text: string; note: string; cardId?: string };
type List = { key: string; title: string; items: Item[]; total: number };
export type Summary = { title: string; about: string; range: string; from: string; to: string; quiet: boolean; numbers: { label: string; value: number }[]; lists: List[]; markdown: string; file: string };
type Who = Pick<Ctx, "workspaceId" | "userId">;
type Scope = { locale: Locale; timeZone: string };

const MOST = 200;
const words = {
  tr: {
    title: { day: "Günlük özet", week: "Haftalık özet", month: "Aylık özet", year: "Yıllık özet" },
    finished: "Biten", created: "Yeni", comments: "Yorum", open: "Açık", overdue: "Geciken",
    lists: { finished: "Biten işler", created: "Yeni işler", worked: "Üzerinde çalışılanlar", overdue: "Şu anda geciken", next: "Önümüzdeki 7 gün", people: "Kişiler", boards: "Panolar" },
    person: (done: number, said: number, all: number) => [done && `${done} biten`, said && `${said} yorum`, `${all} işlem`], board: (done: number, made: number) => [`${done} biten`, `${made} yeni`],
    nothing: "Bu dönemde bir hareket yok.", more: (n: number) => `ve ${n} tane daha`, open_: "Özeti aç", file: "ozet",
  },
  en: {
    title: { day: "Daily summary", week: "Weekly summary", month: "Monthly summary", year: "Yearly summary" },
    finished: "Finished", created: "New", comments: "Comments", open: "Open", overdue: "Overdue",
    lists: { finished: "Finished", created: "New", worked: "Worked on", overdue: "Overdue now", next: "The next 7 days", people: "People", boards: "Boards" },
    person: (done: number, said: number, all: number) => [done && `${done} finished`, said && `${said} comments`, `${all} actions`], board: (done: number, made: number) => [`${done} finished`, `${made} new`],
    nothing: "Nothing happened in this period.", more: (n: number) => `and ${n} more`, open_: "Open the summary", file: "summary",
  },
};
const joined = (parts: (string | number | null | undefined | false)[]) => parts.filter(Boolean).join(" · ");

/** What happened between two moments: to someone's own work, on one board, or in the whole workspace. `only` keeps someone's own work to one board. */
export async function summarize(who: Who, about: string, period: Period, { from, to }: { from: Date; to: Date }, { locale, timeZone }: Scope, only?: string): Promise<Summary> {
  const s = words[locale], me = about === "me", board = me ? only ?? null : about === "workspace" ? null : about;
  const [place] = await db.select({ workspace: t.workspaces.name, user: t.users.name, board: t.boards.name }).from(t.workspaces)
    .innerJoin(t.users, eq(t.users.id, who.userId)).leftJoin(t.boards, and(eq(t.boards.workspaceId, t.workspaces.id), board ? eq(t.boards.id, board) : sql`false`)).where(eq(t.workspaces.id, who.workspaceId));
  if (!place || (board && !place.board)) throw new AppError("not_found");

  const within = (at: SQL) => sql`${at} >= ${from.toISOString()} and ${at} < ${to.toISOString()}`;
  const mine = sql`exists (select 1 from card_assignees x where x.card_id = c.id and x.user_id = ${who.userId})`;
  const did = (extra: SQL = sql`true`) => sql`exists (select 1 from activities a where a.card_id = c.id and ${within(sql`a.created_at`)} and ${me ? sql`a.actor_id = ${who.userId}` : sql`true`} and ${extra})`;
  const finishing = sql`(a.type = 'card.completed' or a.data->'also' @> '[{"type":"card.completed"}]')`;
  type Row = { id: string; title: string; board: string; column: string; at: Date; people: string | null; total: number };
  const cards = async (where: SQL, at: SQL) => (await db.execute<Row>(sql`
    select c.id, c.title, b.name as board, k.name as column, ${at} as at, count(*) over()::int as total,
      (select string_agg(u.name, ', ' order by u.name) from card_assignees x join users u on u.id = x.user_id where x.card_id = c.id) as people
    from cards c join columns k on k.id = c.column_id join boards b on b.id = c.board_id
    where c.workspace_id = ${who.workspaceId} and ${board ? sql`c.board_id = ${board}` : sql`true`} and ${where} order by 5 desc limit ${MOST}`)).rows;
  const isFinished = sql`k.kind = 'done' and ${within(sql`c.completed_at`)} and ${me ? sql`(${mine} or ${did(finishing)})` : sql`true`}`;
  const isNew = sql`${within(sql`c.created_at`)} and ${me ? sql`(${mine} or c.created_by = ${who.userId})` : sql`true`}`;

  const ctx = { workspaceId: who.workspaceId, userId: who.userId } as Ctx;
  const now = { status: "open" as const, timeZone, sort: "due" as const, limit: MOST, ...(board ? { boardIds: [board] } : {}), ...(me ? { assigneeIds: [who.userId] } : {}) };
  const [finished, created, worked, late, next, counts, people, boards, members] = await Promise.all([
    cards(isFinished, sql`c.completed_at`), cards(isNew, sql`c.created_at`),
    cards(sql`k.kind = 'normal' and c.archived_at is null and not (${within(sql`c.created_at`)}) and ${did()}`, sql`c.last_activity_at`),
    listCards(ctx, { ...now, due: "overdue" }), listCards(ctx, { ...now, dueFrom: new Date(), dueTo: new Date(Date.now() + 7 * 86_400_000) }),
    db.execute<{ comments: number; open: number }>(sql`select
      (select count(*)::int from comments m join cards c on c.id = m.card_id where c.workspace_id = ${who.workspaceId} and ${within(sql`m.created_at`)} and ${board ? sql`c.board_id = ${board}` : sql`true`} and ${me ? sql`m.author_id = ${who.userId}` : sql`true`}) as comments,
      (select count(*)::int from cards c join columns k on k.id = c.column_id join boards b on b.id = c.board_id where c.workspace_id = ${who.workspaceId} and k.kind = 'normal' and c.archived_at is null and b.archived_at is null and ${board ? sql`c.board_id = ${board}` : sql`true`} and ${me ? mine : sql`true`}) as open`),
    me ? [] : db.execute<{ name: string; finished: number; comments: number; actions: number }>(sql`
      select u.name, count(distinct a.card_id) filter (where ${finishing})::int as finished,
        (select count(*)::int from comments m join cards c on c.id = m.card_id where m.author_id = u.id and c.workspace_id = ${who.workspaceId} and ${within(sql`m.created_at`)} and ${board ? sql`c.board_id = ${board}` : sql`true`}) as comments,
        sum(1 + coalesce(jsonb_array_length(a.data->'also'), 0))::int as actions
      from activities a join users u on u.id = a.actor_id where a.workspace_id = ${who.workspaceId} and ${within(sql`a.created_at`)} and ${board ? sql`a.board_id = ${board}` : sql`true`}
      group by u.id, u.name order by 2 desc, 4 desc limit 50`).then((result) => result.rows),
    board ? [] : db.execute<{ name: string; finished: number; created: number }>(sql`
      select b.name, count(*) filter (where ${isFinished})::int as finished, count(*) filter (where ${isNew})::int as created
      from cards c join columns k on k.id = c.column_id join boards b on b.id = c.board_id where c.workspace_id = ${who.workspaceId}
      group by b.id, b.name, b.position having count(*) filter (where (${isFinished}) or (${isNew})) > 0 order by b.position limit 50`).then((result) => result.rows),
    db.select({ id: t.users.id, name: t.users.name }).from(t.members).innerJoin(t.users, eq(t.users.id, t.members.userId)).where(eq(t.members.workspaceId, who.workspaceId)),
  ]);
  const boardNames = board ? new Map<string, string>() : new Map((await db.select({ id: t.boards.id, name: t.boards.name }).from(t.boards).where(eq(t.boards.workspaceId, who.workspaceId))).map((row) => [row.id, row.name]));
  const names = new Map(members.map((row) => [row.id, row.name]));
  const day = (value: Date | string, hasTime = false) => formatDate(locale, value, hasTime, timeZone);
  const row = (note: (item: Row) => (string | null | false)[]) => (item: Row): Item => ({ text: item.title, cardId: item.id, note: joined([!board && item.board, ...note(item), !me && item.people]) });
  const dated = (card: CardSummary): Item => ({ text: card.title, cardId: card.id, note: joined([boardNames.get(card.boardId), card.dueAt && day(card.dueAt, card.dueHasTime), !me && card.assigneeIds.map((id) => names.get(id)).filter(Boolean).join(", ")]) });
  const list = (key: keyof typeof s.lists, items: Item[], total = items.length): List => ({ key, title: s.lists[key], items, total });
  const upcoming = next.cards.filter((card) => !late.cards.some((other) => other.id === card.id));

  const summary = {
    title: s.title[period], about: me ? place.user : place.board ?? place.workspace, from: from.toISOString(), to: to.toISOString(),
    range: `${day(from, period === "day" || period === "week")} – ${day(to, period === "day" || period === "week")}`,
    quiet: !finished.length && !created.length && !worked.length && !counts.rows[0]!.comments,
    numbers: [
      { label: s.finished, value: finished[0]?.total ?? 0 }, { label: s.created, value: created[0]?.total ?? 0 }, { label: s.comments, value: counts.rows[0]!.comments },
      { label: s.open, value: counts.rows[0]!.open }, { label: s.overdue, value: late.total },
    ],
    lists: [
      list("finished", finished.map(row((item) => [period !== "day" && day(new Date(item.at))])), finished[0]?.total),
      list("created", created.map(row((item) => [item.column])), created[0]?.total),
      list("worked", worked.map(row((item) => [item.column])), worked[0]?.total),
      list("overdue", late.cards.map(dated), late.total), list("next", upcoming.map(dated)),
      list("people", people.map((one) => ({ text: one.name, note: joined(s.person(one.finished, one.comments, one.actions)) }))),
      list("boards", boards.map((one) => ({ text: one.name, note: joined(s.board(one.finished, one.created)) }))),
    ].filter((part) => part.items.length),
  };
  return { ...summary, markdown: markdown(summary, who.workspaceId, locale), file: fileName(summary, period, locale) };
}

const plain = (text: string) => text.replace(/\s+/g, " ").replace(/[\\`*_[\]<>#|]/g, "\\$&");
export const cardUrl = (workspaceId: string, cardId: string) => `${env.appUrl}/ui/w/${workspaceId}/c/${cardId}`;
function markdown(summary: Omit<Summary, "markdown" | "file">, workspaceId: string, locale: Locale) {
  const s = words[locale];
  return [
    `# ${summary.title}: ${plain(summary.about)}`, summary.range,
    summary.numbers.map(({ label, value }) => `- **${label}:** ${value}`).join("\n"),
    ...(summary.quiet ? [s.nothing] : []),
    ...summary.lists.flatMap((part) => [`## ${part.title} (${part.total})`, [
      ...part.items.map((item) => `- ${item.cardId ? `[${plain(item.text)}](${cardUrl(workspaceId, item.cardId)})` : plain(item.text)}${item.note ? ` – ${plain(item.note)}` : ""}`),
      ...(part.total > part.items.length ? [`- ${s.more(part.total - part.items.length)}`] : []),
    ].join("\n")]),
  ].join("\n\n") + "\n";
}
const fileName = (summary: { about: string; to: string }, period: Period, locale: Locale) =>
  `panok-${words[locale].file}-${summary.about.toLocaleLowerCase("tr").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || period}-${{ day: "1d", week: "1w", month: "1m", year: "1y" }[period]}-${summary.to.slice(0, 10)}.md`;

/** The same as an e-mail: as much as fits a glance, the rest behind the button. */
export async function summaryMail(who: Who, data: { about: string; period: Period; from: string; to: string }, scope: Scope) {
  const summary = await summarize(who, data.about, data.period, { from: new Date(data.from), to: new Date(data.to) }, scope);
  const s = words[scope.locale], at = (cardId?: string) => (cardId ? cardUrl(who.workspaceId, cardId) : undefined);
  return {
    subject: `${summary.title}: ${summary.about} (${summary.range})`, heading: `${summary.title}: ${summary.about}`,
    lines: [summary.range, joined(summary.numbers.map(({ label, value }) => `${label} ${value}`))],
    parts: summary.lists.map((part) => ({ title: `${part.title} (${part.total})`, items: part.items.slice(0, 12).map((item) => ({ ...item, url: at(item.cardId) })), more: part.total > 12 ? s.more(part.total - 12) : undefined })),
    action: { label: s.open_, url: summaryUrl(who.workspaceId, data) },
  };
}
export const summaryUrl = (workspaceId: string, { about, period, from, to }: { about: string; period: string; from: string; to: string }) =>
  `${env.appUrl}/ui/w/${workspaceId}/profile/summaries?${new URLSearchParams({ about, period, from, to })}`;

/* ---- the ones that come by themselves ------------------------------------- */
const hourOf = (prefs: Record<string, unknown>) => (typeof prefs.summaryHour === "number" && prefs.summaryHour >= 0 && prefs.summaryHour <= 23 ? Math.floor(prefs.summaryHour) : SUMMARY_HOUR);
const zoneOf = (prefs: Record<string, unknown>) => (typeof prefs.timeZone === "string" ? prefs.timeZone : "Europe/Istanbul");

async function prefsOf(userId: string) { return found((await db.select({ prefs: t.users.prefs }).from(t.users).where(eq(t.users.id, userId)))[0]).prefs; }

export async function readSummary(ctx: Ctx, input: { about: string; period: Period; which: "current" | "last"; from?: Date; to?: Date; lang?: Locale }) {
  const prefs = await prefsOf(ctx.userId), timeZone = zoneOf(prefs);
  const span = input.from && input.to ? { from: input.from, to: input.to } : periodAt(input.period, input.which, new Date(), timeZone, hourOf(prefs));
  return summarize(ctx, input.about, input.period, span, { locale: input.lang ?? localeFor(prefs), timeZone });
}

export const listSummaries = (ctx: Ctx) => db.select({ about: t.summaries.about, period: t.summaries.period, via: t.summaries.via }).from(t.summaries)
  .where(and(eq(t.summaries.workspaceId, ctx.workspaceId), eq(t.summaries.userId, ctx.userId)));

/** `via: null` ends it. The first one covers the whole of the period going on. */
export async function chooseSummary(ctx: Ctx, { about, period, via }: { about: string; period: Period; via: "mail" | "md" | null }) {
  const key = { userId: ctx.userId, workspaceId: ctx.workspaceId, about, period };
  if (!via) return void (await db.delete(t.summaries).where(and(eq(t.summaries.userId, key.userId), eq(t.summaries.workspaceId, key.workspaceId), eq(t.summaries.about, about), eq(t.summaries.period, period))));
  const boardId = about === "me" || about === "workspace" ? null : about;
  if (boardId) found((await db.select({ id: t.boards.id }).from(t.boards).where(and(eq(t.boards.id, boardId), eq(t.boards.workspaceId, ctx.workspaceId))))[0]);
  const prefs = await prefsOf(ctx.userId);
  await db.insert(t.summaries).values({ ...key, boardId, via, coveredTo: lastEnd(period, new Date(), zoneOf(prefs), hourOf(prefs)) })
    .onConflictDoUpdate({ target: [t.summaries.userId, t.summaries.workspaceId, t.summaries.about, t.summaries.period], set: { via } });
}

/** Whose period has ended: each is handed to the outbox once. Safe to run from anywhere, any number of times at once. */
export async function runSummaries(now = new Date()) {
  const rows = await db.select({ wish: t.summaries, prefs: t.users.prefs }).from(t.summaries).innerJoin(t.users, and(eq(t.users.id, t.summaries.userId), isNull(t.users.disabledAt)));
  let made = 0;
  for (const { wish, prefs } of rows) {
    const scope = { timeZone: zoneOf(prefs), locale: localeFor(prefs) }, hour = hourOf(prefs);
    const { from: start, to } = periodAt(wish.period, "last", now, scope.timeZone, hour);
    if (to <= wish.coveredTo) continue;
    // Whoever moved the hour gets only what the last one did not tell.
    const from = start > wish.coveredTo ? start : wish.coveredTo;
    const late = now.getTime() - to.getTime() > 86_400_000;
    const quiet = late || (await summarize(wish, wish.about, wish.period, { from, to }, scope)).quiet;
    await db.transaction(async (tx) => {
      const claimed = await tx.update(t.summaries).set({ coveredTo: to }).where(and(eq(t.summaries.id, wish.id), lt(t.summaries.coveredTo, to))).returning({ id: t.summaries.id });
      if (!claimed.length || quiet) return;
      const file = wish.via === "md";
      await tx.insert(t.notifications).values({
        userId: wish.userId, workspaceId: wish.workspaceId, type: "summary", dedupeKey: `summary:${wish.id}:${to.toISOString()}`, listed: file,
        data: { about: wish.about, period: wish.period, from: from.toISOString(), to: to.toISOString(), title: words[scope.locale].title[wish.period] },
        email: file ? "none" : "pending", push: file && prefs.pushNotifications !== false ? "pending" : "none",
      }).onConflictDoNothing();
      made++;
    });
  }
  return made;
}
