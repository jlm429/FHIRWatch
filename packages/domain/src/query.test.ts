import { describe, expect, test } from "vitest";
import catalog from "../../../tools/fixtures/catalog.json" with { type: "json" };
import { gapQuery, querySchema, rosterQuery } from "./index";

const asOf = "2026-01-01";
const schema = querySchema(asOf, "2024-01-01", true);

describe("M3 query vocabulary", () => {
  test("accepts only the explicit roster or the frozen gap preset with editable months", () => {
    const gap = gapQuery(asOf, 12);
    expect(gap).toEqual(
      catalog.presets.find((p) => p.id === "hba1cGap")?.query,
    );
    expect(schema.parse(gap)).toEqual(gap);
    expect(schema.parse({ ...gap, groupBy: "none" }).groupBy).toBe("none");
    expect(schema.parse(rosterQuery(asOf))).toEqual({
      version: 1,
      asOf,
      population: { everyone: true },
      criteria: { everyone: true },
      groupBy: "none",
    });
    expect(schema.safeParse(gapQuery(asOf, 24)).success).toBe(true);
    expect(querySchema(asOf, "2024-01-02", false).safeParse(gap).success).toBe(
      false,
    );
  });

  test("pins the date, version, shape and literal vocabulary at every level", () => {
    const query = gapQuery(asOf, 12);
    const leaf = query.criteria.all[0];
    for (const change of [
      { version: 2 },
      { asOf: "2026-02-02" },
      { raw: "path" },
      { population: { everyone: true } },
      { groupBy: "id" },
      { criteria: { all: [{ ...leaf, url: "http://untrusted.example" }] } },
      { criteria: { all: [{ ...leaf, expect: "recorded" }] } },
      { criteria: { all: [leaf, leaf] } },
      { criteria: { all: [{ all: [leaf] }] } },
      { population: { all: [{ kind: "condition", set: "unknown" }] } },
    ])
      expect(schema.safeParse({ ...query, ...change }).success).toBe(false);
    expect(
      querySchema("2026-02-29", "2024-01-01", true).safeParse(
        rosterQuery("2026-02-29"),
      ).success,
    ).toBe(false);
  });

  test("rejects nonpositive, fractional, overlong and uncovered lookbacks", () => {
    for (const months of [0, -1, 1.5, 25, 121]) {
      expect(schema.safeParse(gapQuery(asOf, months)).success).toBe(false);
    }
    const uncovered = schema.safeParse(gapQuery(asOf, 25));
    expect(uncovered.error?.issues[0]?.path).toEqual([
      "criteria",
      "all",
      0,
      "months",
    ]);
    expect(
      querySchema(asOf, "2000-01-01", true).safeParse(gapQuery(asOf, 121))
        .success,
    ).toBe(false);
  });
});

test("a huge integer cannot force out-of-range date arithmetic", () => {
  expect(
    schema.safeParse(gapQuery(asOf, Number.MAX_SAFE_INTEGER)).success,
  ).toBe(false);
});

test("invalid fields retain their paths so callers can correct them", () => {
  const badMonths = schema.safeParse(gapQuery(asOf, 0));
  expect(badMonths.error?.issues[0]?.path).toEqual([
    "criteria",
    "all",
    0,
    "months",
  ]);
  const badVersion = schema.safeParse({ ...rosterQuery(asOf), version: 2 });
  expect(badVersion.error?.issues[0]?.path).toEqual(["version"]);
});
