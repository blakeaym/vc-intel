/**
 * Core schema.
 *
 * Design rules (enforced here and by triggers in migrations/0001_integrity.sql):
 * - Every record that can feed a conclusion carries provenance and timestamps.
 * - Three clocks for source items: published_at (source says), event_at (when the thing happened),
 *   first_seen_at (when *we* discovered it). Backtests cut off on first_seen_at / created_at only.
 * - Forecasts, forecast events, thesis conviction events, score snapshots and the usage ledger are
 *   append-only. Revisions are new rows; the database rejects UPDATE/DELETE on them.
 * - Demo and generated records are flagged and never silently mixed with live records.
 * - owner_id exists on user-owned rows so a collaborator can be added later without a migration.
 */
import {
  pgTable,
  uuid,
  text,
  timestamp,
  jsonb,
  boolean,
  integer,
  doublePrecision,
  numeric,
  pgEnum,
  index,
  uniqueIndex,
  primaryKey,
} from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => ts("created_at").notNull().defaultNow();

// ---------- Users and auth ----------

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  displayName: text("display_name").notNull(),
  timezone: text("timezone").notNull().default("America/New_York"),
  lastVisitAt: ts("last_visit_at"),
  createdAt: createdAt(),
});

export const passkeys = pgTable("passkeys", {
  id: text("id").primaryKey(), // credential id (base64url)
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  publicKey: text("public_key").notNull(), // base64url
  counter: integer("counter").notNull().default(0),
  transports: jsonb("transports").$type<string[]>(),
  label: text("label"),
  createdAt: createdAt(),
  lastUsedAt: ts("last_used_at"),
});

export const sessions = pgTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
  expiresAt: ts("expires_at").notNull(),
  revokedAt: ts("revoked_at"),
});

export const authChallenges = pgTable("auth_challenges", {
  id: uuid("id").primaryKey().defaultRandom(),
  challenge: text("challenge").notNull(),
  purpose: text("purpose").notNull(), // "register" | "login"
  expiresAt: ts("expires_at").notNull(),
  createdAt: createdAt(),
});

// ---------- Methodology / reproducibility ----------

export const pipelineVersions = pgTable(
  "pipeline_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    stage: text("stage").notNull(), // ingest | triage | extract | analyze | score | alert
    name: text("name").notNull(),
    provider: text("provider"), // anthropic | offline | heuristic
    model: text("model"),
    promptHash: text("prompt_hash"),
    config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
    status: text("status").notNull().default("active"), // proposed | active | retired
    approvedAt: ts("approved_at"),
    notes: text("notes"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("pipeline_versions_stage_name").on(t.stage, t.name)],
);

// ---------- Sources and documents ----------

export const sources = pgTable("sources", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull().unique(), // arxiv | openalex | github | demo
  name: text("name").notNull(),
  kind: text("kind").notNull(), // preprint | scholarly_metadata | code | news | demo
  termsUrl: text("terms_url"),
  accessNotes: text("access_notes"),
  minIntervalMs: integer("min_interval_ms").notNull().default(1000),
  enabled: boolean("enabled").notNull().default(false),
  isDemo: boolean("is_demo").notNull().default(false),
  lastSuccessAt: ts("last_success_at"),
  lastErrorAt: ts("last_error_at"),
  lastError: text("last_error"),
  cursor: jsonb("cursor").$type<Record<string, unknown>>(), // checkpoint for resumable backfills
  createdAt: createdAt(),
});

/** An "origin" groups documents that are not independent (syndicated press, versions of one result). */
export const origins = pgTable("origins", {
  id: uuid("id").primaryKey().defaultRandom(),
  kind: text("kind").notNull(), // single | syndication | same_result | same_identifier
  label: text("label"),
  createdAt: createdAt(),
});

export const extractionStatus = pgEnum("extraction_status", [
  "pending",
  "skipped_triage",
  "extracted",
  "failed",
  "awaiting_model", // model calls disabled (no key, kill switch or budget)
]);

