import "../lib/load-env";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import path from "node:path";
import { createDb } from "./client";
import { ensureBaseline } from "./baseline";

export async function runMigrations(url: string) {
  const d = createDb(url);
  try {
    await migrate(d, { migrationsFolder: path.join(import.meta.dirname, "migrations") });
    await ensureBaseline(d);
  } finally {
    await d.$client.end();
  }
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  runMigrations(url).then(() => console.log("migrations applied"));
}
