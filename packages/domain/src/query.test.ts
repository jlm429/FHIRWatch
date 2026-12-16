import { describe, expect, test } from "vitest";
import catalog from "../../../tools/fixtures/catalog.json" with { type: "json" };
import { gapQuery, querySchema, rosterQuery } from "./index";

const asOf = "2026-01-01";
const schema = querySchema(asOf, "2024-01-01", true);

describe("Query vocabulary", () => {
  test("accepts roster and gap with covered months", () => {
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
      { groupBy: "id" },
      { criteria: { all: [{ ...leaf, url: "http://untrusted.example" }] } },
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

const age = { kind: "age", min: 18 };
const condition = { kind: "condition", set: "diabetes.v1" };
const order = { kind: "medicationOrder", set: "product.v1" };
const all = rosterQuery(asOf);
test("supports every catalog definition and validates the entire tree before execution", () => {
  for (const preset of catalog.presets)
    expect(schema.parse(preset.query)).toEqual(preset.query);
  for (const criteria of [
    { all: [{ ...gapQuery(asOf, 1).criteria.all[0], expect: "recorded" }] },
    { any: [age, { all: [order, condition] }] },
  ]) {
    expect(schema.safeParse({ ...all, criteria }).success).toBe(true);
  }
  const scale = querySchema(asOf, "2024-01-01", false);
  expect(scale.safeParse({ ...all, groupBy: "ageBand" }).success).toBe(false);
  expect(scale.safeParse({ ...all, criteria: { all: [age] } }).success).toBe(
    false,
  );
});
test("canonical query is independent of predicate order and exact duplicates", () => {
  const query = {
    ...all,
    criteria: { any: [order, { all: [age, condition, age] }, order] },
  };
  const equivalent = {
    ...all,
    criteria: { any: [{ all: [condition, age] }, order] },
  };
  expect(schema.parse(query)).toEqual(schema.parse(equivalent));
});
test("enforces two group levels and eight leaves before deduplication across both trees", () => {
  const seven = Array(7).fill(age);
  expect(
    schema.safeParse({
      ...all,
      population: { all: seven },
      criteria: { any: [order] },
    }).success,
  ).toBe(true);
  for (const change of [
    { population: { all: seven }, criteria: { any: [order, condition] } },
    { population: { any: [{ all: [order] }] } },
    { criteria: { all: [{ all: [{ any: [age] }] }] } },
    { criteria: { all: [], any: [age] } },
    { criteria: { any: [] } },
    { criteria: { everyone: false } },
    { criteria: { any: [{ ...order, set: "diabetes.v1" }] } },
    { criteria: { all: [{ ...order, months: 25 }] } },
    { criteria: { all: [{ ...order, months: 0 }] } },
    { criteria: { all: [{ ...order, expect: "recorded" }] } },
    {
      criteria: {
        all: [{ kind: "immunization", set: "vaccine.v1", expect: "absent" }],
      },
    },
    { criteria: { all: [{ ...condition, months: 1 }] } },
  ])
    expect(schema.safeParse({ ...all, ...change }).success).toBe(false);
});
test("validates age bounds including zero and preserves invalid field paths", () => {
  for (const bounds of [{ min: 0 }, { max: 130 }, { min: 0, max: 0 }]) {
    expect(
      schema.safeParse({
        ...all,
        population: { any: [{ kind: "age", ...bounds }] },
      }).success,
    ).toBe(true);
  }
  for (const bounds of [
    {},
    { min: -1 },
    { max: 131 },
    { min: 75, max: 64 },
    { min: 0.5 },
  ]) {
    const result = schema.safeParse({
      ...all,
      population: { all: [{ any: [{ kind: "age", ...bounds }] }] },
    });
    expect(result.error?.issues[0]?.path.slice(0, 5)).toEqual([
      "population",
      "all",
      0,
      "any",
      0,
    ]);
  }
});
