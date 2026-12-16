import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import { projectSynthea } from "./synthea.ts";

function bundle(index: number, ...onsets: string[]) {
  const id = "00000000-0000-0000-0000-" + String(index).padStart(12, "0");
  const fullUrl = "urn:uuid:" + id;
  return {
    resourceType: "Bundle",
    entry: [
      {
        fullUrl,
        resource: {
          resourceType: "Patient",
          id,
          birthDate: "1999-01-01",
          gender: "female",
          name: ["discard"],
        },
      },
      ...onsets.map((onsetDateTime) => ({
        resource: {
          resourceType: "Condition",
          subject: { reference: fullUrl },
          onsetDateTime,
          text: "discard",
          code: { text: "discard" },
        },
      })),
    ],
  };
}

const input = Array.from({ length: 100 }, (_, index) => bundle(index));

it("assigns stable IDs by source UUID and selects only two latest UTC days per patient within the history bounds", () => {
  const source = [...input];
  source[0] = bundle(
    0,
    "2024-01-01T23:59:59Z",
    "2024-01-02T00:00:00Z",
    "2026-01-02T00:00:00Z",
  );
  source[1] = bundle(
    1,
    "2025-01-10T01:00:00Z",
    "2026-01-01T23:59:59Z",
    "2025-12-10T01:00:00Z",
  );
  const projected = projectSynthea(JSON.stringify(source.reverse()));
  expect(projected).toHaveLength(103);
  expect(projected[0]).toEqual({
    resourceType: "Patient",
    id: "S001",
    birthDate: "1999-01-01",
    gender: "female",
  });
  expect(projected[1]).toEqual({
    resourceType: "Condition",
    id: "S001-C1",
    subject: { reference: "Patient/S001" },
    onsetDateTime: "2024-01-02",
    code: {
      coding: [
        {
          system: "https://fhirwatch.example/synthetic/condition",
          code: "scale",
        },
      ],
    },
  });
  expect(projected.slice(3, 5)).toMatchObject([
    { id: "S002-C1", onsetDateTime: "2026-01-01" },
    { id: "S002-C2", onsetDateTime: "2025-12-10" },
  ]);
});

it("rejects partial, duplicate, malformed and cross-patient input without disclosing the payload", () => {
  const unrelated = bundle(0, "2025-05-01T00:00:00Z");
  Object.assign(unrelated.entry[1]!.resource, {
    subject: { reference: "Patient/unrelated" },
  });
  for (const first of [
    unrelated,
    bundle(1),
    bundle(0, "2025-02-30T00:00:00Z"),
    bundle(0, "invalid"),
    { resourceType: "Bundle", entry: [] },
  ]) {
    expect(() =>
      projectSynthea(JSON.stringify([first, ...input.slice(1)])),
    ).toThrow("Invalid Synthea export");
  }
  for (const fields of [
    { birthDate: ["1999-01-01"] },
    { gender: "discard" },
    { birthDate: "2026-01-02" },
  ]) {
    const unsafe = bundle(0);
    Object.assign(unsafe.entry[0]!.resource, fields);
    expect(() =>
      projectSynthea(JSON.stringify([unsafe, ...input.slice(1)])),
    ).toThrow("Invalid Synthea export");
  }
  expect(() => projectSynthea(JSON.stringify(input.slice(1)))).toThrow(
    "Invalid Synthea export",
  );
  expect(() => projectSynthea("malformed")).toThrow("Invalid Synthea export");
});

it("freezes a 100-person scale workload that crosses the 100-record Condition page size", () => {
  const rows = JSON.parse(
    readFileSync(new URL("./synthea.json", import.meta.url), "utf8"),
  ) as { resourceType: string; id: string; subject?: { reference: string } }[];
  const ids = new Set(
    rows
      .filter((r) => r.resourceType === "Patient")
      .map((p) => "Patient/" + p.id),
  );
  expect(ids.size).toBe(100);
  const conditions = rows.filter((r) => r.resourceType === "Condition");
  expect(conditions).toHaveLength(176);
  expect(new Set(conditions.map((c) => c.subject?.reference)).size).toBe(95);
  expect(conditions.every((c) => ids.has(c.subject!.reference))).toBe(true);
});
