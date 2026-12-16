import { afterEach, expect, it, vi } from "vitest";
import { scan, type Trace } from "./scan.ts";
import { base, budget } from "./transport.ts";
import { search, type Resource } from "./snapshot.ts";

const selected = ["Patient", "Condition", "Observation"];
const capability = {
  resourceType: "CapabilityStatement",
  fhirVersion: "4.0.1",
  format: ["json"],
  rest: [
    {
      mode: "server",
      resource: selected.map((type) => ({
        type,
        interaction: [{ code: "search-type" }],
      })),
    },
  ],
};
const one = { resourceType: "Patient", id: "A" };
const two = { resourceType: "Patient", id: "B" };
const condition = {
  resourceType: "Condition",
  id: "C",
  subject: { reference: "Patient/A" },
};
const test = {
  resourceType: "Observation",
  id: "D",
  subject: { reference: "Patient/B" },
};
const seed = [one, two, condition, test];
const meta = { versionId: "1", lastUpdated: "2026-01-01T00:00:00Z" };

function page(entries: Resource[], total = entries.length, next?: string) {
  return Response.json({
    resourceType: "Bundle",
    type: "searchset",
    total,
    entry: entries.map((r) => ({ resource: { meta, ...r } })),
    ...(next && { link: [{ relation: "next", url: next }] }),
  });
}
function hospital(...responses: Response[]) {
  const send = vi.fn<typeof fetch>(async () => {
    const response = responses.shift();
    if (!response) throw new Error("unexpected request");
    return response;
  });
  vi.stubGlobal("fetch", send);
  return send;
}
const signal = new AbortController().signal;
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("preflights the selected types and reads only the requested collections, retaining source metadata", async () => {
  const send = hospital(
    Response.json(capability),
    page([one], 2, "?cursor=abc"),
    page([one, two], 2),
    page([condition]),
    page([test]),
  );
  const ledger: Trace[] = [];
  const found = await scan(seed, selected, signal, (entry) =>
    ledger.push(entry),
  );
  expect(found).toHaveLength(4);
  expect(found.every((r) => r.meta !== undefined)).toBe(true);
  expect(ledger).toEqual([
    { resource: "Patient", pages: 1, records: 1 },
    { resource: "Patient", pages: 2, records: 2 },
    { resource: "Condition", pages: 1, records: 1 },
    { resource: "Observation", pages: 1, records: 1 },
  ]);
  expect(send.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual(
    [
      "/fhir/metadata",
      "/fhir/Patient",
      "/fhir/Patient",
      "/fhir/Condition",
      "/fhir/Observation",
    ],
  );
  for (const [url, options] of send.mock.calls) {
    expect(String(url).startsWith(base + "/")).toBe(true);
    expect(options).toMatchObject({
      method: "GET",
      redirect: "error",
      cache: "no-store",
    });
  }
});

it("limits a roster to Patient, taking the returned records from the verified responses", async () => {
  const send = hospital(Response.json(capability), page([two, one]));
  const rows = await scan(seed, ["Patient"], signal, vi.fn());
  expect(rows).toHaveLength(2);
  expect(
    rows.every((r) => r.resourceType === "Patient" && r.meta !== undefined),
  ).toBe(true);
  expect(send).toHaveBeenCalledTimes(2);
});

it("rejects a truncated last collection even when the reported total agrees with the empty response", async () => {
  const send = hospital(
    Response.json(capability),
    page([one, two]),
    page([condition]),
    page([]),
  );
  await expect(scan(seed, selected, signal, vi.fn())).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(4);
});

it.each(
  [
    [{ ...one, active: false }, two],
    [one, two, { ...one, meta: { ...meta, versionId: "2" } }],
    [one, two, { ...one, id: "X" }],
    [
      one,
      two,
      { ...one, meta: { ...meta, lastUpdated: "2026-01-02T00:00:00Z" } },
    ],
  ].map((data) => ({ data })),
)("rejects altered, extra or conflicting reads (%#)", async ({ data }) => {
  hospital(Response.json(capability), page(data));
  await expect(scan(seed, ["Patient"], signal, vi.fn())).rejects.toThrow();
});

it("rejects a dangling subject and unsupported targets before connecting", async () => {
  const send = hospital();
  await expect(scan([one, test], selected, signal, vi.fn())).rejects.toThrow();
  await expect(
    scan(seed, ["Patient", "../Binary"], signal, vi.fn()),
  ).rejects.toThrow();
  vi.stubEnv("FHIR_BASE_URL", "http://other.invalid/fhir");
  await expect(scan(seed, selected, signal, vi.fn())).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
});

it("rejects unsupported metadata without scanning", async () => {
  const send = hospital(Response.json({ ...capability, format: ["xml"] }));
  await expect(scan(seed, selected, signal, vi.fn())).rejects.toThrow();
  expect(send).toHaveBeenCalledOnce();
});

it("honors cancellation before preflight and after a page", async () => {
  const send = hospital(Response.json(capability), page([one], 2, "?more=1"));
  await expect(
    scan(seed, selected, AbortSignal.abort(), vi.fn()),
  ).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
  const controller = new AbortController();
  await expect(
    scan(seed, selected, controller.signal, () => controller.abort()),
  ).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(2);
});

function transient(status: number, after = "0") {
  return new Response(null, { status, headers: { "Retry-After": after } });
}

it("retries transient responses twice per run without duplicate progress", async () => {
  const send = hospital(
    transient(503),
    Response.json(capability),
    transient(429),
    page([one, two]),
  );
  const progress = vi.fn();
  await scan(seed, ["Patient"], signal, progress);
  expect(send).toHaveBeenCalledTimes(4);
  expect(progress).toHaveBeenCalledOnce();
});

it("bounds retries across resources and metadata", async () => {
  const send = hospital(
    transient(503),
    Response.json(capability),
    transient(429),
    transient(503),
    page([one, two]),
  );
  await expect(scan(seed, ["Patient"], signal, vi.fn())).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(4);
});

it("recovers after a transient connection failure", async () => {
  const send = hospital(Response.json(capability), page([one, two]));
  send.mockRejectedValueOnce(new TypeError("upstream unavailable"));
  await scan(seed, ["Patient"], signal, vi.fn());
  expect(send).toHaveBeenCalledTimes(3);
});

it.each([transient(400), transient(429, "99999999"), transient(307)])(
  "avoids retries on permanent failure or an infeasible delay (%#)",
  async (response) => {
    const send = hospital(response);
    await expect(scan(seed, ["Patient"], signal, vi.fn())).rejects.toThrow();
    expect(send).toHaveBeenCalledOnce();
  },
);

it("interrupts a pending Retry-After delay on cancellation", async () => {
  const send = hospital(transient(503, "10"));
  const controller = new AbortController();
  const run = scan(seed, ["Patient"], controller.signal, vi.fn());
  setTimeout(() => controller.abort(), 10);
  await expect(run).rejects.toThrow();
  expect(send).toHaveBeenCalledOnce();
});

it("charges raw records, including duplicates, across pages and types", async () => {
  const limits = budget();
  limits.records = 2;
  hospital(page([one]), page([condition, condition]));
  await search("Patient", limits);
  await expect(search("Condition", limits)).rejects.toThrow();
});

it("charges decoded bytes across page boundaries and cancels an oversized stream", async () => {
  const limits = budget();
  const first = page([one], 2, "?cursor=next");
  const bytes = (await first.clone().arrayBuffer()).byteLength;
  limits.remaining = bytes + 4;
  const cancel = vi.fn();
  const second = new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("12345"));
      },
      cancel,
    }),
    { headers: { "Content-Type": "application/fhir+json" } },
  );
  hospital(first, second);
  await expect(search("Patient", limits)).rejects.toThrow();
  expect(cancel).toHaveBeenCalledOnce();
});

it("uses the shared HTTP request limit for retries", async () => {
  const limits = budget();
  limits.pages = 1;
  limits.retries = 2;
  const send = hospital(transient(503), page([one]));
  await expect(search("Patient", limits)).rejects.toThrow();
  expect(send).toHaveBeenCalledOnce();
});

it("rejects a Retry-After HTTP date beyond the run deadline", async () => {
  const send = hospital(
    transient(429, new Date(Date.now() + 60_000).toUTCString()),
  );
  await expect(scan(seed, ["Patient"], signal, vi.fn())).rejects.toThrow();
  expect(send).toHaveBeenCalledOnce();
});

it("does not chase a cursor or mark progress after a malformed page", async () => {
  const send = hospital(
    Response.json(capability),
    page([one], 2, "/fhir/../fhir?cursor=x"),
  );
  const progress = vi.fn();
  await expect(scan(seed, ["Patient"], signal, progress)).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(2);
  expect(progress).not.toHaveBeenCalled();
});