export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceId: uuid("source_id").notNull().references(() => sources.id),
    externalIds: jsonb("external_ids").$type<Record<string, string>>().notNull().default({}),
    canonicalUrl: text("canonical_url").notNull(),
    docType: text("doc_type").notNull(), // preprint | paper | repo | release | article | press_release
    title: text("title").notNull(),
    authors: jsonb("authors").$type<{ name: string; affiliation?: string; externalId?: string }[]>().notNull().default([]),
    organization: text("organization"),
    publishedAt: ts("published_at"),
    eventAt: ts("event_at"),
    firstSeenAt: ts("first_seen_at").notNull().defaultNow(),
    retrievedAt: ts("retrieved_at").notNull().defaultNow(),
    contentHash: text("content_hash").notNull(),
    excerpt: text("excerpt"), // permitted excerpt only (e.g. abstract); rendered as plain text
    rights: jsonb("rights").$type<{ license?: string; access: "open" | "metadata_only" | "restricted"; notes?: string }>().notNull(),
    extractionStatus: extractionStatus("extraction_status").notNull().default("pending"),
    originId: uuid("origin_id").references(() => origins.id),
    retractedAt: ts("retracted_at"),
    retractionNote: text("retraction_note"),
    deletedAtSourceAt: ts("deleted_at_source_at"),
    isDemo: boolean("is_demo").notNull().default(false),
    ingestPipelineVersionId: uuid("ingest_pipeline_version_id").references(() => pipelineVersions.id),
  },
  (t) => [
    index("documents_first_seen").on(t.firstSeenAt),
    index("documents_origin").on(t.originId),
    index("documents_hash").on(t.contentHash),
    uniqueIndex("documents_source_url").on(t.sourceId, t.canonicalUrl),
  ],
);

export const documentVersions = pgTable(
  "document_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id").notNull().references(() => documents.id, { onDelete: "cascade" }),
    versionLabel: text("version_label"), // e.g. arXiv v2
    contentHash: text("content_hash").notNull(),
    title: text("title").notNull(),
    excerpt: text("excerpt"),
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    retrievedAt: ts("retrieved_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("document_versions_doc_hash").on(t.documentId, t.contentHash)],
);

// ---------- Evidence ----------

export const claimLabel = pgEnum("claim_label", [
  "observed_fact",
  "source_claim",
  "interpretation",
  "forecast",
  "user_judgment",
]);

export const claims = pgTable(
  "claims",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id").references(() => documents.id),
    text: text("text").notNull(),
    quote: text("quote"), // exact supporting excerpt from the document, when available
    label: claimLabel("label").notNull(),
    metric: jsonb("metric").$type<{
      name: string;
      value: number;
      unit?: string;
      baseline?: string;
      conditions?: string;
      kind: "measured" | "estimated" | "forecast";
    }>(),
    pipelineVersionId: uuid("pipeline_version_id").references(() => pipelineVersions.id),
    authorUserId: uuid("author_user_id").references(() => users.id), // for user_judgment
    isDemo: boolean("is_demo").notNull().default(false),
    supersededBy: uuid("superseded_by"),
    createdAt: createdAt(),
  },
  (t) => [index("claims_document").on(t.documentId), index("claims_created").on(t.createdAt)],
);

// ---------- Entities and typed relationships ----------

export const entities = pgTable(
  "entities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind").notNull(), // person | lab | company | organization | investor
    name: text("name").notNull(),
    aliases: jsonb("aliases").$type<string[]>().notNull().default([]),
    externalIds: jsonb("external_ids").$type<Record<string, string>>().notNull().default({}),
    summary: text("summary"),
    whyAttention: text("why_attention"),
    profile: jsonb("profile").$type<Record<string, unknown>>().notNull().default({}),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("entities_kind_name").on(t.kind, t.name)],
);

export const entityMentions = pgTable(
  "entity_mentions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    entityId: uuid("entity_id").notNull().references(() => entities.id),
    documentId: uuid("document_id").notNull().references(() => documents.id),
    surfaceForm: text("surface_form").notNull(),
    matchConfidence: doublePrecision("match_confidence").notNull(), // identity-resolution confidence 0..1
    matchMethod: text("match_method").notNull(), // external_id | name+affiliation | name_only | manual
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("entity_mentions_unique").on(t.entityId, t.documentId, t.surfaceForm)],
);

/** Every edge has a relationship type and provenance. "Same topic" is not "coauthored". */
export const edges = pgTable(
  "edges",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    srcEntityId: uuid("src_entity_id").notNull().references(() => entities.id),
    dstEntityId: uuid("dst_entity_id").notNull().references(() => entities.id),
    relType: text("rel_type").notNull(), // coauthored | affiliated_with | founded | maintains | employed_by | invested_in | works_on_topic
    provenanceDocumentId: uuid("provenance_document_id").references(() => documents.id),
    provenanceClaimId: uuid("provenance_claim_id").references(() => claims.id),
    provenanceNote: text("provenance_note"),
    validFrom: ts("valid_from"),
    validTo: ts("valid_to"),
    confidence: doublePrecision("confidence").notNull(),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("edges_src").on(t.srcEntityId), index("edges_dst").on(t.dstEntityId)],
);

