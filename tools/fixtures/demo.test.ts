import { it, expect } from "vitest";
import { evaluate, querySchema } from "../../packages/domain/src/index";
import { profile } from "./profile";
import { validateFixture, types } from "./snapshot";
import oracle from "./demo-oracle.json" with { type: "json" };

it("pins a reproducible demo of 250 distinct people and a closed graph", () => {
  const { resources, summary, catalog } = profile("demo");
  expect(summary).toMatchObject({
    name: "demo",
    revision: "demo.v1",
    patients: 250,
  });
  validateFixture(resources);
  const counts = Object.fromEntries(
    types.map((type) => [
      type,
      resources.filter((r) => r.resourceType === type).length,
    ]),
  );
  expect(counts).toEqual(summary.counts);
  expect(counts.Patient).toBe(250);
  expect(profile("demo").summary.digest).toBe(summary.digest);
  expect(catalog.presets.map((p) => p.id)).toEqual(Object.keys(oracle));
});

// Frozen separately from the evaluator using the case design. Each position
// is one demo ID in ascending order, 25 people per line. Y/N are eligible,
// ? is unclear evidence, U is unknown eligibility and X is excluded.
it.each(Object.entries(oracle))(
  "matches all 250 classifications and group totals for %s",
  (id, expected) => {
    const { resources, summary, catalog } = profile("demo");
    const query = querySchema(summary.asOf, summary.historyStart, true).parse(
      catalog.presets.find((p) => p.id === id)?.query,
    );
    const result = evaluate(
      query,
      resources.map((r) => ({ ...r, meta: { versionId: "1" } })),
      catalog.sets,
    );
    const codes = {
      match: "Y",
      miss: "N",
      gap: "Y",
      recorded: "N",
      unclear: "?",
      excluded: "X",
      uncertainEligibility: "U",
      roster: "R",
    };
    const actual = result.rows
      .map((r, i) => {
        expect(r.id === `D${String(i + 1).padStart(3, "0")}`).toBe(true);
        return codes[r.status];
      })
      .join("");
    expect(actual).toBe(expected.byId.join(""));
    expect(result.groups).toEqual(
      Object.entries(expected.groups).map(([label, counts]) => ({
        label,
        ...counts,
      })),
    );
    expect(result.uncertainEligibility).toBe(actual.split("U").length - 1);
    expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThan(
      4 * 1024 * 1024,
    );
  },
);
