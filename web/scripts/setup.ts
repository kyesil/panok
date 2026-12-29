/** Brings the database up to date and creates the first administrator and the test account. Safe to run on every deploy. */
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { closeDb, db, t } from "../src/server/db";
import { env } from "../src/server/env";
import { renameAdmin } from "../src/server/services/admin";
import { createUser } from "../src/server/services/auth";

await migrate(db, { migrationsFolder: "./drizzle" });
console.log("Database is up to date.");

const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(t.users);
if (env.adminEmail && env.adminPassword) {
  const [existing] = await db.select().from(t.users).where(eq(t.users.email, env.adminEmail));
  if (existing) console.log(`Administrator ${env.adminEmail} already exists; left unchanged.`);
  else {
    if (env.adminPassword.length < 8) throw new Error("ADMIN_PASSWORD must have at least 8 characters.");
    if (env.adminEmailBefore && await renameAdmin(env.adminEmailBefore, { email: env.adminEmail, name: env.adminName, password: env.adminPassword })) console.log("The administrator has a new address and password.");
    else {
      await db.transaction((tx) => createUser(tx, { email: env.adminEmail, name: env.adminName, password: env.adminPassword, isAdmin: true, locale: "tr" }));
      console.log("Administrator created.");
    }
  }
} else if (!count) console.warn("No accounts yet. Set ADMIN_EMAIL and ADMIN_PASSWORD, then run this again.");

// An ordinary account in a workspace of its own, for store reviewers: it sees nothing of the team.
if (env.testEmail && env.testPassword) {
  const [existing] = await db.select().from(t.users).where(eq(t.users.email, env.testEmail));
  if (existing) console.log("The test account already exists; left unchanged.");
  else {
    if (env.testPassword.length < 8) throw new Error("TEST_PASSWORD must have at least 8 characters.");
    await db.transaction((tx) => createUser(tx, { email: env.testEmail, name: "Test Account", password: env.testPassword, locale: "en" }));
    console.log("Test account created.");
  }
}
await closeDb();
