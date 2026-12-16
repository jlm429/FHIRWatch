import { evaluationSchema, querySchema, type Query } from "@fhirwatch/domain";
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
export const catalogSchema = z.object({
  ready: z.literal(true),
  dataset,
  terminologyDigest: digest,
  presets: z.array(
    z.object({ id: z.string(), revision: z.int(), query: z.unknown() }),
  ),
});
export type Catalog = Pick<
  z.infer<typeof catalogSchema>,
  "dataset" | "terminologyDigest"
> & { gap: boolean };

const trace = z
  .array(
    z.strictObject({
      resource: z.enum(["Patient", "Condition", "Observation"]),
      pages: z.int().positive().max(300),
      records: z.int().nonnegative().max(20000),
    }),
  )
  .max(3);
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
