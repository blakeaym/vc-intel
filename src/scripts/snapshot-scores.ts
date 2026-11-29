/** Appends a score snapshot for every live opportunity:  npm run scores:snapshot */
import "@/lib/load-env";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { opportunities } from "@/db/schema";
import { snapshotScores } from "@/lib/scoring";

const ops = await db().select().from(opportunities).where(eq(opportunities.isDemo, false));
for (const o of ops) {
  const r = await snapshotScores(db(), o.id);
  console.log(o.slug, Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.value])));
}
await db().$client.end();
