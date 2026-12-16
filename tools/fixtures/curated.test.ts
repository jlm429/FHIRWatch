import { expect, test } from "vitest";
import resources from "./curated.json" with { type: "json" };
import catalog from "./catalog.json" with { type: "json" };
import oracle from "./oracle.json" with { type: "json" };

const roster = Array.from(
  { length: 12 },
  (_, i) => "P" + String(i + 1).padStart(2, "0"),
);
const patients = resources.filter((r) => r.resourceType === "Patient");

test("the fixed roster includes a birthday boundary, partial birth date and distinct missing and unknown genders", () => {
  expect(patients.map((p) => p.id).sort()).toEqual(roster);
  expect(patients.find((p) => p.id === "P05")?.birthDate).toBe("1961-01-01");
  expect(patients.find((p) => p.id === "P10")?.birthDate).toBe("1960");
  expect(patients.some((p) => !p.gender)).toBe(true);
  expect(patients.some((p) => p.gender === "unknown")).toBe(true);
});

test("the catalog binds each example to the snapshot and the correct kind of terminology", () => {
  expect(catalog.presets.map((p) => p.id).sort()).toEqual([
    "conditionOver65",
    "hba1cGap",
    "orderOver65",
    "outbreak",
    "prevalence",
    "recall",
  ]);
  const sets = new Map(Object.entries(catalog.sets));
  for (const { query } of catalog.presets) {
    expect(query.version).toBe(1);
    expect(query.asOf).toBe("2026-01-01");
    for (const leaf of [
      ...(query.population.all ?? []),
      ...query.criteria.all,
    ]) {
      if ("set" in leaf && leaf.set)
        expect(sets.get(leaf.set)?.kind).toBe(leaf.kind);
    }
  }
  expect(JSON.stringify(catalog)).not.toMatch(/Patient\/|P\d\d\b/);
});

test("active confirmed records cover precisely the six diabetes cases, including a duplicate fact", () => {
  const conditions = resources.filter((r) => r.resourceType === "Condition");
  expect(
    conditions
      .filter(
        (r) =>
          r.clinicalStatus?.coding[0]?.code === "active" &&
          r.verificationStatus?.coding[0]?.code === "confirmed",
      )
      .map((r) => r.subject?.reference)
      .sort(),
  ).toEqual([
    "Patient/P01",
    "Patient/P02",
    "Patient/P02",
    "Patient/P03",
    "Patient/P04",
    "Patient/P05",
    "Patient/P06",
  ]);
  expect(
    conditions.some((r) => r.verificationStatus?.coding[0]?.code === "refuted"),
  ).toBe(true);
  for (const r of conditions)
    expect(r.code?.coding).toEqual(catalog.sets["diabetes.v1"].codes);
});

test("the lab cases retain the window boundary, absent result, older result, two results and pending result", () => {
  const labs = resources.filter((r) => r.resourceType === "Observation");
  expect(labs).toHaveLength(6);
  for (const lab of labs) {
    expect(lab.code?.coding).toEqual(catalog.sets["hba1c.v1"].codes);
    expect(lab.code?.coding).toEqual([
      { system: "http://loinc.org", code: "4548-4" },
    ]);
    if (lab.subject?.reference === "Patient/P03") {
      expect(lab.valueQuantity).toBeUndefined();
    } else {
      expect(lab.valueQuantity).toMatchObject({
        system: "http://unitsofmeasure.org",
        code: "%",
        value: expect.any(Number),
      });
    }
  }
  const forPatient = (id: string) =>
    labs.filter((r) => r.subject?.reference === "Patient/" + id);
  expect(forPatient("P01")[0]?.effectiveDateTime).toBe("2025-01-02");
  expect(forPatient("P02")).toHaveLength(0);
  expect(forPatient("P03")[0]?.dataAbsentReason).toBeDefined();
  expect(forPatient("P04")[0]?.effectiveDateTime).toBe("2025-01-01");
  expect(
    forPatient("P05")
      .map((r) => r.status)
      .sort(),
  ).toEqual(["amended", "final"]);
  expect(forPatient("P06")[0]?.status).toBe("preliminary");
  expect(oracle.hba1cGap.matched).toEqual(["P02", "P04"]);
  expect(oracle.hba1cGap.uncertain).toEqual(["P03", "P06"]);
});

