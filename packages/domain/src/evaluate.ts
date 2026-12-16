import { z } from "zod";
import { intervalFor, type Query } from "./query";

const count = z.int().nonnegative();
const totals = { matched: count, eligible: count, unknown: count };
const row = z.strictObject({
  id: z.string().min(1),
  age: count.nullable(),
  gender: z.string().nullable(),
  status: z.enum([
    "roster",
    "gap",
    "unclear",
    "recorded",
    "excluded",
    "uncertainEligibility",
  ]),
  reason: z.string().min(1),
  evidence: z
    .array(
      z.strictObject({
        resource: z.string().min(1),
        version: z.string().min(1),
        detail: z.string().min(1),
      }),
    )
    .min(1),
});
export const evaluationSchema = z.strictObject({
  ...totals,
  uncertainEligibility: count,
  rows: z.array(row),
  interval: z
    .strictObject({ start: z.iso.date(), endExclusive: z.iso.date() })
    .nullable(),
  groups: z.array(z.strictObject({ label: z.string().min(1), ...totals })),
});
export type Evaluation = z.infer<typeof evaluationSchema>;
type Row = z.infer<typeof row>;
type Resource = { resourceType: string; id: string; [key: string]: unknown };
type Interval = ReturnType<typeof intervalFor>;

const coding = z.object({ system: z.string().min(1), code: z.string().min(1) });
const codes = z.array(coding).min(1);
const vocabulary = z.object({
  "diabetes.v1": z.object({ codes }),
  "hba1c.v1": z.object({ codes, units: codes }),
});
type Vocabulary = z.infer<typeof vocabulary>;
const concept = z.object({ coding: z.array(z.unknown()) });
function hasCode(value: unknown, allowed: z.infer<typeof codes>) {
  const parsed = concept.safeParse(value);
  return (
    parsed.success &&
    parsed.data.coding.some((item) => {
      const candidate = coding.safeParse(item);
      return (
        candidate.success &&
        allowed.some(
          ({ system, code }) =>
            candidate.data.system === system && candidate.data.code === code,
        )
      );
    })
  );
}

function pointer(r: Resource, detail: string) {
  const { versionId } = z
    .object({ versionId: z.string().min(1) })
    .parse(r.meta);
  return { resource: r.resourceType + "/" + r.id, version: versionId, detail };
}

function ageOn(birth: unknown, asOf: string) {
  if (
    typeof birth !== "string" ||
    !z.iso.date().safeParse(birth).success ||
    birth > asOf
  )
    return null;
  // Comparing MM-DD puts a leap-day birthday after February 28.
  return (
    Number(asOf.slice(0, 4)) -
    Number(birth.slice(0, 4)) -
    Number(asOf.slice(5) < birth.slice(5))
  );
}

function ageBand(age: number | null) {
  if (age === null) return "unknown";
  if (age < 18) return "0-17";
  if (age < 45) return "18-44";
  if (age < 65) return "45-64";
  return "65+";
}

type Finding = { state: "yes" | "no" | "unknown" | "older"; detail: string };
function condition(r: Resource, sets: Vocabulary): Finding {
  const verification = (code: string) =>
    hasCode(r.verificationStatus, [
      {
        system: "http://terminology.hl7.org/CodeSystem/condition-ver-status",
        code,
      },
    ]);
  const clinical = (code: string) =>
    hasCode(r.clinicalStatus, [
      {
        system: "http://terminology.hl7.org/CodeSystem/condition-clinical",
        code,
      },
    ]);
  if (verification("refuted"))
    return { state: "no", detail: "Condition refuted" };
  if (verification("entered-in-error"))
    return { state: "no", detail: "Condition entered in error" };
  if (clinical("resolved") || clinical("inactive") || clinical("remission"))
    return { state: "no", detail: "Condition no longer active" };
  if (!hasCode(r.code, sets["diabetes.v1"].codes))
    return { state: "unknown", detail: "Unrecognized condition code" };
  if (!clinical("active") || !verification("confirmed"))
    return { state: "unknown", detail: "Unclear diabetes status" };
  return { state: "yes", detail: "Active, confirmed diabetes" };
}

const instant = z.iso.datetime({ offset: true });
function observation(r: Resource, sets: Vocabulary, window: Interval): Finding {
  if (r.status === "cancelled" || r.status === "entered-in-error")
    return { state: "no", detail: "Observation cancelled or entered in error" };
  const raw = r.effectiveDateTime;
  let day: string | undefined;
  if (typeof raw === "string") {
    if (z.iso.date().safeParse(raw).success) day = raw;
    else if (instant.safeParse(raw).success)
      day = new Date(raw).toISOString().slice(0, 10);
    else if (/^\d{4}(-(0[1-9]|1[0-2]))?$/.test(raw)) {
      // Partial dates are useful only to prove a record lies outside the window.
      if (raw < window.start.slice(0, raw.length))
        return { state: "no", detail: "Before window (" + raw + ")" };
      if (raw.padEnd(10, "-01") >= window.endExclusive)
        return { state: "no", detail: "After window (" + raw + ")" };
    }
  }
  if (!day) return { state: "unknown", detail: "Unclear observation date" };
  if (day >= window.endExclusive)
    return { state: "no", detail: "After window (" + day + ")" };
  const result = labResult(r, sets, day);
  if (day < window.start)
    return {
      state: result.state === "yes" ? "older" : "no",
      detail: "Before window · " + result.detail,
    };
  return result;
}

