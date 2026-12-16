import { expect, test } from "vitest";
import catalog from "../../../tools/fixtures/catalog.json" with { type: "json" };
import fixtures from "../../../tools/fixtures/curated.json" with { type: "json" };
import oracle from "../../../tools/fixtures/oracle.json" with { type: "json" };
import { evaluate, evaluationSchema } from "./evaluate";
import { rosterQuery, querySchema, type Leaf, type Group } from "./query";
import type { Resource } from "./findings";

const { sets } = catalog;
const snapshot = "2026-01-01";
const roster = rosterQuery(snapshot);
const resources = fixtures.map((r) => ({ ...r, meta: { versionId: "1" } }));

test.each(catalog.presets)(
  "agrees with all frozen patient sets and group counts for $id",
  ({ query, id }) => {
    const expected = oracle[id as keyof typeof oracle];
    const spec = querySchema(snapshot, "2024-01-01", true).parse(query);
    const result = evaluate(spec, resources, sets);
    expect(evaluationSchema.safeParse(result).success).toBe(true);
    expect(
      JSON.stringify(evaluate(spec, resources.toReversed(), sets)) ===
        JSON.stringify(result),
    ).toBe(true);
    const matches = (expectedIds: string[], ...states: string[]) => {
      const ids = result.rows
        .filter((r) => states.includes(r.status))
        .map((r) => r.id);
      expect(JSON.stringify(ids) === JSON.stringify(expectedIds)).toBe(true);
    };
    matches(expected.eligible, "gap", "recorded", "match", "miss", "unclear");
    matches(expected.matched, "gap", "match");
    matches(expected.uncertain, "unclear");
    matches(expected.uncertainEligibility, "uncertainEligibility");
    matches(expected.excluded, "excluded", "recorded", "miss");
    expect(result.matched).toBe(expected.matched.length);
    expect(result.eligible).toBe(expected.eligible.length);
    expect(result.unknown).toBe(expected.uncertain.length);
    expect(result.uncertainEligibility).toBe(
      expected.uncertainEligibility.length,
    );
    const groups = Object.fromEntries(
      result.groups.map(({ label, matched, eligible, unknown }) => [
        label,
        { matched, eligible, uncertain: unknown },
      ]),
    );
    expect(groups).toEqual(expected.groups);
    for (const { label, eligible } of result.groups)
      expect(
        result.rows.filter(
          (r) =>
            r.group === label &&
            !["excluded", "uncertainEligibility"].includes(r.status),
        ),
      ).toHaveLength(eligible);
  },
);

const patient = {
  resourceType: "Patient",
  id: "test",
  meta: { versionId: "1" },
};
const medication = {
  resourceType: "Medication",
  id: "product",
  code: { coding: sets["product.v1"].codes },
  meta: { versionId: "2" },
};
const order = {
  resourceType: "MedicationRequest",
  id: "rx",
  subject: { reference: "Patient/test" },
  meta: { versionId: "3" },
  intent: "order",
  status: "active",
  authoredOn: "2025-01-02",
  medicationReference: { reference: "Medication/product" },
};
const dose = {
  resourceType: "Immunization",
  id: "shot",
  patient: { reference: "Patient/test" },
  meta: { versionId: "3" },
  status: "completed",
  occurrenceDateTime: "2025-03-02",
  vaccineCode: { coding: sets["vaccine.v1"].codes },
};
const orderRule: Leaf = {
  kind: "medicationOrder",
  set: "product.v1",
  months: 12,
};
const vaccine: Leaf = {
  kind: "immunization",
  set: "vaccine.v1",
  expect: "noRecord",
};
const absentLab: Leaf = {
  kind: "observation",
  set: "hba1c.v1",
  expect: "noRecord",
};
function classify(criteria: Group, ...records: Resource[]) {
  return evaluate({ ...roster, criteria }, [patient, ...records], sets)
    .rows[0]!;
}

