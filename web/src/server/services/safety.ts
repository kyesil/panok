import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { localeFor } from "../../lib/describe";
import { background } from "../background";
import { db, t } from "../db";
import type { ReportReason } from "../db/schema";
import { env } from "../env";
import { AppError, found } from "../errors";
import { sendMail } from "../mail";
import type { Actor, Ctx } from "./access";
import { limit } from "./auth";
import { plainText } from "./cards";
import { record } from "./events";
import { cancelDeliveries } from "./mutation";

export type NewReport = { kind: "comment" | "file" | "person"; targetId: string; reason: ReportReason; note?: string | null };

/** What is reported, read from the workspace the person is in: what they cannot see they cannot report. */
async function subjectOf(ctx: Ctx, { kind, targetId }: NewReport) {
  if (kind === "comment") {
    const comment = found((await db.select().from(t.comments).where(and(eq(t.comments.workspaceId, ctx.workspaceId), eq(t.comments.id, targetId))))[0]);
    return { subjectId: comment.authorId, cardId: comment.cardId, excerpt: plainText(comment.body).slice(0, 2000) };
  }
  if (kind === "file") {
    const file = found((await db.select().from(t.attachments).where(and(eq(t.attachments.workspaceId, ctx.workspaceId), eq(t.attachments.id, targetId), eq(t.attachments.status, "ready"))))[0]);
    return { subjectId: file.uploaderId, cardId: file.cardId, excerpt: file.name };
  }
  found((await db.select().from(t.members).where(and(eq(t.members.workspaceId, ctx.workspaceId), eq(t.members.userId, targetId))))[0]);
  return { subjectId: targetId, cardId: null, excerpt: null };
}

export async function makeReport(ctx: Ctx, input: NewReport) {
  const subject = await subjectOf(ctx, input);
  if (subject.subjectId === ctx.userId) throw new AppError("invalid", "This is your own");
  // Asked twice about the same thing, it stays one request.
  const [open] = await db.select({ id: t.reports.id }).from(t.reports).where(and(
    eq(t.reports.reporterId, ctx.userId), eq(t.reports.kind, input.kind), eq(t.reports.targetId, input.targetId), isNull(t.reports.resolvedAt)));
  if (open) return;
  await limit(`report:${ctx.userId}`, 30, 3600);
  await db.transaction(async (tx) => {
    await tx.insert(t.reports).values({ ...input, ...subject, reporterId: ctx.userId, workspaceId: ctx.workspaceId });
    await record(tx, "report.made", { actorId: ctx.userId, subjectId: subject.subjectId, workspaceId: ctx.workspaceId });
  });
  background("report", tellAdmins(ctx.userId));
}

/** Says only that something is waiting. What was written stays in Panok. */
const tellAdmins = (reporterId: string) => async () => {
  const admins = await db.select().from(t.users).where(and(eq(t.users.isAdmin, true), isNull(t.users.disabledAt), ne(t.users.id, reporterId)));
  await Promise.all(admins.filter((admin) => admin.prefs.emailNotifications !== false).map((admin) => {
    const locale = localeFor(admin.prefs), tr = locale === "tr";
    return sendMail({
      to: admin.email, locale, subject: tr ? "Panok'ta incelemenizi bekleyen bir şikâyet var" : "A report in Panok is waiting for you",
      heading: tr ? "Yeni bir şikâyet var" : "There is a new report",
      lines: [tr ? "Ayrıntıları yönetim panelinde görebilirsiniz." : "You can see the details in the admin panel."],
      action: { label: tr ? "Şikâyeti aç" : "Open the report", url: `${env.appUrl}/ui/admin/reports` },
    });
  }));
};

export const blockedBy = (userId: string) => db.select({ id: t.users.id, name: t.users.name }).from(t.blocks)
  .innerJoin(t.users, eq(t.users.id, t.blocks.blockedId)).where(eq(t.blocks.userId, userId)).orderBy(t.blocks.createdAt);

/** Hides someone's comments and stops their notifications, for the one who asks. Cards stay shared: the work goes on. */
export async function block(actor: Actor, otherId: string) {
  if (otherId === actor.userId) throw new AppError("invalid", "This is you");
  const { rows: [shared] } = await db.execute<{ id: string }>(sql`
    select a.workspace_id id from workspace_members a join workspace_members b on b.workspace_id = a.workspace_id
    where a.user_id = ${actor.userId} and b.user_id = ${otherId} limit 1`);
  found(shared);
  await limit(`report:${actor.userId}`, 30, 3600);
  await db.transaction(async (tx) => {
    const made = await tx.insert(t.blocks).values({ userId: actor.userId, blockedId: otherId }).onConflictDoNothing().returning();
    if (!made.length) return;
    await cancelDeliveries(tx, and(eq(t.notifications.userId, actor.userId), eq(t.notifications.actorId, otherId)));
    await tx.insert(t.reports).values({ kind: "block", reporterId: actor.userId, subjectId: otherId, targetId: otherId });
    await record(tx, "block.made", { actorId: actor.userId, subjectId: otherId });
  });
}

export async function unblock(actor: Actor, otherId: string) {
  await db.transaction(async (tx) => {
    const gone = await tx.delete(t.blocks).where(and(eq(t.blocks.userId, actor.userId), eq(t.blocks.blockedId, otherId))).returning();
    if (!gone.length) return;
    await tx.update(t.reports).set({ resolvedAt: new Date(), resolvedBy: actor.userId })
      .where(and(eq(t.reports.kind, "block"), eq(t.reports.reporterId, actor.userId), eq(t.reports.subjectId, otherId), isNull(t.reports.resolvedAt)));
    await record(tx, "block.undone", { actorId: actor.userId, subjectId: otherId });
  });
}
