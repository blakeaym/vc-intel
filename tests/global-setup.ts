import postgres from "postgres";
import { runMigrations } from "../src/db/migrate";

export const TEST_URL = process.env.TEST_DATABASE_URL ?? "postgres://vcintel:vcintel@127.0.0.1:5432/vcintel_test";

export default async function setup() {
  const u = new URL(TEST_URL);
  const name = u.pathname.slice(1);
  if (!name.endsWith("_test")) throw new Error("refusing to reset a database whose name does not end in _test");
  const admin = postgres({ host: u.hostname, port: Number(u.port || 5432), user: u.username, password: u.password, database: "postgres", onnotice: () => {} });
  await admin.unsafe(`drop database if exists "${name}" with (force)`);
  await admin.unsafe(`create database "${name}"`);
  await admin.end();
  await runMigrations(TEST_URL);
  process.env.TEST_DATABASE_URL = TEST_URL;
}