// ---------- Sector → Theme → Opportunity ----------

export const sectors = pgTable("sectors", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  color: text("color").notNull(), // CSS token name
  sortOrder: integer("sort_order").notNull().default(0),
});

export const themes = pgTable("themes", {
  id: uuid("id").primaryKey().defaultRandom(),
  sectorId: uuid("sector_id").notNull().references(() => sectors.id),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
});

export type ReasoningChain = {
  observedChange: string;
  enabledCapability: string;
  customerValue: string;
  adoptionConditions: string;
  possibleCompanies: string;
  wouldSupport: string;
  wouldRefute: string;
};

export type DossierSections = Partial<{
  whatItIs: string;
  whatChanged: string;
  whyNow: string;
  technicalProgress: string;
  economicDrivers: string;
  customerProblem: string;
  marketStructure: string;
  bottlenecks: string;
  dependencies: string;
  competingApproaches: string;
  unknowns: string;
  nextMilestones: string;
  coverageLimitations: string;
}>;

export const opportunities = pgTable("opportunities", {
  id: uuid("id").primaryKey().defaultRandom(),
  themeId: uuid("theme_id").notNull().references(() => themes.id),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  summary: text("summary").notNull(),
  patterns: jsonb("patterns").$type<string[]>().notNull().default([]), // cost_threshold | bottleneck_shift | convergence ...
  chain: jsonb("chain").$type<ReasoningChain>(),
  dossier: jsonb("dossier").$type<DossierSections>().notNull().default({}),
  status: text("status").notNull().default("tracking"), // candidate | tracking | archived
  isDemo: boolean("is_demo").notNull().default(false),
  lastSubstantiveUpdateAt: ts("last_substantive_update_at"),
  createdAt: createdAt(),
});

