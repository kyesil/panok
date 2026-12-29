import { attachDatabasePool } from "@vercel/functions";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { env } from "../env";
import * as schema from "./schema";

const create = () => {
  const pool = new pg.Pool({ connectionString: env.pgUrl, max: process.env.VERCEL ? 5 : 10, idleTimeoutMillis: 10_000 });
  pool.on("error", (error) => console.error("[db] idle client error", error.message));
  if (process.env.VERCEL) attachDatabasePool(pool);
  return { pool, orm: drizzle(pool, { schema }) };
};

// Reused across hot reloads in development.
const holder = globalThis as { __panokDb?: ReturnType<typeof create> };
const instance = () => (holder.__panokDb ??= create());

export type Orm = ReturnType<typeof create>["orm"];
export type Tx = Parameters<Parameters<Orm["transaction"]>[0]>[0];
export const db: Orm = new Proxy({} as Orm, { get: (_, key) => Reflect.get(instance().orm, key, instance().orm) });
export const closeDb = async () => { await holder.__panokDb?.pool.end(); holder.__panokDb = undefined; };
export * as t from "./schema";
