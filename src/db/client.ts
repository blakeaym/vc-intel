import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "./schema";

export type DB = ReturnType<typeof createDb>;

export function createDb(url: string) {
  const sql = postgres(url, { max: 10, onnotice: () => {} });
  return Object.assign(drizzle(sql, { schema }), { $client: sql });
}

let singleton: DB | undefined;

/** Process-wide database handle. Server-side only. */
export function db(): DB {
  if (!singleton) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    singleton = createDb(url);
  }
  return singleton;
}
