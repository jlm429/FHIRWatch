import assert from "node:assert/strict";

// No dependency on the web service, host ports, or a configurable remote write target.
const base = "http://hapi:8080/fhir";
const type = "application/fhir+json";
const patient = {
  resourceType: "Patient",
  id: "fw-m1-patient",
  name: [{ family: "Synthetic-M1" }],
};
const condition = {
  resourceType: "Condition",
  id: "fw-m1-condition",
  code: { text: "Synthetic M1 connectivity check" },
  subject: { reference: "Patient/fw-m1-patient" },
};

function request(path: string, body?: string) {
  return fetch(base + path, {
    headers: { Accept: type, "Content-Type": type },
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    ...(body && { method: "POST", body }),
  });
}

export async function probe(mode: string) {
  assert(mode === "create" || mode === "verify");
  const entry = [patient, condition].map((resource) => ({
    resource,
    request: { method: "PUT", url: resource.resourceType + "/" + resource.id },
  }));
  // Only bootstrap a fresh pair on a single-writer test stack. Never repair or
  // replace existing or partial data. A replay must succeed without writing.
  const existing = await Promise.all(
    entry.map((item) => request("/" + item.request.url)),
  );
  if (mode === "create" && existing.every((r) => r.status === 404)) {
    const transaction = await request(
      "",
      JSON.stringify({ resourceType: "Bundle", type: "transaction", entry }),
    );
    assert.equal(transaction.status, 200);
    assert.partialDeepStrictEqual(await transaction.json(), {
      resourceType: "Bundle",
      type: "transaction-response",
      entry: entry.map(() => ({ response: { status: "201 Created" } })),
    });
  } else {
    for (const [index, response] of existing.entries()) {
      assert.equal(response.status, 200);
      assert.partialDeepStrictEqual(
        await response.json(),
        entry[index]?.resource,
      );
    }
  }
  for (const [path, resource] of [
    ["/Patient?_id=" + patient.id, patient],
    [
      "/Condition?subject=" + encodeURIComponent(condition.subject.reference),
      condition,
    ],
  ] as const) {
    const result = await request(path);
    assert.equal(result.status, 200);
    assert.partialDeepStrictEqual(await result.json(), {
      resourceType: "Bundle",
      type: "searchset",
      entry: [{ resource }],
    });
  }
}

export async function runProbe(mode = "verify") {
  try {
    await probe(mode);
    console.log("Synthetic patient and linked condition verified via FHIR R4.");
    return 0;
  } catch {
    // Assertion messages can include resource bodies.
    console.error(
      "FHIR probe failed. Check stack readiness, mode and the isolated test volume.",
    );
    return 1;
  }
}

if (import.meta.main) process.exitCode = await runProbe(process.argv[2]);
