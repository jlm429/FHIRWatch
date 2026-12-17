import {
  presetIds,
  evaluationSchema,
  querySchema,
  type Query,
} from "@fhirwatch/domain";
import { z } from "zod";

export const maxStreamBytes = 4 * 1024 * 1024;
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const dataset = z.object({
  revision: z.string().min(1),
  asOf: z.iso.date(),
  historyStart: z.iso.date(),
  patients: z.int().positive().max(20000),
  digest,
});
export { presetIds };
export const provenanceSchema = z
  .strictObject({
    kind: z.enum(["builder", "preset", "simulation", "gemma"]),
    templateId: z.enum(["roster", ...presetIds]),
    revision: z.literal(1),
    edited: z.boolean(),
  })
  .refine((p) => p.kind !== "gemma" || p.templateId !== "roster")
  .refine(
    (p) =>
      p.kind !== "simulation" ||
      p.templateId === "recall" ||
      p.templateId === "outbreak",
  );
export type Provenance = z.infer<typeof provenanceSchema>;
export const envelope = z.strictObject({
  query: z.unknown(),
  provenance: provenanceSchema,
});
export const catalogSchema = z.object({
  ready: z.literal(true),
  gemmaEnabled: z.boolean().optional(),
  dataset,
  terminologyDigest: digest,
  presets: z.array(
    z.object({
      id: z.enum(presetIds),
      label: z.string().min(1).max(160),
      revision: z.literal(1),
      query: z.unknown(),
    }),
  ),
});
export type Catalog = Pick<
  z.infer<typeof catalogSchema>,
  "dataset" | "terminologyDigest"
> & {
  gap: boolean;
  gemmaEnabled?: boolean;
  presets: {
    id: (typeof presetIds)[number];
    label: string;
    revision: 1;
    query: Query;
  }[];
};

export const resourceTypes = [
  "Patient",
  "Condition",
  "Observation",
  "Medication",
  "MedicationRequest",
  "Immunization",
] as const;
const trace = z
  .array(
    z.strictObject({
      resource: z.enum(resourceTypes),
      pages: z.int().positive().max(300),
      records: z.int().nonnegative().max(20000),
    }),
  )
  .max(resourceTypes.length);
export type Trace = z.infer<typeof trace>[number];
const progress = z.strictObject({
  runId: z.string().min(1),
  stage: z.enum(["preflight", "search", "evaluate"]),
  pages: z.int().nonnegative().max(300),
  trace,
});
export type Progress = z.infer<typeof progress>;
const identity = z.strictObject({
  runId: z.string().min(1),
  queryDigest: digest,
  datasetDigest: digest,
  terminologyDigest: digest,
  provenance: provenanceSchema.optional(),
  engine: z.string().min(1),
  trace,
  elapsedMs: z.int().nonnegative(),
});
export type Result = z.infer<typeof evaluationSchema> & {
  query: Query;
} & z.infer<typeof identity>;

export function frames({ dataset, gap }: Catalog) {
  const query = querySchema(dataset.asOf, dataset.historyStart, gap);
  return z.discriminatedUnion("type", [
    progress.extend({ type: z.literal("progress") }),
    progress.extend({
      type: z.literal("failure"),
      code: z.literal("INCOMPLETE"),
      retryable: z.literal(true),
    }),
    z.strictObject({
      type: z.literal("success"),
      runId: z.string().min(1),
      result: z.strictObject({
        ...evaluationSchema.shape,
        ...identity.shape,
        query,
      }),
    }),
  ]);
}
