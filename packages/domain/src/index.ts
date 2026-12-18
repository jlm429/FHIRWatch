import { z } from "zod";

// Only model the R4 fields needed for the readiness probe.
const resource = z.object({
  type: z.string(),
  interaction: z.array(z.object({ code: z.string() })).default([]),
});

const capability = z.object({
  resourceType: z.literal("CapabilityStatement"),
  fhirVersion: z.literal("4.0.1"),
  format: z.array(z.string()).optional(),
  rest: z.array(
    z.object({
      mode: z.enum(["client", "server"]),
      resource: z.array(resource).default([]),
    }),
  ),
});

export function supportsHospital(
  metadata: unknown,
  required?: readonly string[],
): boolean {
  const result = capability.safeParse(metadata);
  if (!result.success) return false;
  if (
    required &&
    !result.data.format?.some((f) =>
      ["json", "application/fhir+json"].includes(f),
    )
  )
    return false;
  return result.data.rest.some(
    (rest) =>
      rest.mode === "server" &&
      (required ?? ["Patient"]).every((typeName) =>
        rest.resource.some(
          ({ type, interaction }) =>
            type === typeName &&
            interaction.some(({ code }) => code === "search-type"),
        ),
      ),
  );
}
export {
  gapQuery,
  intervalFor,
  isGapQuery,
  querySchema,
  rosterQuery,
  type Query,
  type Leaf,
  type Expression,
  type Group,
} from "./query";
export { evaluate, evaluationSchema, type Evaluation } from "./evaluate";
export { compileDraft, draftIntent, expandShorthand, presetIds } from "./draft";
