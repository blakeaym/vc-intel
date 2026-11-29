/**
 * DEMO DATA for design review. Every record is fictional and flagged is_demo = true; the UI marks
 * it DEMO everywhere and live views exclude it by default. Remove with: npm run db:seed-demo -- --remove
 *
 * No real people, companies, papers or measurements are represented here.
 */
import "@/lib/load-env";
import { eq, inArray, sql } from "drizzle-orm";
import { db, type DB } from "@/db/client";
import * as s from "@/db/schema";
import { upsertItem } from "@/lib/ingest/store";
import { ensureBaseline } from "@/db/baseline";

type DemoOpp = {
  slug: string;
  sector: string;
  theme: string;
  title: string;
  summary: string;
  patterns: string[];
  // [technical_progress, commercial_readiness, evidence_strength, independent_adoption, economic_leverage, attention, momentum, uncertainty, relevance] at 3 dates
  scores: [number[], number[], number[]];
  claims: { text: string; label: "observed_fact" | "source_claim" | "interpretation" | "forecast"; stance: "supports" | "contradicts" | "context"; origin: string; days: number }[];
};

const DIMS = ["technical_progress", "commercial_readiness", "evidence_strength", "independent_adoption", "economic_leverage", "attention", "momentum", "uncertainty", "relevance"];

