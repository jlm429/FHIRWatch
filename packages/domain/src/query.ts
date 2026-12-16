import { z } from "zod";

const base = { version: z.literal(1), asOf: z.iso.date() };
const everyone = z.strictObject({ everyone: z.literal(true) });
const roster = z.strictObject({
  ...base,
  population: everyone,
  criteria: everyone,
  groupBy: z.literal("none"),
});

const diabetes = z.strictObject({
  kind: z.literal("condition"),
  set: z.literal("diabetes.v1"),
});
const observation = z.strictObject({
  kind: z.literal("observation"),
  set: z.literal("hba1c.v1"),
  months: z.int().min(1).max(120),
  expect: z.literal("noRecord"),
});
const gap = z.strictObject({
  ...base,
  population: z.strictObject({ all: z.tuple([diabetes]) }),
  criteria: z.strictObject({ all: z.tuple([observation]) }),
  groupBy: z.enum(["none", "ageBand"]),
});
export type Query = z.infer<typeof roster> | z.infer<typeof gap>;

export function rosterQuery(asOf: string): z.infer<typeof roster> {
  return {
    version: 1,
    asOf,
    population: { everyone: true },
    criteria: { everyone: true },
    groupBy: "none",
  };
}

export function gapQuery(asOf: string, months: number): z.infer<typeof gap> {
  return {
    version: 1,
    asOf,
    population: { all: [{ kind: "condition", set: "diabetes.v1" }] },
    criteria: {
      all: [
        { kind: "observation", set: "hba1c.v1", months, expect: "noRecord" },
      ],
    },
    groupBy: "ageBand",
  };
}

// Subtract from midnight after the snapshot, clamping to the target month's
// last day instead of letting Date overflow into the following month.
export function intervalFor(asOf: string, months: number) {
  const end = new Date(asOf);
  end.setUTCDate(end.getUTCDate() + 1);
  const start = new Date(end);
  start.setUTCMonth(end.getUTCMonth() - months + 1, 0);
  start.setUTCDate(Math.min(start.getUTCDate(), end.getUTCDate()));
  return {
    start: start.toISOString().slice(0, 10),
    endExclusive: end.toISOString().slice(0, 10),
  };
}

export function querySchema(
  asOf: string,
  historyStart: string,
  allowGap: boolean,
) {
  // Choose the strict shape before validation so field paths survive errors.
  // Fixed tuples bound depth and leaf count without recursive parsing.
  return z.transform((input, ctx) => {
    const criteria =
      input &&
      typeof input === "object" &&
      "criteria" in input &&
      input.criteria;
    const shape =
      criteria && typeof criteria === "object" && "all" in criteria
        ? gap
        : roster;
    const parsed = shape.safeParse(input);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) ctx.addIssue({ ...issue });
      return z.NEVER;
    }
    const query = parsed.data;
    if (query.asOf !== asOf) {
      ctx.addIssue({
        code: "custom",
        path: ["asOf"],
        message: "Use the current snapshot date.",
      });
      return z.NEVER;
    }
    if ("all" in query.criteria) {
      if (!allowGap) {
        ctx.addIssue({
          code: "custom",
          path: ["criteria"],
          message: "This dataset supports the roster only.",
        });
      } else if (
        intervalFor(asOf, query.criteria.all[0].months).start < historyStart
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["criteria", "all", 0, "months"],
          message: "Lookback exceeds the available history.",
        });
      }
    }
    return query;
  });
}
