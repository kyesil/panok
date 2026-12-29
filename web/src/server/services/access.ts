import { and, eq } from "drizzle-orm";
import { db, t } from "../db";
import type { KeyScope, Role } from "../db/schema";
import { AppError, found } from "../errors";

export type Via = "web" | "mobile" | "api" | "ai";

/** Who is acting. Built by the auth layer, never from request input. */
export type Actor = {
  userId: string;
  name: string;
  via: Via;
  key?: { workspaceId: string; scope: KeyScope; contacts: boolean };
};

/** An actor inside one workspace. Every tenant query takes this, so a missing membership check does not type-check. */
export type Ctx = Actor & { workspaceId: string; role: Role };

export async function enter(actor: Actor, workspaceId: string): Promise<Ctx> {
  if (actor.key && actor.key.workspaceId !== workspaceId) throw new AppError("not_found");
  const [member] = await db.select({ role: t.members.role }).from(t.members)
    .where(and(eq(t.members.workspaceId, workspaceId), eq(t.members.userId, actor.userId)));
  // Not a member and does not exist look the same from outside. A key never carries its owner's administrative role.
  const { role } = found(member);
  return { ...actor, workspaceId, role: actor.key ? "member" : role };
}

const RANK: Record<Role, number> = { member: 0, admin: 1, owner: 2 };
export function requireRole(ctx: Ctx, role: Role) {
  if (RANK[ctx.role] < RANK[role]) throw new AppError("forbidden");
}
