/** Brings the database up to date and creates the first administrator. Safe to run on every deploy. */
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { closeDb, db, t } from "../src/server/db";
import { env } from "../src/server/env";
import { createUser } from "../src/server/services/auth";

await migrate(db, { migrationsFolder: "./drizzle" });
console.log("Database is up to date.");

const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(t.users);
if (env.adminEmail && env.adminPassword) {
  const [existing] = await db.select().from(t.users).where(eq(t.users.email, env.adminEmail));
  if (existing) console.log(`Administrator ${env.adminEmail} already exists; left unchanged.`);
  else {
    if (env.adminPassword.length < 8) throw new Error("ADMIN_PASSWORD must have at least 8 characters.");
    await db.transaction((tx) => createUser(tx, { email: env.adminEmail, name: env.adminName, password: env.adminPassword, isAdmin: true, locale: "tr" }));
    console.log(`Administrator ${env.adminEmail} created.`);
  }
} else if (!count) console.warn("No accounts yet. Set ADMIN_EMAIL and ADMIN_PASSWORD, then run this again.");
await closeDb();
