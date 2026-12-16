import { z } from "zod";
import { intervalFor, type Leaf } from "./query";

export type Resource = {
  resourceType: string;
  id: string;
  [key: string]: unknown;
};
type Interval = ReturnType<typeof intervalFor>;

const coding = z.object({ system: z.string().min(1), code: z.string().min(1) });
const codes = z.array(coding).min(1);
export const vocabulary = z.object({
  "diabetes.v1": z.object({ codes }),
  "product.v1": z.object({ codes }),
  "vaccine.v1": z.object({ codes }),
  "hba1c.v1": z.object({ codes, units: codes }),
});
export type Vocabulary = z.infer<typeof vocabulary>;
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

export type Finding = {
  state: "yes" | "no" | "unknown" | "older" | "notGiven";
  detail: string;
};
export type Rule = Exclude<Leaf, { kind: "age" }>;

export const resourceFor = {
  condition: "Condition",
  observation: "Observation",
  medicationOrder: "MedicationRequest",
  immunization: "Immunization",
};

export function windowFor(rule: Rule, asOf: string): Interval {
  if ("months" in rule && rule.months !== undefined)
    return intervalFor(asOf, rule.months);
  return { start: "", endExclusive: intervalFor(asOf, 0).endExclusive };
}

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
// An uncertain date outside the requested interval can be ignored. One
// overlapping the interval must never be used to prove absence.
function dated(
  raw: unknown,
  window: Interval,
  inspect: (day: string) => Finding,
): Finding {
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
  if (!day) return { state: "unknown", detail: "Unclear event date" };
  if (day >= window.endExclusive)
    return { state: "no", detail: "After window (" + day + ")" };
  const result = inspect(day);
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

function order(
  r: Resource,
  product: Resource | undefined,
  sets: Vocabulary,
  day: string,
): Finding {
  if (
    !hasCode(
      product ? product.code : r.medicationCodeableConcept,
      sets["product.v1"].codes,
    )
  )
    return { state: "unknown", detail: "Unrecognized order product on " + day };
  if (
    r.intent !== "order" ||
    (r.status !== "active" && r.status !== "completed")
  )
    return {
      state: "unknown",
      detail: "Unconfirmed Product A order on " + day,
    };
  return {
    state: "yes",
    detail: "Product A order (" + r.status + ") on " + day,
  };
}

function immunization(r: Resource, sets: Vocabulary, day: string): Finding {
  if (!hasCode(r.vaccineCode, sets["vaccine.v1"].codes))
    return { state: "unknown", detail: "Unrecognized vaccine on " + day };
  if (r.status === "completed")
    return { state: "yes", detail: "Vaccine A dose completed on " + day };
  if (r.status === "not-done") {
    const reason = z
      .object({ text: z.string().min(1) })
      .safeParse(r.statusReason);
    return {
      state: "notGiven",
      detail:
        "Dose documented as not given on " +
        day +
        " (" +
        (reason.success
          ? reason.data.text.slice(0, 120)
          : "reason unavailable") +
        ")",
    };
  }
  return { state: "unknown", detail: "Unclear dose status on " + day };
}

export function inspectRecord(
  rule: Rule,
  r: Resource,
  product: Resource | undefined,
  sets: Vocabulary,
  window: Interval,
): Finding {
  if (rule.kind === "condition") return condition(r, sets);
  if (r.status === "entered-in-error")
    return { state: "no", detail: "Record entered in error" };
  if (rule.kind === "medicationOrder") {
    if (
      r.status === "draft" ||
      r.status === "cancelled" ||
      (typeof r.intent === "string" && r.intent !== "order")
    )
      return {
        state: "no",
        detail: "Excluded draft, cancelled or non-order request",
      };
    return dated(r.authoredOn, window, (day) => order(r, product, sets, day));
  }
  if (rule.kind === "immunization")
    return dated(r.occurrenceDateTime, window, (day) =>
      immunization(r, sets, day),
    );
  if (r.status === "cancelled")
    return { state: "no", detail: "Observation cancelled" };
  return dated(r.effectiveDateTime, window, (day) => labResult(r, sets, day));
}