test("resolves orders by reference, rejects dangling joins and distinguishes valid, excluded and ambiguous orders", () => {
  const criteria = { all: [orderRule] };
  const found = classify(criteria, order, medication);
  expect(found.status).toBe("match");
  expect(
    found.evidence.some(
      (e) => e.resource === "Medication/product" && e.version === "2",
    ),
  ).toBe(true);
  expect(() => classify(criteria, order)).toThrow();
  expect(() =>
    classify(
      criteria,
      {
        ...order,
        medicationReference: {
          reference: "http://external/Medication/product",
        },
      },
      medication,
    ),
  ).toThrow();
  for (const status of ["draft", "cancelled", "entered-in-error"])
    expect(classify(criteria, { ...order, status }, medication).status).toBe(
      "miss",
    );
  for (const change of [
    { intent: "proposal" },
    { authoredOn: "2025-01-01" },
    { authoredOn: "2026-01-02" },
  ])
    expect(classify(criteria, { ...order, ...change }, medication).status).toBe(
      "miss",
    );
  for (const change of [
    { authoredOn: "2025" },
    { authoredOn: undefined },
    { status: "on-hold" },
    { intent: undefined },
  ])
    expect(classify(criteria, { ...order, ...change }, medication).status).toBe(
      "unclear",
    );
  expect(
    classify(criteria, order, {
      ...medication,
      code: { coding: [{ system: "foreign", code: "product-a" }] },
    }).status,
  ).toBe("unclear");
});
test("preserves a dated explicit not-given event with its reason alongside a completed dose", () => {
  const criteria = { all: [vaccine] };
  const negative = {
    ...dose,
    id: "declined",
    status: "not-done",
    statusReason: { text: "Demo reason" },
  };
  const only = classify(criteria, negative);
  expect(only.status).toBe("match");
  expect(only.reason).toContain("Dose documented as not given");
  const both = classify(criteria, dose, negative);
  expect(both.status).toBe("miss");
  expect(
    both.evidence.some(
      (e) =>
        e.detail.includes("Demo reason") && e.detail.includes("2025-03-02"),
    ),
  ).toBe(true);
  expect(
    classify(criteria, { ...dose, status: "entered-in-error" }).status,
  ).toBe("match");
  expect(classify(criteria, { ...dose, vaccineCode: {} }).status).toBe(
    "unclear",
  );
  expect(
    classify(criteria, { ...dose, occurrenceDateTime: "2025" }).status,
  ).toBe("unclear");
  expect(
    classify({ all: [{ ...vaccine, expect: "recorded" }] }, dose).status,
  ).toBe("match");
  expect(classify({ all: [{ ...vaccine, months: 1 }] }, dose).status).toBe(
    "match",
  );
  expect(
    classify({ all: [{ ...vaccine, months: 1 }] }, negative).reason,
  ).not.toContain("Dose documented as not given");
});
test("nested boolean expressions use three-valued logic without dropping evidence", () => {
  const unclear: Leaf = { kind: "age", min: 18 };
  const yes = absentLab;
  const no = orderRule;
  expect(classify({ all: [unclear, yes] }).status).toBe("unclear");
  expect(classify({ any: [unclear, no] }).status).toBe("unclear");
  expect(classify({ all: [no, { any: [unclear, no] }] }).status).toBe("miss");
  expect(classify({ any: [yes, { all: [unclear, yes] }] }).status).toBe(
    "match",
  );
  expect(classify({ any: [no, { all: [yes, no] }] }).status).toBe("miss");
  expect(classify({ all: [yes, { any: [yes, no] }] }).status).toBe("match");
  const overlapping = classify(
    { all: [orderRule, { ...orderRule, months: 6 }] },
    medication,
    order,
  );
  expect(overlapping.status).toBe("miss");
  expect(new Set(overlapping.evidence.map((e) => e.resource)).size).toBe(
    overlapping.evidence.length,
  );
  const detail = overlapping.evidence.map((e) => e.detail).join(" ");
  expect(detail).toContain("2025-01-02");
  expect(detail).toContain("2025-07-02");
});

test("age-only rules use the snapshot without unrelated terminology and keep unknown ages visible", () => {
  const population: Group = { all: [{ kind: "age", max: 65 }] };
  const result = evaluate(
    { ...roster, population },
    [
      { ...patient, birthDate: "1961-01-01" },
      { ...patient, id: "partial", birthDate: "1961" },
    ],
    {},
  );
  expect(result).toMatchObject({
    eligible: 1,
    matched: 1,
    uncertainEligibility: 1,
  });
  expect(result.rows.find((r) => r.status === "match")?.reason).toContain("65");
});

test("changing the prevalence grouping preserves the count and matches every age band", () => {
  const query = catalog.presets.find((p) => p.id === "prevalence")!.query;
  const validated = querySchema(snapshot, "2024-01-01", true).parse({
    ...query,
    groupBy: "ageBand",
  });
  const result = evaluate(validated, resources, sets);
  expect(result.matched).toBe(oracle.prevalence.matched.length);
  expect(
    Object.fromEntries(
      result.groups.map(({ label, matched, eligible, unknown }) => [
        label,
        { matched, eligible, uncertain: unknown },
      ]),
    ),
  ).toEqual(oracle.prevalence.ageBand);
});

test("an ambiguous dose cannot establish a missing dose", () => {
  expect(
    classify({ all: [vaccine] }, { ...dose, status: "unknown" }).status,
  ).toBe("unclear");
  expect(
    classify({ all: [vaccine] }, { ...dose, status: "not-done" }).reason,
  ).toContain("reason unavailable");
});

test("an absence rule that fails never describes a recorded dose as a gap", () => {
  const recorded = classify({ all: [vaccine] }, dose);
  expect(recorded.status).toBe("miss");
  expect(recorded.evidence[0]?.detail).toContain(
    "Rule for vaccine.v1 requires no qualifying record",
  );
  expect(recorded.evidence[0]?.detail).toContain(
    "Did not match. Vaccine A dose completed",
  );
});
