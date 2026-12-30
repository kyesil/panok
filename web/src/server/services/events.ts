import { db, t, type Orm, type Tx } from "../db";

export type EventType =
  | "signin.web" | "signin.mobile" | "account.created" | "account.joined" | "account.updated" | "account.disabled" | "account.enabled" | "account.deleted"
  | "admin.given" | "admin.taken" | "password.set" | "password.changed" | "password.reset"
  | "session.ended" | "ai.changed" | "ai.rules" | "ai.limit" | "server.quiet"
  | "report.made" | "report.resolved" | "report.removed" | "block.made" | "block.undone";

/** What happened to an account. Work on cards is kept with the cards. */
export const record = (tx: Tx | Orm, type: EventType, who: { actorId?: string | null; subjectId?: string | null; workspaceId?: string | null }) => tx.insert(t.events).values({ type, ...who });
export const recordNow = (type: EventType, who: Parameters<typeof record>[2]) => record(db, type, who);
