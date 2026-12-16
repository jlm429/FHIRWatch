import { expect, test } from "vitest";
import fixtures from "../../../tools/fixtures/curated.json" with { type: "json" };
import catalog from "../../../tools/fixtures/catalog.json" with { type: "json" };
import oracle from "../../../tools/fixtures/oracle.json" with { type: "json" };
import { evaluate, evaluationSchema, gapQuery, rosterQuery } from "./index";

const asOf = "2026-01-01";
const { sets } = catalog;
const gap = gapQuery(asOf, 12);
const verified = fixtures
  .filter((r) =>
    ["Patient", "Condition", "Observation"].includes(r.resourceType),
  )
  .map((r) => ({ ...r, meta: { versionId: "1" } }));
const patient = {
  resourceType: "Patient",
  id: "test",
  meta: { versionId: "1" },
};
const related = {
  subject: { reference: "Patient/test" },
  meta: { versionId: "2" },
};
const active = {
  resourceType: "Condition",
  id: "diabetes",
  ...related,
  code: { coding: sets["diabetes.v1"].codes },
  clinicalStatus: {
    coding: [
      {
        system: "http://terminology.hl7.org/CodeSystem/condition-clinical",
        code: "active",
      },
    ],
  },
  verificationStatus: {
    coding: [
      {
        system: "http://terminology.hl7.org/CodeSystem/condition-ver-status",
        code: "confirmed",
      },
    ],
  },
};
const lab = {
  resourceType: "Observation",
  id: "lab",
  ...related,
  code: { coding: sets["hba1c.v1"].codes },
  effectiveDateTime: "2025-01-02",
  status: "final",
  valueQuantity: { value: 0, system: "http://unitsofmeasure.org", code: "%" },
};

test("classifies the complete frozen oracle, preserving evidence and counting patients once", () => {
  const result = evaluate(gap, verified, sets);
  expect(evaluationSchema.safeParse(result).success).toBe(true);
  expect(result).toEqual(evaluate(gap, verified.toReversed(), sets));
  const { rows, groups } = result;
  const ids = (...states: string[]) =>
    rows.filter((r) => states.includes(r.status)).map((r) => r.id);
  const expected = oracle.hba1cGap;
  expect(ids("gap", "recorded", "unclear")).toEqual(expected.eligible);
  expect(ids("gap")).toEqual(expected.matched);
  expect(ids("unclear")).toEqual(expected.uncertain);
  expect(ids("uncertainEligibility")).toEqual(expected.uncertainEligibility);
  expect(ids("excluded", "recorded")).toEqual(expected.excluded);
  expect(result).toMatchObject({
    matched: 2,
    eligible: 6,
    unknown: 2,
    uncertainEligibility: 0,
    interval: { start: "2025-01-02", endExclusive: "2026-01-02" },
  });
  expect(groups).toEqual(
    Object.entries(expected.groups).map(
      ([label, { matched, eligible, uncertain }]) => ({
        label,
        matched,
        eligible,
        unknown: uncertain,
      }),
    ),
  );
  expect(rows.every((r) => r.evidence.every((e) => e.version === "1"))).toBe(
    true,
  );
  expect(rows.find((r) => r.id === "P02")?.reason).toMatch(/no matching/i);
  expect(rows.find((r) => r.id === "P03")?.reason).toMatch(/missing|absent/i);
  expect(rows.find((r) => r.id === "P04")?.reason).toMatch(/older|before/i);
  expect(
    rows
      .find((r) => r.id === "P05")
      ?.evidence.filter((e) => e.resource.startsWith("Observation/")),
  ).toHaveLength(2);
  expect(rows.find((r) => r.id === "P06")?.reason).toMatch(/preliminary/i);
  expect(
    rows.some((r) => r.evidence.some((e) => /refuted/i.test(e.detail))),
  ).toBe(true);
});

test("a longer window reclassifies older evidence instead of using the oracle as output", () => {
  const result = evaluate(gapQuery(asOf, 13), verified, sets);
  expect(result.matched).toBe(1);
  expect(result.rows.find((r) => r.id === "P04")?.status).toBe("recorded");
});

