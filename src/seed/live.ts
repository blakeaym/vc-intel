/**
 * The first live opportunity. It is a real record (not demo), but at setup it has no linked
 * evidence: the reasoning chain is written as hypotheses to test, and the dossier says so.
 * Evidence arrives through the QEC watch queries.
 */
import { eq } from "drizzle-orm";
import type { DB } from "@/db/client";
import { opportunities, sectors, themes } from "@/db/schema";

export async function ensureLiveOpportunity(d: DB) {
  const [sec] = await d.select().from(sectors).where(eq(sectors.slug, "ai-computing"));
  await d
    .insert(themes)
    .values({ sectorId: sec!.id, slug: "fault-tolerant-quantum", name: "Fault-tolerant quantum computing", description: "Error-corrected quantum computation and its enabling stack." })
    .onConflictDoNothing({ target: themes.slug });
  const [th] = await d.select().from(themes).where(eq(themes.slug, "fault-tolerant-quantum"));
  await d
    .insert(opportunities)
    .values({
      themeId: th!.id,
      slug: "qec-below-threshold",
      title: "Quantum error correction operating below threshold",
      summary:
        "Whether logical error rates now fall as codes grow on real hardware, and which layers of the stack (decoders, control electronics, cryo-CMOS, compilers) become the bottleneck and the business if they do.",
      patterns: ["new_capability", "reliability_improvement", "bottleneck_shift", "new_infrastructure"],
      status: "tracking",
      chain: {
        observedChange: "Hypothesis to test: multiple hardware groups report logical error per cycle decreasing as code distance increases.",
        enabledCapability: "Hypothesis: logical qubits whose reliability can be improved by adding physical qubits, rather than by better physics alone.",
        customerValue: "Hypothesis: long-term, algorithms that need deep circuits (chemistry, materials simulation). Near-term, value accrues to suppliers of the error-correction stack.",
        adoptionConditions: "Real-time decoding at hardware speed, physical error rates sustained at scale, and qubit counts in the thousands.",
        possibleCompanies: "Real-time decoder hardware and software, control and readout electronics, QEC-aware compilers, benchmarking and verification services.",
        wouldSupport: "Independent groups reproducing error suppression on different platforms; decoders meeting latency budgets in hardware; vendor roadmaps funded and on schedule.",
        wouldRefute: "Error suppression stalling at larger distances (correlated errors, leakage, cosmic rays), or decoding latency growing faster than hardware cycles allow.",
      },
      dossier: {
        whatItIs: "Tracking whether error-corrected quantum memory and logic now scale on hardware, and who supplies the enabling stack.",
        coverageLimitations:
          "Set up on 2026-11-28 with no linked evidence. Everything in the reasoning chain is a hypothesis written at setup, not a finding. Sources: arXiv, OpenAlex, GitHub. No vendor roadmaps, procurement records or private data yet. Claim extraction needs a model key and is off.",
      },
    })
    .onConflictDoNothing({ target: opportunities.slug });
}