function labResult(r: Resource, sets: Vocabulary, day: string): Finding {
  const lab = sets["hba1c.v1"];
  if (!hasCode(r.code, lab.codes))
    return {
      state: "unknown",
      detail: "Unrecognized observation code on " + day,
    };
  if (
    r.status !== "final" &&
    r.status !== "corrected" &&
    r.status !== "amended"
  ) {
    return {
      state: "unknown",
      detail:
        (r.status === "preliminary"
          ? "Preliminary result"
          : "Unconfirmed result") +
        " on " +
        day,
    };
  }
  const quantity = z.object({ value: z.number() }).safeParse(r.valueQuantity);
  if (r.dataAbsentReason !== undefined || !quantity.success)
    return { state: "unknown", detail: "Missing result on " + day };
  if (!hasCode({ coding: [r.valueQuantity] }, lab.units))
    return { state: "unknown", detail: "Unrecognized unit on " + day };
  return { state: "yes", detail: "HbA1c " + r.status + " on " + day };
}

// A definite fact wins over ambiguous records. Missing facts can establish a
// gap only after the caller has verified every required collection.
function strongest(findings: Finding[]) {
  return (
    findings.find((f) => f.state === "yes") ??
    findings.find((f) => f.state === "unknown")
  );
}

function classify(
  records: Resource[],
  sets: Vocabulary,
  window: Interval,
  evidence: Row["evidence"],
): Pick<Row, "status" | "reason"> {
  const conditions: Finding[] = [];
  const labs: Finding[] = [];
  for (const r of records) {
    const isCondition = r.resourceType === "Condition";
    const finding = isCondition
      ? condition(r, sets)
      : observation(r, sets, window);
    (isCondition ? conditions : labs).push(finding);
    evidence.push(pointer(r, finding.detail));
  }
  const population = strongest(conditions);
  if (!population)
    return {
      status: "excluded",
      reason: "No active, confirmed diabetes record",
    };
  if (population.state === "unknown")
    return { status: "uncertainEligibility", reason: population.detail };
  const result = strongest(labs);
  if (result)
    return {
      status: result.state === "yes" ? "recorded" : "unclear",
      reason: result.detail,
    };
  const older = labs.some((f) => f.state === "older");
  return {
    status: "gap",
    reason: older ? "Only older result" : "No matching HbA1c record",
  };
}

function summarize(
  rows: Row[],
  groupBy: Query["groupBy"],
): Pick<
  Evaluation,
  "eligible" | "unknown" | "matched" | "uncertainEligibility" | "groups"
> {
  const groups = new Map<string, Evaluation["groups"][number]>();
  const summary = {
    matched: 0,
    unknown: 0,
    eligible: 0,
    uncertainEligibility: 0,
  };
  for (const row of rows) {
    if (row.status === "excluded") continue;
    if (row.status === "uncertainEligibility") {
      summary.uncertainEligibility++;
      continue;
    }
    const label = groupBy === "none" ? "all" : ageBand(row.age);
    const group = groups.get(label) ?? {
      label,
      matched: 0,
      unknown: 0,
      eligible: 0,
    };
    for (const counts of [group, summary]) {
      counts.eligible++;
      if (row.status === "gap" || row.status === "roster") counts.matched++;
      if (row.status === "unclear") counts.unknown++;
    }
    groups.set(label, group);
  }
  return {
    ...summary,
    groups: [...groups.values()].sort((a, b) => a.label.localeCompare(b.label)),
  };
}

// Inputs are versioned search results already checked against the snapshot.
// The server validates and normalizes references before crossing this boundary.
export function evaluate(
  query: Query,
  resources: Resource[],
  sets: unknown,
): Evaluation {
  const interval =
    "all" in query.criteria
      ? intervalFor(query.asOf, query.criteria.all[0].months)
      : null;
  const terminology = interval ? vocabulary.parse(sets) : null;
  const patients = new Map<string, Resource>();
  const related = new Map<string, Resource[]>();
  const seen = new Set<string>();
  for (const r of resources) {
    const key = r.resourceType + "/" + r.id;
    if (seen.has(key)) throw new Error("Duplicate resource");
    seen.add(key);
    if (r.resourceType === "Patient") patients.set(key, r);
    else if (
      interval &&
      (r.resourceType === "Observation" || r.resourceType === "Condition")
    ) {
      const { reference } = z
        .object({ reference: z.string() })
        .parse(r.subject);
      const records = related.get(reference) ?? [];
      records.push(r);
      related.set(reference, records);
    }
  }
  for (const key of related.keys())
    if (!patients.has(key)) throw new Error("Unresolved patient");
  const rows = [...patients.keys()].sort().map((key) => {
    const patient = patients.get(key)!;
    const evidence = [pointer(patient, "Patient on verified roster")];
    const records = related.get(key) ?? [];
    records.sort(
      (a, b) =>
        a.resourceType.localeCompare(b.resourceType) ||
        a.id.localeCompare(b.id),
    );
    const decision =
      interval && terminology
        ? classify(records, terminology, interval, evidence)
        : { status: "roster" as const, reason: "On verified roster" };
    return {
      id: patient.id,
      age: ageOn(patient.birthDate, query.asOf),
      gender: typeof patient.gender === "string" ? patient.gender : null,
      ...decision,
      evidence,
    };
  });
  return { rows, interval, ...summarize(rows, query.groupBy) };
}