test("roster ages, missing gender, birthday and UTC end-of-month clamping", () => {
  const roster = evaluate(
    rosterQuery(asOf),
    verified.filter((r) => r.resourceType === "Patient"),
    {},
  );
  expect(roster).toMatchObject({ matched: 12, eligible: 12, interval: null });
  expect(roster.rows.every((r) => r.status === "roster")).toBe(true);
  expect(roster.rows.some((r) => r.gender === null)).toBe(true);
  expect(roster.rows.some((r) => r.gender === "unknown")).toBe(true);
  expect(roster.rows.find((r) => r.id === "P05")?.age).toBe(65);
  expect(roster.rows.find((r) => r.id === "P10")?.age).toBeNull();
  const leap = { ...patient, birthDate: "2000-02-29" };
  expect(evaluate(rosterQuery("2025-02-28"), [leap], {}).rows[0]?.age).toBe(24);
  expect(evaluate(rosterQuery("2025-03-01"), [leap], {}).rows[0]?.age).toBe(25);
  expect(
    evaluate(gapQuery("2024-03-30", 1), [patient], sets).interval?.start,
  ).toBe("2024-02-29");
});

test("checks UTC instants and partial dates at both window boundaries", () => {
  for (const [effectiveDateTime, status] of [
    ["2025-01-01T23:00:00-01:00", "recorded"],
    ["2025-01-02T00:00:00+01:00", "gap"],
    ["2026-01-02T00:00:00Z", "gap"],
    ["2026-01-02T00:00:00+01:00", "recorded"],
    ["2025-01", "unclear"],
    ["2024", "gap"],
    ["2026-02", "gap"],
    ["2025-02-30", "unclear"],
    [undefined, "unclear"],
  ]) {
    expect(
      evaluate(gap, [patient, active, { ...lab, effectiveDateTime }], sets)
        .rows[0]?.status,
    ).toBe(status);
  }
});

test("ambiguous evidence cannot prove absence or override a qualifying result", () => {
  for (const change of [
    { status: "registered" },
    { code: { coding: [{ system: "foreign", code: "4548-4" }] } },
    { code: {} },
    { dataAbsentReason: {} },
    { valueQuantity: {} },
    { valueQuantity: { ...lab.valueQuantity, code: "other" } },
  ]) {
    const unclear = { ...lab, ...change, id: "unknown" };
    const result = evaluate(gap, [patient, active, unclear], sets);
    expect(result.rows[0]?.status).toBe("unclear");
    expect(result.groups[0]?.label).toBe("unknown");
    expect(
      evaluate(gap, [patient, active, unclear, lab], sets).rows[0]?.status,
    ).toBe("recorded");
  }
  const multiple = { coding: [{}, ...lab.code.coding] };
  for (const status of [
    "final",
    "corrected",
    "amended",
    "cancelled",
    "entered-in-error",
  ]) {
    const row = evaluate(
      gap,
      [patient, active, { ...lab, status, code: multiple }],
      sets,
    ).rows[0]!;
    expect(row.status).toBe(
      ["cancelled", "entered-in-error"].includes(status) ? "gap" : "recorded",
    );
    expect(
      row.evidence.some(
        (e) => e.resource === "Observation/lab" && e.version === "2",
      ),
    ).toBe(true);
  }
});

test("separates uncertain eligibility and rejects invalid joins", () => {
  for (const change of [
    { clinicalStatus: {} },
    { verificationStatus: {} },
    { code: { coding: [] } },
  ]) {
    const result = evaluate(gap, [patient, { ...active, ...change }], sets);
    expect(result).toMatchObject({
      eligible: 0,
      matched: 0,
      unknown: 0,
      uncertainEligibility: 1,
    });
    expect(result.rows[0]?.status).toBe("uncertainEligibility");
  }
  for (const reference of [
    "Patient/missing",
    "https://external/Patient/test",
    "Observation/test",
  ]) {
    expect(() =>
      evaluate(gap, [patient, { ...active, subject: { reference } }], sets),
    ).toThrow();
  }
  expect(() => evaluate(gap, [patient, active], {})).toThrow();
  expect(() =>
    evaluate(gap, [patient, { ...patient, meta: { versionId: "2" } }], sets),
  ).toThrow();
});

test("an older incomplete observation is outside the window but is not described as an older result", () => {
  const result = evaluate(
    gap,
    [
      patient,
      active,
      { ...lab, status: "preliminary", effectiveDateTime: "2024-10-01" },
    ],
    sets,
  );
  expect(result.rows[0]?.status).toBe("gap");
  expect(result.rows[0]?.reason).toMatch(/no matching/i);
});

test("the youngest age band includes patients under 18 and preserves gender absence", () => {
  const result = evaluate(
    gap,
    [{ ...patient, birthDate: "2025-01-01" }, active],
    sets,
  );
  expect(result.groups[0]?.label).toBe("0-17");
  expect(result.rows[0]?.gender).toBeNull();
});
