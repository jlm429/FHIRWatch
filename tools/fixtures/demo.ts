import catalog from "./catalog.json" with { type: "json" };
import type { Resource } from "./snapshot.ts";

// Fixed cycles distribute cases across age bands without a random seed.
// These are synthetic scenarios. Their frequencies have no clinical meaning.
const sets = catalog.sets;
const product = { coding: sets["product.v1"].codes };
const pad = (n: number) => String(n).padStart(2, "0");
function conditionStatus(kind: "ver-status" | "clinical", code: string) {
  return {
    coding: [
      {
        system: "http://terminology.hl7.org/CodeSystem/condition-" + kind,
        code,
      },
    ],
  };
}

function administrativeGender(i: number) {
  if (i % 41 === 0) return "unknown";
  if (i % 29 === 0) return "other";
  return i % 2 ? "male" : "female";
}

// Within each age band, slots below this cut point have confirmed active
// diabetes. The next two slots have provisional and resolved records.
function confirmedSlots(age: number | null) {
  if (age === null) return 8;
  if (age < 18) return 4;
  if (age < 45) return 8;
  if (age < 65) return 13;
  return 18;
}

const orderStatuses = [
  "active",
  "completed",
  "active",
  "completed", // Earlier than the recall window.
  "on-hold",
  "cancelled",
  "active", // Two orders for this person.
];

export function demoResources(): Resource[] {
  const resources: Resource[] = [
    { resourceType: "Medication", id: "demo-product", code: product },
  ];
  for (let i = 1; i <= 250; i++) {
    const id = "D" + String(i).padStart(3, "0");
    const subject = { reference: "Patient/" + id };
    const age = i % 61 === 0 ? null : 2 + ((37 * i) % 90);
    const month = pad(2 + (i % 11));
    const day = pad(1 + (i % 28));
    // Birthdays fall after the January 1 snapshot.
    resources.push({
      resourceType: "Patient",
      id,
      ...(age === null ? {} : { birthDate: `${2025 - age}-${month}-${day}` }),
      ...(i % 53 === 0 ? {} : { gender: administrativeGender(i) }),
    });
    const date = `2025-${pad(1 + (i % 12))}-${pad(2 + (i % 26))}`;
    const threshold = confirmedSlots(age);
    const conditionCase = (13 * i) % 37;
    if (conditionCase <= threshold + 1) {
      resources.push({
        resourceType: "Condition",
        id: "condition-" + id,
        subject,
        code: { coding: sets["diabetes.v1"].codes },
        verificationStatus: conditionStatus(
          "ver-status",
          conditionCase === threshold ? "provisional" : "confirmed",
        ),
        clinicalStatus: conditionStatus(
          "clinical",
          conditionCase > threshold ? "resolved" : "active",
        ),
      });
      // Demonstrate preliminary, older and absent results as well as the
      // first day of the 12-month interval and two results for one person.
      const lab = i % 10;
      if (lab !== 7 && lab !== 9) {
        const result = {
          resourceType: "Observation",
          subject,
          status: lab === 5 ? "preliminary" : "final",
          code: { coding: sets["hba1c.v1"].codes },
          valueQuantity: {
            ...sets["hba1c.v1"].units[0],
            unit: "%",
            value: (55 + (i % 35)) / 10,
          },
        };
        resources.push({
          ...result,
          id: "lab-" + id,
          effectiveDateTime: lab === 6 ? "2025-01-01" : date,
        });
        if (lab === 8)
          resources.push({
            ...result,
            id: "lab-repeat-" + id,
            effectiveDateTime: "2025-01-02",
          });
      }
    }
    const order = i % 11;
    const status = orderStatuses[order];
    if (status) {
      const request = {
        resourceType: "MedicationRequest",
        subject,
        intent: "order",
        status,
      };
      const medication =
        i % 2
          ? { medicationReference: { reference: "Medication/demo-product" } }
          : { medicationCodeableConcept: product };
      resources.push({
        ...request,
        ...medication,
        id: "order-" + id,
        authoredOn: order === 3 ? "2024-12-31" : date,
      });
      if (order === 6)
        resources.push({
          ...request,
          id: "repeat-" + id,
          medicationCodeableConcept: product,
          authoredOn: "2025-01-02",
        });
    }
    const dose = i % 7;
    if (dose <= 4) {
      resources.push({
        resourceType: "Immunization",
        id: "dose-" + id,
        patient: subject,
        vaccineCode: { coding: sets["vaccine.v1"].codes },
        occurrenceDateTime: dose < 4 && i % 19 === 0 ? "2025" : date,
        ...(dose === 4
          ? { status: "not-done", statusReason: { text: "Synthetic deferral" } }
          : { status: "completed" }),
      });
    }
  }
  return resources;
}