const OPPS: DemoOpp[] = [
  {
    slug: "demo-verified-codegen",
    sector: "ai-computing",
    theme: "demo-ai-reliability",
    title: "Formally verified code generation for safety-critical firmware",
    summary: "Fictional: model-generated code paired with automatic proofs crosses a reliability bar where certification bodies accept it for low-criticality components.",
    patterns: ["reliability_improvement", "procurement_change"],
    scores: [[0.35, 0.15, 0.4, 0.1, 0.5, 0.2, 0.5, 0.7, 0.8], [0.5, 0.2, 0.55, 0.2, 0.6, 0.3, 0.65, 0.6, 0.8], [0.62, 0.3, 0.68, 0.3, 0.65, 0.35, 0.72, 0.5, 0.85]],
    claims: [
      { text: "Demo Lab A reports proofs discharged automatically for 71% of generated functions on a fictional benchmark.", label: "source_claim", stance: "supports", origin: "a", days: 160 },
      { text: "A second fictional group reproduces the result with a different prover at 64%.", label: "observed_fact", stance: "supports", origin: "b", days: 60 },
      { text: "Demo certification body issues draft guidance allowing tool-qualified generated code.", label: "observed_fact", stance: "supports", origin: "c", days: 20 },
      { text: "Benchmark functions are short; proof rates on long functions remain under 20%.", label: "interpretation", stance: "contradicts", origin: "d", days: 40 },
    ],
  },
  {
    slug: "demo-inference-asic-cost",
    sector: "ai-computing",
    theme: "demo-ai-infra",
    title: "Inference cost threshold for always-on video understanding",
    summary: "Fictional: per-hour cost of continuous video analysis falls below the price of a human monitor for retail and logistics sites.",
    patterns: ["cost_threshold", "customer_pain_addressable"],
    scores: [[0.6, 0.3, 0.5, 0.25, 0.7, 0.7, 0.55, 0.5, 0.5], [0.65, 0.4, 0.55, 0.35, 0.75, 0.85, 0.6, 0.45, 0.5], [0.7, 0.5, 0.6, 0.45, 0.8, 0.9, 0.58, 0.4, 0.55]],
    claims: [
      { text: "Demo Vendor X lists a price of $0.04 per stream-hour.", label: "source_claim", stance: "supports", origin: "e", days: 90 },
      { text: "Ten fictional outlets repeat the same launch announcement.", label: "source_claim", stance: "context", origin: "e", days: 89 },
      { text: "A fictional pilot at a demo warehouse ran 400 cameras for 3 months.", label: "observed_fact", stance: "supports", origin: "f", days: 30 },
    ],
  },
  {
    slug: "demo-humanoid-teleop-data",
    sector: "robotics-automation",
    theme: "demo-robot-learning",
    title: "Teleoperation data marketplaces for robot foundation models",
    summary: "Fictional: the bottleneck in general-purpose manipulation shifts from model architecture to diverse, licensed demonstration data.",
    patterns: ["bottleneck_shift", "new_distribution"],
    scores: [[0.3, 0.1, 0.3, 0.05, 0.4, 0.5, 0.6, 0.8, 0.6], [0.4, 0.15, 0.4, 0.1, 0.45, 0.7, 0.7, 0.75, 0.6], [0.45, 0.2, 0.45, 0.15, 0.5, 0.85, 0.75, 0.7, 0.65]],
    claims: [
      { text: "Demo Lab B shows success rate scaling with demonstration diversity, not count.", label: "source_claim", stance: "supports", origin: "g", days: 120 },
      { text: "No fictional buyer has yet paid for third-party demonstration data.", label: "interpretation", stance: "contradicts", origin: "h", days: 15 },
    ],
  },
  {
    slug: "demo-crispr-dx-pointofcare",
    sector: "bio-health",
    theme: "demo-diagnostics",
    title: "Point-of-care CRISPR diagnostics under new reimbursement codes",
    summary: "Fictional: a reimbursement change makes 20-minute molecular tests at clinics economically viable.",
    patterns: ["regulatory_change", "business_model_change"],
    scores: [[0.7, 0.3, 0.5, 0.3, 0.5, 0.3, 0.4, 0.5, 0.7], [0.72, 0.45, 0.6, 0.35, 0.6, 0.35, 0.55, 0.45, 0.7], [0.72, 0.55, 0.65, 0.4, 0.68, 0.3, 0.6, 0.4, 0.75]],
    claims: [
      { text: "Demo regulator publishes a new billing code for rapid molecular tests.", label: "observed_fact", stance: "supports", origin: "i", days: 70 },
      { text: "Fictional clinic network reports 1,200 tests in a pilot.", label: "source_claim", stance: "supports", origin: "j", days: 25 },
    ],
  },
  {
    slug: "demo-sodium-grid-storage",
    sector: "energy-climate",
    theme: "demo-storage",
    title: "Sodium-ion cells for 4-hour grid storage",
    summary: "Fictional: cell cost and cycle life cross the threshold where sodium-ion beats lithium iron phosphate for stationary storage.",
    patterns: ["cost_threshold", "supply_chain"],
    scores: [[0.55, 0.35, 0.45, 0.3, 0.6, 0.45, 0.5, 0.55, 0.4], [0.6, 0.4, 0.5, 0.35, 0.62, 0.5, 0.45, 0.55, 0.4], [0.6, 0.42, 0.52, 0.35, 0.6, 0.55, 0.4, 0.6, 0.4]],
    claims: [
      { text: "Demo manufacturer claims 6,000 cycles at 80% capacity.", label: "source_claim", stance: "supports", origin: "k", days: 200 },
      { text: "Fictional lithium price fall erodes the cost advantage.", label: "interpretation", stance: "contradicts", origin: "l", days: 50 },
    ],
  },
  {
    slug: "demo-additive-alloys",
    sector: "materials-manufacturing",
    theme: "demo-additive",
    title: "Qualified additive alloys for aerospace spare parts",
    summary: "Fictional: certified printable alloys let airlines print out-of-production spares on demand.",
    patterns: ["procurement_change", "new_infrastructure"],
    scores: [[0.5, 0.25, 0.4, 0.2, 0.55, 0.2, 0.5, 0.6, 0.3], [0.52, 0.3, 0.45, 0.25, 0.55, 0.22, 0.52, 0.58, 0.3], [0.55, 0.35, 0.5, 0.3, 0.58, 0.25, 0.55, 0.55, 0.3]],
    claims: [{ text: "Demo airline qualifies its first printed bracket.", label: "observed_fact", stance: "supports", origin: "m", days: 100 }],
  },
  {
    slug: "demo-leo-optical-backhaul",
    sector: "space-defense-infra",
    theme: "demo-space-comms",
    title: "Optical inter-satellite links as backhaul for remote industry",
    summary: "Fictional: optical crosslinks lower latency and cost enough for mining and offshore sites to drop fibre plans.",
    patterns: ["new_infrastructure", "convergence"],
    scores: [[0.45, 0.2, 0.35, 0.1, 0.5, 0.4, 0.55, 0.7, 0.35], [0.5, 0.25, 0.4, 0.15, 0.52, 0.45, 0.6, 0.65, 0.35], [0.55, 0.3, 0.42, 0.2, 0.55, 0.5, 0.62, 0.62, 0.4]],
    claims: [{ text: "Demo operator reports 99.2% link availability over a fictional quarter.", label: "source_claim", stance: "supports", origin: "n", days: 45 }],
  },
];

