import { and, asc, eq, isNull, lt, ne, sql } from "drizzle-orm";
import { db, t } from "../db";
import { fault } from "../faults";
import { mutate } from "./mutation";
import { dispatchOutbox } from "./outbox";
import { runSummaries } from "./summaries";
import { emptyTrash, readFiles, sweepUploads } from "./files";

const isDue = and(lt(t.cards.remindAt, sql`now()`), sql`${t.cards.remindedFor} is distinct from ${t.cards.remindAt}`, isNull(t.cards.archivedAt),
  sql`exists (select 1 from columns k join boards b on b.id = k.board_id where k.id = ${t.cards.columnId} and k.kind = 'normal' and b.archived_at is null)`);

/** Finds reminders whose moment has come, oldest first. Safe to run from anywhere, any number of times at once. */
export async function runReminders() {
  const due = await db.select({ id: t.cards.id, workspaceId: t.cards.workspaceId }).from(t.cards).where(isDue).orderBy(asc(t.cards.remindAt)).limit(200);
  for (const { id, workspaceId } of due) {
    await mutate({ workspaceId, userId: null, name: "Panok", via: "web" }, async (m) => {
      // Asked again under the lock: another run may have been first, or the job was finished in the meantime.
      const [card] = await m.tx.update(t.cards).set({ remindedFor: sql`${t.cards.remindAt}` })
        .where(and(eq(t.cards.id, id), isDue)).returning();
      if (!card?.dueAt || !card.remindAt) return;
      // A reminder that is more than a day late helps nobody.
      if (card.remindAt.getTime() < Date.now() - 86_400_000) return;
      const doing = await m.tx.select({ id: t.assignees.userId }).from(t.assignees).where(eq(t.assignees.cardId, id));
      const people = doing.length ? doing.map((row) => row.id) : await m.audience(id);
      await m.notify(people, card, "reminder", { dueAt: card.dueAt.toISOString(), hasTime: card.dueHasTime }, `reminder:${id}:${card.remindAt.toISOString()}`);
    });
  }
  return due.length;
}

let lastRun = 0;
/** Piggybacks on normal polling, so reminders are prompt while anyone has Panok open, even with a once-a-day cron. */
export async function maybeRunReminders() {
  if (Date.now() - lastRun < 30_000) return;
  lastRun = Date.now();
  await runReminders();
  await runSummaries();
  await dispatchOutbox();
}

export async function runMaintenance() {
  const reminders = await runReminders();
  await runSummaries();
  const delivered = await dispatchOutbox();
  await db.delete(t.changes).where(lt(t.changes.createdAt, sql`now() - interval '7 days'`));
  await db.delete(t.sessions).where(lt(t.sessions.expiresAt, sql`now()`));
  await db.delete(t.rateLimits).where(lt(t.rateLimits.resetAt, sql`now()`));
  await db.delete(t.notifications).where(and(lt(t.notifications.createdAt, sql`now() - interval '90 days'`), ne(t.notifications.email, "pending")));
  await db.delete(t.faults).where(lt(t.faults.lastAt, sql`now() - interval '30 days'`));
  await db.delete(t.events).where(lt(t.events.createdAt, sql`now() - interval '180 days'`));
  await db.delete(t.reports).where(lt(t.reports.resolvedAt, sql`now() - interval '180 days'`));
  await sweepUploads();
  await emptyTrash();
  await readFiles(undefined, 100);
  return { reminders, delivered };
}

let timer: ReturnType<typeof setInterval> | undefined;
/** A server that keeps running looks after its own reminders. On Vercel nothing keeps running, so a cron calls /api/cron/run. */
export function startScheduler() {
  if (timer || process.env.VERCEL || process.env.VITEST) return;
  let round = 0;
  timer = setInterval(() => {
    // Every minute the reminders, once an hour the cleaning as well.
    const work = round++ % 60 === 0 ? runMaintenance() : runReminders().then(() => runSummaries()).then(() => dispatchOutbox());
    work.catch((error) => fault("scheduler", error));
  }, 60_000);
  timer.unref();
}
