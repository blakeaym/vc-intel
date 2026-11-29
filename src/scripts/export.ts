/**
 * Exports your research (theses, conviction history, forecasts with full event history, notes,
 * watchlist, opportunities with linked evidence) to a timestamped JSON file under ./exports.
 *   npm run export
 */
import "@/lib/load-env";
import { mkdirSync, writeFileSync } from "node:fs";
import { db } from "@/db/client";
import * as s from "@/db/schema";

const d = db();
const out = {
  exportedAt: new Date().toISOString(),
  theses: await d.select().from(s.theses),
  thesisEvents: await d.select().from(s.thesisEvents),
  forecasts: await d.select().from(s.forecasts),
  forecastEvents: await d.select().from(s.forecastEvents),
  notes: await d.select().from(s.notes),
  watchlist: await d.select().from(s.watchlist),
  opportunities: await d.select().from(s.opportunities),
  opportunityEvidence: await d.select().from(s.opportunityEvidence),
  claims: await d.select().from(s.claims),
  methodologyChanges: await d.select().from(s.methodologyChanges),
  pipelineVersions: await d.select().from(s.pipelineVersions),
};
mkdirSync("exports", { recursive: true });
const file = `exports/vc-intel-${out.exportedAt.replace(/[:.]/g, "-")}.json`;
writeFileSync(file, JSON.stringify(out, null, 2));
console.log(`wrote ${file}`);
await d.$client.end();