const DAY = 86400_000;

export async function seedDemo(d: DB) {
  await ensureBaseline(d);
  const [demoSource] = await d.select().from(s.sources).where(eq(s.sources.key, "demo"));
  const sectorRows = await d.select().from(s.sectors);
  const now = Date.now();

  for (const o of OPPS) {
    const sector = sectorRows.find((x) => x.slug === o.sector)!;
    await d.insert(s.themes).values({ sectorId: sector.id, slug: o.theme, name: `Demo theme: ${o.theme.replace("demo-", "")}` }).onConflictDoNothing({ target: s.themes.slug });
    const [theme] = await d.select().from(s.themes).where(eq(s.themes.slug, o.theme));
    const [opp] = await d
      .insert(s.opportunities)
      .values({
        themeId: theme!.id,
        slug: o.slug,
        title: o.title,
        summary: o.summary,
        patterns: o.patterns,
        isDemo: true,
        lastSubstantiveUpdateAt: new Date(now - 3 * DAY),
        chain: {
          observedChange: "Demo: a fictional measured change.",
          enabledCapability: "Demo: what that change makes possible.",
          customerValue: "Demo: who benefits and how much.",
          adoptionConditions: "Demo: what must also be true.",
          possibleCompanies: "Demo: kinds of companies that could be built.",
          wouldSupport: "Demo: evidence that would strengthen this.",
          wouldRefute: "Demo: evidence that would weaken this.",
        },
        dossier: { whatItIs: o.summary, coverageLimitations: "Demo record. Fictional content for design review only." },
      })
      .onConflictDoNothing({ target: s.opportunities.slug })
      .returning();
    if (!opp) continue; // already seeded

    for (const [i, c] of o.claims.entries()) {
      const doc = await upsertItem(
        d,
        demoSource!.id,
        {
          externalIds: {},
          canonicalUrl: `https://demo.invalid/${o.slug}/${c.origin}/${i}`,
          docType: "article",
          title: `DEMO source ${c.origin.toUpperCase()}${i}: ${c.text.slice(0, 60)}`,
          authors: [{ name: `Demo Author ${c.origin.toUpperCase()}` }],
          publishedAt: new Date(now - c.days * DAY),
          excerpt: `DEMO. ${c.text}`,
          rights: { access: "open", notes: "fictional demo record" },
        },
        { isDemo: true, now: new Date(now - c.days * DAY) },
      );
      const [cl] = await d
        .insert(s.claims)
        .values({ documentId: doc.documentId, text: c.text, quote: c.text, label: c.label, isDemo: true, createdAt: new Date(now - c.days * DAY) })
        .returning();
      await d.insert(s.opportunityEvidence).values({ opportunityId: opp.id, claimId: cl!.id, stance: c.stance, addedAt: new Date(now - c.days * DAY) });
      await d.insert(s.opportunityDocuments).values({ opportunityId: opp.id, documentId: doc.documentId, method: "demo", addedAt: new Date(now - c.days * DAY) }).onConflictDoNothing();
    }

    const dates = [180, 90, 5].map((days) => new Date(now - days * DAY));
    for (const [k, vals] of o.scores.entries()) {
      await d.insert(s.scoreSnapshots).values(
        DIMS.map((dim, j) => ({
          opportunityId: opp.id,
          dimension: dim,
          value: vals[j]!,
          inputs: { demo: true, note: "fictional value for design review" },
          isDemo: true,
          computedAt: dates[k]!,
        })),
      );
    }
  }

  // People and companies (fictional), with typed, sourced edges.
  const [anyDoc] = await d.select().from(s.documents).where(eq(s.documents.isDemo, true)).limit(1);
  const people = await d
    .insert(s.entities)
    .values([
      { kind: "person", name: "Demo Researcher Ada", summary: "Fictional. Prover-guided code generation.", whyAttention: "Demo: first author on the replicated result; maintains the evaluation harness.", isDemo: true, profile: { scientific: 0.7, engineering: 0.8, community: 0.6, commercial: 0.1 } },
      { kind: "person", name: "Demo Engineer Bram", summary: "Fictional. Built the open decoder library.", whyAttention: "Demo: library adopted by three unrelated groups.", isDemo: true, profile: { scientific: 0.3, engineering: 0.9, community: 0.8, commercial: 0.2 } },
      { kind: "lab", name: "Demo Lab A", summary: "Fictional university lab.", isDemo: true },
      { kind: "company", name: "Demo Robotics Co.", summary: "Fictional company. Teleoperation hardware.", isDemo: true, profile: { funding: "Demo: undisclosed", traction: "Demo: two pilots" } },
    ])
    .returning();
  const [ada, bram, labA, co] = people;
  await d.insert(s.edges).values([
    { srcEntityId: ada!.id, dstEntityId: labA!.id, relType: "affiliated_with", provenanceDocumentId: anyDoc?.id, confidence: 0.95, isDemo: true, provenanceNote: "Demo: author affiliation on paper" },
    { srcEntityId: ada!.id, dstEntityId: bram!.id, relType: "coauthored", provenanceDocumentId: anyDoc?.id, confidence: 0.9, isDemo: true, provenanceNote: "Demo: shared author list" },
    { srcEntityId: bram!.id, dstEntityId: co!.id, relType: "works_on_topic", confidence: 0.4, isDemo: true, provenanceNote: "Demo: same topic only — not employment" },
  ]);
  const [codegen] = await d.select().from(s.opportunities).where(eq(s.opportunities.slug, "demo-verified-codegen"));
  await d.insert(s.opportunityEntities).values([
    { opportunityId: codegen!.id, entityId: ada!.id, role: "researcher", note: "Demo" },
    { opportunityId: codegen!.id, entityId: labA!.id, role: "lab", note: "Demo" },
  ]).onConflictDoNothing();

  await d.insert(s.companyConcepts).values({
    opportunityId: codegen!.id,
    name: "Demo concept: proof-carrying firmware toolchain",
    isDemo: true,
    body: {
      customer: "Tier-2 automotive and medical device suppliers",
      problem: "Certification cost per line of safety-critical code",
      product: "Code generation that emits code plus machine-checkable proofs and a qualification kit",
      whyNow: "Demo: draft guidance accepts tool-qualified generated code",
      enablingEvidence: "Demo: two independent proof-rate results",
      alternatives: "Manual coding with static analysis; existing qualified code generators",
      missingConditions: "Proof rates on long functions; auditor acceptance",
      businessModel: "Per-seat plus per-certification fee",
      competition: "Incumbent toolchain vendors could add this",
      defensibility: "Qualification artifacts and auditor relationships",
      capitalIntensity: "Low to medium",
      firstExperiment: "Run three customer modules through the pipeline with an auditor observing",
      failureModes: "Auditors refuse; proof rate plateaus; incumbents bundle it free",
    },
  });

  const [thesis] = await d
    .insert(s.theses)
    .values({
      title: "Demo thesis: verification becomes the bottleneck for AI-written code",
      statement: "Fictional: the value in AI coding shifts from generation to verification and certification.",
      assumptions: ["Generation quality keeps improving", "Regulators accept machine-checked proofs"],
      dependencies: ["demo-verified-codegen"],
      milestones: [
        { text: "Second independent proof-rate result", status: "met" },
        { text: "Final certification guidance", due: new Date(now + 200 * DAY).toISOString().slice(0, 10), status: "open" },
      ],
      openQuestions: ["Who pays for qualification kits?"],
      opportunityId: codegen!.id,
      isDemo: true,
    })
    .returning();
  await d.insert(s.thesisEvents).values([
    { thesisId: thesis!.id, conviction: "low", reason: "Demo: single unreplicated result", createdAt: new Date(now - 150 * DAY) },
    { thesisId: thesis!.id, conviction: "medium", reason: "Demo: independent replication", createdAt: new Date(now - 60 * DAY) },
  ]);

  const [fc] = await d
    .insert(s.forecasts)
    .values({
      author: "user",
      text: "Demo: a certification body publishes final guidance accepting tool-qualified generated code within 12 months.",
      resolutionCriteria: "Demo: final (not draft) guidance document is published.",
      horizonAt: new Date(now + 300 * DAY),
      probability: 0.35,
      evidenceSnapshot: { claimIds: [], documentIds: [], capturedAt: new Date(now - 30 * DAY).toISOString() },
      opportunityId: codegen!.id,
      thesisId: thesis!.id,
      isDemo: true,
      createdAt: new Date(now - 30 * DAY),
    })
    .returning();
  await d.insert(s.forecastEvents).values([
    { forecastId: fc!.id, kind: "note", status: "pending", reason: "created", createdAt: new Date(now - 30 * DAY) },
    { forecastId: fc!.id, kind: "revision", probability: 0.45, status: "pending", reason: "Demo: draft guidance released", createdAt: new Date(now - 20 * DAY) },
  ]);

  await d.insert(s.alertEvents).values([
    {
      dedupeKey: "demo:codegen:guidance",
      category: "procurement_change",
      title: "Demo: draft guidance accepts tool-qualified generated code",
      whatHappened: "Demo: a fictional certification body published draft guidance.",
      whyItMatters: "Removes the main adoption blocker named in your demo thesis.",
      whatIsNew: "First regulator-level acceptance, even in draft.",
      independentOrigins: 1,
      caveat: "Draft only; comment period open.",
      scores: { urgency: 0.7, novelty: 0.9, impact: 0.8, evidence: 0.75, relevance: 0.9 },
      opportunityId: codegen!.id,
      thesisId: thesis!.id,
      isDemo: true,
    },
    {
      dedupeKey: "demo:video:launch",
      category: "cost_threshold",
      title: "Demo: video inference price announcement repeated by 10 outlets",
      whatHappened: "Demo: one vendor announcement, syndicated.",
      whyItMatters: "Would cross the cost threshold if real.",
      whatIsNew: "A list price, not a measured deployment.",
      independentOrigins: 1,
      caveat: "One origin; held below threshold.",
      scores: { urgency: 0.9, novelty: 0.6, impact: 0.6, evidence: 0.25, relevance: 0.5 },
      isDemo: true,
    },
  ]);

  await d.insert(s.retroCases).values({
    slug: "demo-retro-case",
    title: "Demo case: a technology that took 8 years longer than expected",
    mode: "historical_reconstruction",
    outcomeDefinition: "Demo: first paying deployment over 1,000 units.",
    cutoffs: ["2016-01-01", "2019-01-01", "2022-01-01"],
    contaminationRisk: "Reconstruction uses a language model that may know the outcome. Treat as potentially contaminated.",
    findings: [
      { cutoff: "2016-01-01", evidence: "Demo: lab results only", conclusion: "Demo: reasonable observer — too early" },
      { cutoff: "2019-01-01", evidence: "Demo: first pilots, high attention", conclusion: "Demo: overestimated; attention outran adoption" },
    ],
    missClass: "timing_error",
    status: "draft",
    isDemo: true,
  });

  await d.insert(s.methodologyChanges).values({
    title: "Demo proposal: down-weight syndicated launch coverage in attention",
    rationale: "Demo: attention spiked on one press release in two cases.",
    status: "proposed",
    isDemo: true,
    evaluation: { heldOutPeriods: ["demo-2024H1"], sectors: 3, result: "not yet evaluated" },
  });
}

