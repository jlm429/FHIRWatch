import { afterEach, expect, it, vi } from "vitest";
import { probe, runProbe } from "./probe";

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
const missing = () => new Response(null, { status: 404 });
const result = (resource: unknown) =>
  Response.json({
    resourceType: "Bundle",
    type: "searchset",
    entry: [{ resource }],
  });
const receipt = (status: string) =>
  Response.json({
    resourceType: "Bundle",
    type: "transaction-response",
    entry: ["201 Created", status].map((status) => ({ response: { status } })),
  });
function hospital(...responses: Response[]) {
  const send = vi.fn<typeof fetch>();
  for (const response of responses) send.mockResolvedValueOnce(response);
  vi.stubGlobal("fetch", send);
  return send;
}
afterEach(() => vi.unstubAllGlobals());

it("creates two linked synthetic resources atomically and searches by patient reference", async () => {
  const send = hospital(
    missing(),
    missing(),
    receipt("201 Created"),
    result(patient),
    result(condition),
  );
  await probe("create");
  const base = "http://hapi:8080/fhir";
  expect(send.mock.calls.map(([url]) => url)).toEqual([
    base + "/Patient/fw-m1-patient",
    base + "/Condition/fw-m1-condition",
    base,
    base + "/Patient?_id=fw-m1-patient",
    base + "/Condition?subject=Patient%2Ffw-m1-patient",
  ]);
  for (const [, opts] of send.mock.calls) {
    expect(opts?.redirect).toBe("error");
    expect(opts?.signal).toBeInstanceOf(AbortSignal);
  }
  const write = send.mock.calls[2]?.[1];
  expect(write?.method).toBe("POST");
  expect(JSON.parse(String(write?.body))).toMatchObject({
    resourceType: "Bundle",
    type: "transaction",
    entry: [
      {
        resource: patient,
        request: { method: "PUT", url: "Patient/fw-m1-patient" },
      },
      {
        resource: condition,
        request: { method: "PUT", url: "Condition/fw-m1-condition" },
      },
    ],
  });
});
it.each(["create", "verify"])(
  "does not write when the probe exists during %s",
  async (mode) => {
    const send = hospital(
      Response.json(patient),
      Response.json(condition),
      result(patient),
      result(condition),
    );
    await probe(mode);
    expect(send.mock.calls.every(([, opts]) => !opts?.body)).toBe(true);
  },
);
it.each([
  ["verify", missing(), missing()],
  ["create", missing(), Response.json(condition)],
  ["create", Response.json({ ...patient, name: [] }), Response.json(condition)],
  ["create", new Response(null, { status: 503 }), missing()],
] as const)(
  "fails safely if %s preconditions fail",
  async (mode, first, second) => {
    const send = hospital(first, second);
    await expect(probe(mode)).rejects.toThrow();
    expect(send.mock.calls.every(([, opts]) => !opts?.body)).toBe(true);
  },
);
it("rejects a partial transaction on HTTP 200 before searching", async () => {
  const send = hospital(
    missing(),
    missing(),
    receipt("400 Bad Request"),
    result(patient),
    result(condition),
  );
  await expect(probe("create")).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(3);
});
it("rejects a broken relationship", async () => {
  hospital(
    Response.json(patient),
    Response.json(condition),
    result(patient),
    result({ ...condition, subject: { reference: "Patient/other" } }),
  );
  await expect(probe("verify")).rejects.toThrow();
});
it("rejects unknown modes before connecting", async () => {
  const send = hospital();
  await expect(probe("typo")).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
});

it("defaults to read-only verification, returns a failing status and hides unexpected data", async () => {
  const send = hospital(
    Response.json({ ...patient, id: "synthetic-mismatch" }),
    Response.json(condition),
  );
  const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    expect(await runProbe()).toBe(1);
    expect(errors).toHaveBeenCalledOnce();
    expect(JSON.stringify(errors.mock.calls)).not.toContain(
      "synthetic-mismatch",
    );
    expect(send.mock.calls.every(([, opts]) => !opts?.body)).toBe(true);
  } finally {
    errors.mockRestore();
  }
});
