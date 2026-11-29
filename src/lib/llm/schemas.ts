/** Typed outputs for model stages. Model output is untrusted until it parses against these. */
import { z } from "zod";

export const TriageResult = z.object({
  relevant: z.boolean(),
  themes: z.array(z.string()).max(5),
  reason: z.string().max(400),
});
export type TriageResult = z.infer<typeof TriageResult>;

export const ExtractedClaim = z.object({
  text: z.string().max(600),
  quote: z.string().max(800).describe("Exact span copied from the document that supports the claim"),
  label: z.enum(["observed_fact", "source_claim", "interpretation", "forecast"]),
  metric: z
    .object({
      name: z.string(),
      value: z.number(),
      unit: z.string().optional(),
      baseline: z.string().optional(),
      conditions: z.string().optional(),
      kind: z.enum(["measured", "estimated", "forecast"]),
    })
    .nullable(),
  comparability: z
    .object({
      benchmarkCompatible: z.enum(["yes", "no", "unclear"]),
      baselineQuality: z.enum(["strong", "weak", "unclear"]),
      independentReplication: z.enum(["yes", "no", "unclear"]),
      computeNoted: z.string().optional(),
    })
    .nullable(),
});

export const ExtractionResult = z.object({
  claims: z.array(ExtractedClaim).max(12),
  entities: z
    .array(z.object({ name: z.string(), kind: z.enum(["person", "lab", "company", "organization"]), affiliation: z.string().optional() }))
    .max(30),
});
export type ExtractionResult = z.infer<typeof ExtractionResult>;
