import { z } from "zod";

const ageBound = z.int().min(0).max(130).optional();
const months = z.int().min(1).max(120).optional();
const expect = z.enum(["recorded", "noRecord"]);
const diabetes = z.strictObject({
  kind: z.literal("condition"),
  set: z.literal("diabetes.v1"),
});
const observation = z.strictObject({
  kind: z.literal("observation"),
  set: z.literal("hba1c.v1"),
  months,
  expect,
});
const leaf = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("age"), min: ageBound, max: ageBound }),
  diabetes,
  observation,
  z.strictObject({
    kind: z.literal("medicationOrder"),
    set: z.literal("product.v1"),
    months,
  }),
  z.strictObject({
    kind: z.literal("immunization"),
    set: z.literal("vaccine.v1"),
    months,
    expect,
  }),
]);
export type Leaf = z.infer<typeof leaf>;
export type Group = { all: (Leaf | Group)[] } | { any: (Leaf | Group)[] };
export type Expression = { everyone: true } | Group;

const root = z.strictObject({
  version: z.literal(1),
  asOf: z.iso.date(),
  population: z.unknown(),
  criteria: z.unknown(),
  groupBy: z.enum(["none", "ageBand", "administrativeGender"]),
});
export type Query = Omit<z.infer<typeof root>, "population" | "criteria"> & {
  population: Expression;
  criteria: Expression;
};
const roster = z.strictObject({
  ...root.shape,
  population: z.strictObject({ everyone: z.literal(true) }),
  criteria: z.strictObject({ everyone: z.literal(true) }),
  groupBy: z.literal("none"),
});
const gap = z.strictObject({
  ...root.shape,
  population: z.strictObject({ all: z.tuple([diabetes]) }),
  criteria: z.strictObject({
    all: z.tuple([
      observation.extend({
        months: z.int().positive(),
        expect: z.literal("noRecord"),
      }),
    ]),
  }),
});
type GapQuery = z.infer<typeof gap>;
export function isGapQuery(query: Query): query is GapQuery {
  return gap.safeParse(query).success;
}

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

const everyone = z.strictObject({ everyone: z.literal(true) });
const list = z.array(z.unknown()).min(1).max(8);
const group = z.union([
  z.strictObject({ all: list }),
  z.strictObject({ any: list }),
]);
type Path = (string | number)[];

// Parse one level at a time so malformed input never enters a recursive Zod schema.
// Check the draft's limits before canonical sorting and duplicate elimination.
export function querySchema(
  asOf: string,
  historyStart: string,
  allowFilters: boolean,
) {
  return z.transform((input, ctx): Query => {
    const top = root.safeParse(input);
    if (!top.success) {
      for (const issue of top.error.issues) ctx.addIssue({ ...issue });
      return z.NEVER;
    }
    const query = top.data;
    function invalid(path: Path, message: string): never {
      ctx.addIssue({ code: "custom", path, message });
      return z.NEVER;
    }
    if (query.asOf !== asOf)
      return invalid(["asOf"], "Use the current snapshot date.");
    if (!allowFilters && !roster.safeParse(query).success)
      return invalid(["criteria"], "This dataset supports the roster only.");
    let count = 0;
    function readLeaf(value: unknown, path: Path): Leaf {
      if (++count > 8)
        return invalid(path, "Use at most eight rules across both sections.");
      const parsed = leaf.safeParse(value);
      if (!parsed.success) {
        for (const issue of parsed.error.issues)
          ctx.addIssue({ ...issue, path: [...path, ...issue.path] });
        return z.NEVER;
      }
      const item = parsed.data;
      if (
        path[0] === "population" &&
        item.kind !== "age" &&
        item.kind !== "condition"
      )
        return invalid(path, "Population rules allow age and condition only.");
      if (item.kind === "age") {
        if (item.min === undefined && item.max === undefined)
          return invalid(path, "Enter a minimum or maximum age.");
        if ((item.min ?? 0) > (item.max ?? 130))
          return invalid(
            [...path, "max"],
            "Maximum age must be at least the minimum.",
          );
      }
      if (
        "months" in item &&
        item.months !== undefined &&
        intervalFor(asOf, item.months).start < historyStart
      )
        return invalid(
          [...path, "months"],
          "Lookback exceeds the available history.",
        );
      return item;
    }
    function readGroup(input: unknown, path: Path, nested: boolean): Group {
      const parsed = group.safeParse(input);
      if (!parsed.success)
        return invalid(
          path,
          "Use one nonempty AND or OR group with at most eight rules.",
        );
      const data = parsed.data;
      const operator = "all" in data ? "all" : "any";
      const values = "all" in data ? data.all : data.any;
      const unique = new Map<string, Leaf | Group>();
      for (const [index, value] of values.entries()) {
        const location = [...path, operator, index];
        const child =
          !nested &&
          value &&
          typeof value === "object" &&
          ("all" in value || "any" in value)
            ? readGroup(value, location, true)
            : readLeaf(value, location);
        unique.set(JSON.stringify(child), child);
      }
      const children = [...unique.keys()].sort().map((key) => unique.get(key)!);
      return operator === "all" ? { all: children } : { any: children };
    }
    function read(name: "population" | "criteria"): Expression {
      const value = query[name];
      const all = everyone.safeParse(value);
      return all.success ? all.data : readGroup(value, [name], false);
    }
    return {
      ...query,
      population: read("population"),
      criteria: read("criteria"),
    };
  });
}