export const opportunityEvidence = pgTable(
  "opportunity_evidence",
  {
    opportunityId: uuid("opportunity_id").notNull().references(() => opportunities.id),
    claimId: uuid("claim_id").notNull().references(() => claims.id),
    stance: text("stance").notNull(), // supports | contradicts | context
    note: text("note"),
    addedAt: ts("added_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.opportunityId, t.claimId] })],
);

/** Candidate documents linked to an opportunity before claims are extracted. */
export const opportunityDocuments = pgTable(
  "opportunity_documents",
  {
    opportunityId: uuid("opportunity_id").notNull().references(() => opportunities.id),
    documentId: uuid("document_id").notNull().references(() => documents.id),
    method: text("method").notNull(), // keyword_query | manual | model
    score: doublePrecision("score"),
    addedAt: ts("added_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.opportunityId, t.documentId] })],
);

export const opportunityEntities = pgTable(
  "opportunity_entities",
  {
    opportunityId: uuid("opportunity_id").notNull().references(() => opportunities.id),
    entityId: uuid("entity_id").notNull().references(() => entities.id),
    role: text("role").notNull(), // researcher | company | lab | customer
    provenanceDocumentId: uuid("provenance_document_id").references(() => documents.id),
    note: text("note"),
    addedAt: ts("added_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.opportunityId, t.entityId, t.role] })],
);

/** Append-only. One row per dimension per computation; inputs and methodology are explicit. */
export const scoreSnapshots = pgTable(
  "score_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    opportunityId: uuid("opportunity_id").notNull().references(() => opportunities.id),
    dimension: text("dimension").notNull(),
    value: doublePrecision("value"), // 0..1, null = not enough evidence
    inputs: jsonb("inputs").$type<Record<string, unknown>>().notNull(),
    methodologyVersionId: uuid("methodology_version_id").references(() => pipelineVersions.id),
    isDemo: boolean("is_demo").notNull().default(false),
    computedAt: ts("computed_at").notNull().defaultNow(),
  },
  (t) => [index("score_snapshots_opp_dim").on(t.opportunityId, t.dimension, t.computedAt)],
);

/** Generated company concepts. Kept apart from real companies (entities). */
export const companyConcepts = pgTable("company_concepts", {
  id: uuid("id").primaryKey().defaultRandom(),
  opportunityId: uuid("opportunity_id").references(() => opportunities.id),
  name: text("name").notNull(),
  body: jsonb("body")
    .$type<{
      customer: string;
      problem: string;
      product: string;
      whyNow: string;
      enablingEvidence: string;
      alternatives: string;
      missingConditions: string;
      businessModel: string;
      competition: string;
      defensibility: string;
      capitalIntensity: string;
      firstExperiment: string;
      failureModes: string;
    }>()
    .notNull(),
  pipelineVersionId: uuid("pipeline_version_id").references(() => pipelineVersions.id),
  isDemo: boolean("is_demo").notNull().default(false),
  createdAt: createdAt(),
});

// ---------- Theses, forecasts, notes, watchlist ----------

export const theses = pgTable("theses", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: uuid("owner_id").references(() => users.id),
  title: text("title").notNull(),
  statement: text("statement").notNull(),
  assumptions: jsonb("assumptions").$type<string[]>().notNull().default([]),
  dependencies: jsonb("dependencies").$type<string[]>().notNull().default([]),
  milestones: jsonb("milestones").$type<{ text: string; due?: string; status: "open" | "met" | "missed" }[]>().notNull().default([]),
  openQuestions: jsonb("open_questions").$type<string[]>().notNull().default([]),
  opportunityId: uuid("opportunity_id").references(() => opportunities.id),
  isDemo: boolean("is_demo").notNull().default(false),
  createdAt: createdAt(),
});

/** Append-only history of conviction changes. */
export const thesisEvents = pgTable("thesis_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  thesisId: uuid("thesis_id").notNull().references(() => theses.id),
  conviction: text("conviction").notNull(), // low | medium | high | abandoned
  reason: text("reason").notNull(),
  evidenceClaimIds: jsonb("evidence_claim_ids").$type<string[]>().notNull().default([]),
  createdAt: createdAt(),
});

/** Immutable forecast ledger. Revisions and resolutions are forecast_events. */
export const forecasts = pgTable("forecasts", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: uuid("owner_id").references(() => users.id),
  author: text("author").notNull(), // user | system
  text: text("text").notNull(),
  resolutionCriteria: text("resolution_criteria").notNull(),
  horizonAt: ts("horizon_at").notNull(),
  probability: doublePrecision("probability"), // only when meaningfully specified
  evidenceSnapshot: jsonb("evidence_snapshot").$type<{ claimIds: string[]; documentIds: string[]; capturedAt: string }>().notNull(),
  pipelineVersionId: uuid("pipeline_version_id").references(() => pipelineVersions.id),
  opportunityId: uuid("opportunity_id").references(() => opportunities.id),
  thesisId: uuid("thesis_id").references(() => theses.id),
  isDemo: boolean("is_demo").notNull().default(false),
  createdAt: createdAt(),
});

export const forecastEvents = pgTable("forecast_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  forecastId: uuid("forecast_id").notNull().references(() => forecasts.id),
  kind: text("kind").notNull(), // revision | resolution | note
  probability: doublePrecision("probability"),
  status: text("status"), // pending | resolved_yes | resolved_no | ambiguous | not_publicly_observable
  reason: text("reason").notNull(),
  evidenceDocumentIds: jsonb("evidence_document_ids").$type<string[]>().notNull().default([]),
  createdAt: createdAt(),
});

export const notes = pgTable("notes", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: uuid("owner_id").references(() => users.id),
  targetType: text("target_type").notNull(), // opportunity | entity | thesis | document
  targetId: uuid("target_id").notNull(),
  body: text("body").notNull(),
  createdAt: createdAt(),
});

export const watchlist = pgTable(
  "watchlist",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id").references(() => users.id),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    sensitivity: text("sensitivity").notNull().default("normal"), // low | normal | high
    mutedUntil: ts("muted_until"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("watchlist_unique").on(t.ownerId, t.targetType, t.targetId)],
);

// ---------- Alerts and notifications (detection is separate from delivery) ----------

export const alertEvents = pgTable(
  "alert_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dedupeKey: text("dedupe_key").notNull().unique(), // one event per underlying development
    category: text("category").notNull(), // technical_milestone | replication | cost_threshold | deployment | bottleneck | formation | contrary_evidence
    title: text("title").notNull(),
    whatHappened: text("what_happened").notNull(),
    whyItMatters: text("why_it_matters").notNull(),
    whatIsNew: text("what_is_new").notNull(),
    independentOrigins: integer("independent_origins").notNull().default(1),
    caveat: text("caveat"),
    scores: jsonb("scores").$type<{ urgency: number; novelty: number; impact: number; evidence: number; relevance: number }>().notNull(),
    opportunityId: uuid("opportunity_id").references(() => opportunities.id),
    thesisId: uuid("thesis_id").references(() => theses.id),
    documentIds: jsonb("document_ids").$type<string[]>().notNull().default([]),
    revision: integer("revision").notNull().default(1),
    status: text("status").notNull().default("open"), // open | corrected | retracted
    isDemo: boolean("is_demo").notNull().default(false),
    detectedAt: ts("detected_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
);

export const notificationSettings = pgTable("notification_settings", {
  ownerId: uuid("owner_id").primaryKey().references(() => users.id),
  channel: text("channel").notNull().default("none"), // none | pushover | webpush | email
  enabled: boolean("enabled").notNull().default(false), // real delivery off until approved
  quietStart: text("quiet_start").notNull().default("22:00"),
  quietEnd: text("quiet_end").notNull().default("07:00"),
  dailyBudget: integer("daily_budget").notNull().default(2),
  threshold: doublePrecision("threshold").notNull().default(0.7),
  digestTime: text("digest_time").notNull().default("07:30"),
  weeklyDay: integer("weekly_day").notNull().default(0),
});

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    alertEventId: uuid("alert_event_id").references(() => alertEvents.id),
    alertRevision: integer("alert_revision").notNull().default(1),
    kind: text("kind").notNull(), // immediate | digest | weekly | test
    channel: text("channel").notNull(),
    status: text("status").notNull().default("queued"), // queued | held_quiet_hours | over_budget | test_logged | sent | failed | dead
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    reason: text("reason"), // why you received it / why it was held
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    createdAt: createdAt(),
    sentAt: ts("sent_at"),
  },
  (t) => [uniqueIndex("notifications_once_per_revision").on(t.alertEventId, t.alertRevision, t.kind)],
);