test("a product is ordered both directly and by local reference", () => {
  const orders = resources.filter(
    (r) => r.resourceType === "MedicationRequest",
  );
  expect(orders.some((r) => r.medicationCodeableConcept)).toBe(true);
  expect(orders.some((r) => r.medicationReference)).toBe(true);
  for (const r of orders) {
    expect(r.intent).toBe("order");
    const medication = resources.find(
      (m) =>
        "Medication/" + m.id === r.medicationReference?.reference &&
        m.resourceType === "Medication",
    );
    expect((r.medicationCodeableConcept ?? medication?.code)?.coding).toEqual(
      catalog.sets["product.v1"].codes,
    );
  }
  expect(oracle.orderOver65.matched).toEqual(["P01", "P02", "P07"]);
  expect(oracle.recall.matched).toEqual(["P01", "P05", "P07", "P10"]);
  expect(oracle.recall.uncertain).toEqual(["P08"]);
});

test("a completed dose and an explicit negative event can coexist", () => {
  const doses = resources.filter((r) => r.resourceType === "Immunization");
  for (const dose of doses)
    expect(dose.vaccineCode?.coding).toEqual(catalog.sets["vaccine.v1"].codes);
  expect(
    doses
      .filter((r) => r.patient?.reference === "Patient/P06")
      .map((r) => r.status)
      .sort(),
  ).toEqual(["completed", "not-done"]);
  expect(
    doses.some(
      (r) =>
        r.patient?.reference === "Patient/P09" &&
        r.status === "not-done" &&
        r.statusReason,
    ),
  ).toBe(true);
  expect(oracle.outbreak.matched).toContain("P09");
  expect(oracle.outbreak.excluded).toContain("P06");
});

test("every preset accounts for the whole roster and keeps uncertain eligibility outside the denominator", () => {
  expect(Object.keys(oracle)).toHaveLength(6);
  expect(Object.keys(oracle).sort()).toEqual(
    catalog.presets.map((p) => p.id).sort(),
  );
  for (const {
    matched,
    uncertain,
    uncertainEligibility,
    excluded,
    eligible,
  } of Object.values(oracle)) {
    expect(
      [...matched, ...uncertain, ...uncertainEligibility, ...excluded].sort(),
    ).toEqual(roster);
    expect(new Set(eligible).size).toBe(eligible.length);
    for (const id of eligible) expect(roster).toContain(id);
    for (const id of [...matched, ...uncertain]) expect(eligible).toContain(id);
    for (const id of uncertainEligibility) expect(eligible).not.toContain(id);
  }
});

test("group counts agree with the independently classified IDs for both prevalence views and every preset", () => {
  // Hand-checked age bands at the snapshot, including the partial birth date.
  const ageBand = {
    "0-17": ["P09", "P12"],
    "18-44": ["P04", "P06", "P11"],
    "45-64": ["P03"],
    "65+": ["P01", "P02", "P05", "P07", "P08"],
    unknown: ["P10"],
  };
  const gender: Record<string, string[]> = {};
  for (const patient of patients)
    (gender[patient.gender ?? "missing"] ??= []).push(patient.id);
  const partitions = new Map<string, Record<string, string[]>>([
    ["ageBand", ageBand],
    ["none", { all: roster }],
    ["administrativeGender", gender],
  ]);
  const cases = new Map(Object.entries(oracle));
  for (const { id, query } of catalog.presets) {
    const { eligible, matched, uncertain, groups } = cases.get(id)!;
    const expected = (partition: Record<string, string[]>) =>
      Object.fromEntries(
        Object.entries(partition).flatMap(([key, members]) => {
          const count = (ids: string[]) =>
            ids.filter((id) => members.includes(id)).length;
          if (!count(eligible)) return [];
          return [
            [
              key,
              {
                matched: count(matched),
                eligible: count(eligible),
                uncertain: count(uncertain),
              },
            ],
          ];
        }),
      );
    expect(groups).toEqual(expected(partitions.get(query.groupBy)!));
    if (id === "prevalence")
      expect(oracle.prevalence.ageBand).toEqual(expected(ageBand));
  }
});
