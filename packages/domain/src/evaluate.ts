import { z } from "zod";
import {
  intervalFor,
  isGapQuery,
  type Query,
  type Expression,
  type Leaf,
} from "./query";
import {
  inspectRecord,
  resourceFor,
  vocabulary,
  windowFor,
  type Finding,
  type Resource,
  type Rule,
  type Vocabulary,
} from "./findings";

const count = z.int().nonnegative();
const totals = { matched: count, eligible: count, unknown: count };
const row = z.strictObject({
  id: z.string().min(1),
  age: count.nullable(),
  gender: z.string().nullable(),
  group: z.string().min(1),
  status: z.enum([
    "match",
    "miss",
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

function summarize(
  rows: Row[],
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
    const label = row.group;
    const group = groups.get(label) ?? {
      label,
      matched: 0,
      unknown: 0,
      eligible: 0,
    };
    for (const counts of [group, summary]) {
      counts.eligible++;
      if (
        row.status === "gap" ||
        row.status === "roster" ||
        row.status === "match"
      )
        counts.matched++;
      if (row.status === "unclear") counts.unknown++;
    }
    groups.set(label, group);
  }
  return {
    ...summary,
    groups: [...groups.values()].sort((a, b) => a.label.localeCompare(b.label)),
  };
}

type Decision = { state: "yes" | "no" | "unknown"; detail: string };

function combine(
  expression: Expression | Leaf,
  decide: (leaf: Leaf) => Decision,
): Decision {
  if ("everyone" in expression)
    return { state: "yes", detail: "On verified roster" };
  if ("kind" in expression) return decide(expression);
  const all = "all" in expression;
  const children = all ? expression.all : expression.any;
  // Visit all rules so decisive evidence cannot hide a second finding.
  const results = children.map((child) => combine(child, decide));
  const decisive = all ? "no" : "yes";
  return (
    results.find((r) => r.state === decisive) ??
    results.find((r) => r.state === "unknown") ??
    results[0]!
  );
}

const absence = {
  condition: "No active, confirmed diabetes record",
  observation: "No matching HbA1c record",
  immunization: "No completed vaccine A dose recorded",
  medicationOrder: "No matching Product A order",
};

function decideAge(
  age: number | null,
  rule: Extract<Leaf, { kind: "age" }>,
): Decision {
  const range =
    rule.min === undefined
      ? "at most " + rule.max
      : rule.max === undefined
        ? "at least " + rule.min
        : "between " + rule.min + " and " + rule.max;
  if (age === null)
    return { state: "unknown", detail: "Age unclear (requires " + range + ")" };
  const within = age >= (rule.min ?? 0) && age <= (rule.max ?? Infinity);
  return {
    state: within ? "yes" : "no",
    detail: "Age " + age + " (requires " + range + ")",
  };
}

function decideRecords(rule: Rule, findings: Finding[]): Decision {
  const recorded = findings.find((f) => f.state === "yes");
  const absenceRequested = "expect" in rule && rule.expect === "noRecord";
  if (recorded)
    return { state: absenceRequested ? "no" : "yes", detail: recorded.detail };
  const unclear = findings.find((f) => f.state === "unknown");
  if (unclear) return { state: "unknown", detail: unclear.detail };
  const notGiven = findings.find((f) => f.state === "notGiven");
  const older =
    rule.kind === "observation" && findings.some((f) => f.state === "older");
  return {
    state: absenceRequested ? "yes" : "no",
    detail:
      notGiven?.detail ?? (older ? "Only older result" : absence[rule.kind]),
  };
}

function reference(value: unknown) {
  return z.object({ reference: z.string() }).parse(value).reference;
}

// Inputs must have passed the server's complete snapshot check. Resolve
// references only within this scan, independent of resource and page order.
function indexResources(resources: Resource[]) {
  const patients = new Map<string, Resource>();
  const medications = new Map<string, Resource>();
  const related = new Map<string, Resource[]>();
  const seen = new Set<string>();
  for (const r of resources) {
    const key = r.resourceType + "/" + r.id;
    if (seen.has(key)) throw new Error("Duplicate resource");
    seen.add(key);
    if (r.resourceType === "Patient") patients.set(key, r);
    else if (r.resourceType === "Medication") medications.set(key, r);
    else {
      const id = reference(
        r.resourceType === "Immunization" ? r.patient : r.subject,
      );
      const list = related.get(id) ?? [];
      list.push(r);
      related.set(id, list);
    }
  }
  for (const [id, list] of related) {
    if (!patients.has(id)) throw new Error("Unresolved patient");
    list.sort((a, b) => a.id.localeCompare(b.id));
  }
  return { patients, medications, related };
}

export function evaluate(
  query: Query,
  resources: Resource[],
  sets: unknown,
): Evaluation {
  const interval = isGapQuery(query)
    ? intervalFor(query.asOf, query.criteria.all[0].months)
    : null;
  const roster = "everyone" in query.population && "everyone" in query.criteria;
  let terminology: Vocabulary | undefined;
  const { patients, medications, related } = indexResources(resources);
  const rows = [...patients.keys()].sort().map((key): Row => {
    const patient = patients.get(key)!;
    const age = ageOn(patient.birthDate, query.asOf);
    const gender = typeof patient.gender === "string" ? patient.gender : null;
    const group =
      query.groupBy === "none"
        ? "all"
        : query.groupBy === "ageBand"
          ? ageBand(age)
          : (gender ?? "missing");
    const evidence = new Map<Resource, string[]>();
    function note(resource: Resource, detail: string) {
      const lines = evidence.get(resource) ?? [];
      if (!lines.includes(detail)) lines.push(detail);
      evidence.set(resource, lines);
    }
    note(patient, "Patient on verified roster");
    const records = related.get(key) ?? [];
    function decide(rule: Leaf): Decision {
      if (rule.kind === "age") {
        const decision = decideAge(age, rule);
        note(patient, decision.detail);
        return decision;
      }
      terminology ??= vocabulary.parse(sets);
      const window = windowFor(rule, query.asOf);
      const scope =
        rule.kind === "condition"
          ? "At " + query.asOf
          : (window.start || "Available history") + " through " + query.asOf;
      const findings: Finding[] = [];
      for (const r of records) {
        if (r.resourceType !== resourceFor[rule.kind]) continue;
        let product: Resource | undefined;
        if (
          rule.kind === "medicationOrder" &&
          r.medicationReference !== undefined
        ) {
          product = medications.get(reference(r.medicationReference));
          if (!product) throw new Error("Unresolved medication");
          note(product, "Resolved product for MedicationRequest/" + r.id);
        }
        const finding = inspectRecord(rule, r, product, terminology, window);
        note(r, scope + " · " + finding.detail);
        findings.push(finding);
      }
      const decision = decideRecords(rule, findings);
      const intent =
        "expect" in rule && rule.expect === "noRecord"
          ? "no qualifying record"
          : "a qualifying record";
      const outcome = {
        yes: "Matched",
        no: "Did not match",
        unknown: "Unclear",
      }[decision.state];
      note(
        patient,
        `Rule for ${rule.set} requires ${intent} · ${scope} · ${outcome}. ${decision.detail}`,
      );
      return decision;
    }
    const population = combine(query.population, decide);
    const criteria = combine(query.criteria, decide);
    let status: Row["status"];
    if (population.state === "unknown") status = "uncertainEligibility";
    else if (population.state === "no") status = "excluded";
    else if (roster) status = "roster";
    else if (criteria.state === "unknown") status = "unclear";
    else if (interval) status = criteria.state === "yes" ? "gap" : "recorded";
    else status = criteria.state === "yes" ? "match" : "miss";
    return {
      id: patient.id,
      age,
      gender,
      group,
      status,
      reason:
        population.state === "yes" && !("everyone" in query.criteria)
          ? criteria.detail
          : population.detail,
      evidence: [...evidence].map(([resource, lines]) =>
        pointer(resource, lines.join(" · ")),
      ),
    };
  });
  return { rows, interval, ...summarize(rows) };
}