export const notificationFeedback = pgTable("notification_feedback", {
  id: uuid("id").primaryKey().defaultRandom(),
  alertEventId: uuid("alert_event_id").notNull().references(() => alertEvents.id),
  verdict: text("verdict").notNull(), // useful | already_knew | too_noisy | wrong | follow_up
  comment: text("comment"),
  createdAt: createdAt(),
});

// ---------- Operations: jobs, usage, research queue ----------

export const researchJobs = pgTable("research_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  kind: text("kind").notNull(), // ingest | backfill | extract | deep_research | retro_replay
  scope: jsonb("scope").$type<Record<string, unknown>>().notNull(),
  maxDocuments: integer("max_documents").notNull(),
  budgetUsd: numeric("budget_usd", { precision: 10, scale: 4 }).notNull(),
  timeLimitSec: integer("time_limit_sec").notNull(),
  completionCriteria: text("completion_criteria"),
  status: text("status").notNull().default("queued"), // queued | running | succeeded | failed | cancelled | needs_approval
  idempotencyKey: text("idempotency_key").unique(),
  progress: jsonb("progress").$type<{ processed: number; inserted: number; duplicates: number; errors: number; note?: string }>().notNull().default({ processed: 0, inserted: 0, duplicates: 0, errors: 0 }),
  spentUsd: numeric("spent_usd", { precision: 10, scale: 4 }).notNull().default("0"),
  cancelRequested: boolean("cancel_requested").notNull().default(false),
  error: text("error"),
  createdAt: createdAt(),
  startedAt: ts("started_at"),
  finishedAt: ts("finished_at"),
});

/** Append-only usage and cost ledger. Spend caps are computed from this table. */
export const usageLedger = pgTable("usage_ledger", {
  id: uuid("id").primaryKey().defaultRandom(),
  provider: text("provider").notNull(),
  model: text("model"),
  operation: text("operation").notNull(),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  costUsd: numeric("cost_usd", { precision: 10, scale: 6 }).notNull(),
  jobId: uuid("job_id").references(() => researchJobs.id),
  createdAt: createdAt(),
});

// ---------- Retrospective laboratory ----------

export const retroCases = pgTable("retro_cases", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  mode: text("mode").notNull(), // historical_reconstruction | live_review
  outcomeDefinition: text("outcome_definition").notNull(),
  cutoffs: jsonb("cutoffs").$type<string[]>().notNull().default([]),
  contaminationRisk: text("contamination_risk").notNull(), // e.g. "LLM may know outcome"
  findings: jsonb("findings").$type<{ cutoff: string; evidence: string; conclusion: string }[]>().notNull().default([]),
  missClass: text("miss_class"),
  status: text("status").notNull().default("draft"),
  isDemo: boolean("is_demo").notNull().default(false),
  createdAt: createdAt(),
});

export const methodologyChanges = pgTable("methodology_changes", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  rationale: text("rationale").notNull(),
  fromVersionId: uuid("from_version_id").references(() => pipelineVersions.id),
  toVersionId: uuid("to_version_id").references(() => pipelineVersions.id),
  evaluation: jsonb("evaluation").$type<Record<string, unknown>>(),
  status: text("status").notNull().default("proposed"), // proposed | approved | rejected | rolled_back
  decidedAt: ts("decided_at"),
  isDemo: boolean("is_demo").notNull().default(false),
  createdAt: createdAt(),
});
