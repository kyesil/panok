import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

/** Runs against its own database, which it empties. Refuses anything not named *_test. */
export default async function setup() {
  const url = process.env.TEST_PGURL ?? "postgres://panok:panok@127.0.0.1:5436/panok_test";
  if (!new URL(url).pathname.endsWith("_test")) throw new Error("TEST_PGURL must name a database ending in _test");
  const pool = new pg.Pool({ connectionString: url });
  await pool.query("drop schema public cascade; drop schema if exists drizzle cascade; create schema public;");
  await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  // Every change is told by itself here; what gathers them is tried in quiet.test.ts.
  await pool.query("insert into server_settings (id, quiet_seconds) values (1, 0)");
  await pool.end();
}
