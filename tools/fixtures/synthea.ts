import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";

type Bundle = {
  resourceType: string;
  entry: {
    fullUrl: string;
    resource: {
      resourceType: string;
      id: string;
      birthDate: string;
      gender: string;
      subject: { reference: string };
      onsetDateTime: string;
    };
  }[];
};

function checkDay(value: string) {
  assert(typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value));
  assert(new Date(value).toISOString().slice(0, 10) === value);
}

function select({ resourceType, entry }: Bundle) {
  assert(resourceType === "Bundle" && Array.isArray(entry));
  const patients = entry.filter((e) => e.resource.resourceType === "Patient");
  assert(patients.length === 1);
  const { fullUrl, resource: patient } = patients[0]!;
  const { id, gender, birthDate } = patient;
  assert(
    typeof id === "string" &&
      /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id),
  );
  assert(fullUrl === "urn:uuid:" + id);
  assert(gender === "male" || gender === "female");
  checkDay(birthDate);
  assert(birthDate <= "2026-01-01");

  const days: string[] = [];
  for (const { resource } of entry) {
    if (resource.resourceType !== "Condition") continue;
    assert(resource.subject.reference === fullUrl);
    const onset = resource.onsetDateTime;
    assert(
      typeof onset === "string" &&
        /^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]00:00)$/.test(onset),
    );
    const day = onset.slice(0, 10);
    checkDay(day);
    assert(Number.isFinite(Date.parse(onset)));
    if (day >= "2024-01-02" && day < "2026-01-02") days.push(day);
  }
  return { id, gender, birthDate, days: days.sort().reverse().slice(0, 2) };
}

// Offline only. Rebuild from allowed fields so no raw identifiers or text escape.
export function projectSynthea(source: string) {
  try {
    const bundles: Bundle[] = JSON.parse(source);
    assert(Array.isArray(bundles) && bundles.length === 100);
    const people = bundles.map(select);
    assert(new Set(people.map((p) => p.id)).size === 100);
    people.sort((a, b) => (a.id < b.id ? -1 : 1));
    return people.flatMap(({ birthDate, gender, days }, i) => {
      const id = "S" + String(i + 1).padStart(3, "0");
      return [
        { resourceType: "Patient", id, birthDate, gender },
        ...days.map((onsetDateTime, n) => ({
          resourceType: "Condition",
          id: id + "-C" + (n + 1),
          subject: { reference: "Patient/" + id },
          onsetDateTime,
          code: {
            coding: [
              {
                system: "https://fhirwatch.example/synthetic/condition",
                code: "scale",
              },
            ],
          },
        })),
      ];
    });
  } catch {
    throw new Error("Invalid Synthea export");
  }
}

if (import.meta.main) {
  const projected = projectSynthea(readFileSync(process.argv[2]!, "utf8"));
  writeFileSync(process.argv[3]!, JSON.stringify(projected, null, 2) + "\n", {
    flag: "wx",
  });
}
