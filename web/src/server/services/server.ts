import { eq } from "drizzle-orm";
import { db, t, type Orm, type Tx } from "../db";
import { QUIET_SECONDS } from "../../lib/notify";
import type { Actor } from "./access";
import { record } from "./events";

const SERVER = 1;
/** How long a card must be left alone before what was done to it is told as one. 0: everything is told at once, one by one. */
export async function quietSeconds(tx: Tx | Orm = db) {
  const [row] = await tx.select({ seconds: t.serverSettings.quietSeconds }).from(t.serverSettings).where(eq(t.serverSettings.id, SERVER));
  return row?.seconds ?? QUIET_SECONDS;
}

export const readServer = async () => ({ quietSeconds: await quietSeconds() });

export const saveServer = (actor: Actor, values: { quietSeconds: number }) => db.transaction(async (tx) => {
  await tx.insert(t.serverSettings).values({ id: SERVER, ...values }).onConflictDoUpdate({ target: t.serverSettings.id, set: { ...values, updatedAt: new Date() } });
  await record(tx, "server.quiet", { actorId: actor.userId });
});
