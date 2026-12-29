import { and, eq, isNull, sql } from "drizzle-orm";
import { db, t } from "../db";
import type { Delivery } from "../db/schema";
import { sendMail } from "../mail";
import { pushToUser } from "../push";
import { describeNotification, localeFor, localeOf, type Locale } from "../../lib/describe";
import { env } from "../env";
import { fault } from "../faults";

const MAX_ATTEMPTS = 5;
const BATCH = 8;
/** Well inside a function's lifetime, so a slow provider never strands rows that were claimed but not tried. */
const BUDGET_MS = 45_000;

/** Delivers pending e-mails and pushes. Rows are leased a few at a time, so overlapping runs never send twice. */
export async function dispatchOutbox() {
  const start = Date.now();
  let delivered = 0;
  while (Date.now() - start < BUDGET_MS) {
    const count = await deliverBatch();
    delivered += count;
    if (count < BATCH) break;
  }
  return delivered;
}

async function deliverBatch() {
  const claimed = await db.execute<{ id: string }>(sql`
    update notifications set leased_until = now() + interval '2 minutes', attempts = attempts + 1
    where id in (
      select id from notifications
      where (email_state = 'pending' or push_state = 'pending')
        and (leased_until is null or leased_until < now()) and attempts < ${MAX_ATTEMPTS}
        and created_at > now() - interval '1 day'
      order by created_at limit ${BATCH} for update skip locked
    ) returning id`);
  await Promise.all(claimed.rows.map(({ id }) => deliver(id).catch((error) => fault("outbox", error))));
  return claimed.rows.length;
}

async function deliver(id: string) {
  const [row] = await db.select({
    note: t.notifications, user: t.users, actor: sql<string | null>`(select name from users a where a.id = ${t.notifications.actorId})`,
    cardTitle: t.cards.title, cardNumber: t.cards.number, boardName: t.boards.name,
  }).from(t.notifications)
    .innerJoin(t.users, and(eq(t.users.id, t.notifications.userId), isNull(t.users.disabledAt)))
    .innerJoin(t.cards, eq(t.cards.id, t.notifications.cardId))
    .innerJoin(t.boards, eq(t.boards.id, t.notifications.boardId))
    // Asked again at the last moment: whoever has left the workspace must not be told what is said in it.
    .innerJoin(t.members, and(eq(t.members.workspaceId, t.notifications.workspaceId), eq(t.members.userId, t.notifications.userId)))
    .where(eq(t.notifications.id, id));
  if (!row) return void (await db.update(t.notifications).set({ email: "none", push: "none", leasedUntil: null }).where(eq(t.notifications.id, id)));
  const { note, user } = row;
  const locale = localeFor(user.prefs);
  const timeZone = typeof user.prefs.timeZone === "string" ? user.prefs.timeZone : "Europe/Istanbul";
  const describe = (language: Locale) => describeNotification(language, note.type, { ...note.data, actor: row.actor }, timeZone);
  const text = describe(locale);
  const url = `${env.appUrl}/ui/w/${note.workspaceId}/c/${note.cardId}`;

  const attempt = async (state: Delivery, send: () => Promise<unknown>): Promise<Delivery> => {
    if (state !== "pending") return state;
    try { await send(); return "sent"; } catch (error) {
      fault("outbox", error);
      return note.attempts >= MAX_ATTEMPTS ? "failed" : "pending";
    }
  };
  // Someone who already saw it in the app does not need an e-mail about it.
  const email = await attempt(note.readAt && note.email === "pending" ? "none" : note.email, () => sendMail({
    to: user.email, locale, subject: `${text}: ${row.cardTitle}`, heading: row.cardTitle,
    lines: [text, ...(typeof note.data.excerpt === "string" ? [`“${note.data.excerpt}”`] : []), row.boardName],
    action: { label: locale === "tr" ? "Kartı aç" : "Open the card", url },
  }, note.id));
  const push = await attempt(note.push, () => pushToUser(user.id, (deviceLocale) => {
    const text = describe(localeOf(user.prefs.locale, localeOf(deviceLocale)));
    return {
      title: row.cardTitle, body: typeof note.data.excerpt === "string" ? `${text}: ${note.data.excerpt}` : text,
      data: { notificationId: note.id, workspaceId: note.workspaceId, boardId: note.boardId, cardId: note.cardId, userId: user.id, server: env.appUrl },
    };
  }));
  await db.update(t.notifications).set({ email, push, leasedUntil: null }).where(eq(t.notifications.id, id));
}