export async function removeDemo(d: DB) {
  // Append-only tables refuse DELETE by design. The database makes one exception: demo rows,
  // inside a transaction that sets vcintel.demo_purge (see migration 0002). Live rows are untouched.
  await d.transaction(async (tx) => {
    await tx.execute(sql`set local vcintel.demo_purge = 'on'`);
    const demoOpps = (await tx.select({ id: s.opportunities.id }).from(s.opportunities).where(eq(s.opportunities.isDemo, true))).map((r) => r.id);
    const demoTheses = (await tx.select({ id: s.theses.id }).from(s.theses).where(eq(s.theses.isDemo, true))).map((r) => r.id);
    const demoForecasts = (await tx.select({ id: s.forecasts.id }).from(s.forecasts).where(eq(s.forecasts.isDemo, true))).map((r) => r.id);
    await tx.execute(sql`delete from notification_feedback where alert_event_id in (select id from alert_events where is_demo)`);
    await tx.execute(sql`delete from notifications where alert_event_id in (select id from alert_events where is_demo)`);
    await tx.delete(s.alertEvents).where(eq(s.alertEvents.isDemo, true));
    if (demoForecasts.length) await tx.delete(s.forecastEvents).where(inArray(s.forecastEvents.forecastId, demoForecasts));
    await tx.delete(s.forecasts).where(eq(s.forecasts.isDemo, true));
    if (demoTheses.length) await tx.delete(s.thesisEvents).where(inArray(s.thesisEvents.thesisId, demoTheses));
    await tx.delete(s.theses).where(eq(s.theses.isDemo, true));
    await tx.delete(s.scoreSnapshots).where(eq(s.scoreSnapshots.isDemo, true));
    await tx.delete(s.companyConcepts).where(eq(s.companyConcepts.isDemo, true));
    if (demoOpps.length) {
      await tx.delete(s.opportunityEvidence).where(inArray(s.opportunityEvidence.opportunityId, demoOpps));
      await tx.delete(s.opportunityDocuments).where(inArray(s.opportunityDocuments.opportunityId, demoOpps));
      await tx.delete(s.opportunityEntities).where(inArray(s.opportunityEntities.opportunityId, demoOpps));
    }
    await tx.delete(s.opportunities).where(eq(s.opportunities.isDemo, true));
    await tx.delete(s.edges).where(eq(s.edges.isDemo, true));
    await tx.delete(s.entities).where(eq(s.entities.isDemo, true));
    await tx.delete(s.claims).where(eq(s.claims.isDemo, true));
    await tx.execute(sql`delete from document_versions where document_id in (select id from documents where is_demo)`);
    await tx.execute(sql`create temp table demo_origins on commit drop as select distinct origin_id from documents where is_demo and origin_id is not null`);
    await tx.execute(sql`delete from entity_mentions where document_id in (select id from documents where is_demo)`);
    await tx.delete(s.documents).where(eq(s.documents.isDemo, true));
    await tx.execute(sql`delete from origins where id in (select origin_id from demo_origins) and not exists (select 1 from documents where documents.origin_id = origins.id)`);
    await tx.delete(s.retroCases).where(eq(s.retroCases.isDemo, true));
    await tx.delete(s.methodologyChanges).where(eq(s.methodologyChanges.isDemo, true));
    await tx.execute(sql`delete from themes where slug like 'demo-%'`);
  });
}

if (process.argv[1]?.endsWith("demo.ts")) {
  const d = db();
  const remove = process.argv.includes("--remove");
  (remove ? removeDemo(d) : seedDemo(d))
    .then(() => console.log(remove ? "demo data removed" : "demo data seeded (all records flagged DEMO)"))
    .finally(() => d.$client.end());
}
