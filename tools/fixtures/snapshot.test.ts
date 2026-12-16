import { afterEach, expect, it, vi } from "vitest";
import { verify, type Resource } from "./snapshot.ts";
import { seed } from "./loader.ts";
import { getMetadata } from "./transport.ts";

const base = "http://hapi:8080/fhir";
const patient = { resourceType: "Patient", id: "P1" };
const other = { ...patient, id: "P2" };
const medication = { resourceType: "Medication", id: "M1" };
const order = {
  resourceType: "MedicationRequest",
  id: "R1",
  subject: { reference: "Patient/P1" },
  medicationReference: { reference: "Medication/M1" },
};
const fixture = [order, patient, medication];
const meta = { versionId: "1", lastUpdated: "2026-01-01T00:00:00Z" };

function page(resources: Resource[], next?: string) {
  return {
    resourceType: "Bundle",
    type: "searchset",
    total: resources.length,
    ...(next && { link: [{ relation: "next", url: next }] }),
    entry: resources.map((r) => ({ resource: { meta, ...r } })),
  };
}

// Simulate HAPI's persistent state at the HTTP boundary, including interrupted writes.
function hospital(...stored: Resource[]) {
  const writes: string[][] = [];
  const send = vi.fn<typeof fetch>(async (url, options) => {
    const { pathname, searchParams } = new URL(String(url));
    if (options?.method === "POST") {
      const { entry } = JSON.parse(String(options.body)) as {
        entry: {
          resource: Resource;
          request: { url: string; method: string };
        }[];
      };
      writes.push(
        entry.map(({ request }) => request.method + " " + request.url),
      );
      stored.push(...entry.map(({ resource }) => resource));
      return Response.json({
        resourceType: "Bundle",
        type: "transaction-response",
        entry: entry.map(({ request }) => ({
          response: {
            status: "201 Created",
            location: request.url + "/_history/1",
          },
        })),
      });
    }
    const ids = searchParams.get("_id")?.split(",");
    return Response.json(
      page(
        stored.filter(
          (r) =>
            pathname === "/fhir/" + r.resourceType &&
            (!ids || ids.includes(r.id)),
        ),
      ),
    );
  });
  vi.stubGlobal("fetch", send);
  return { send, writes };
}
afterEach(() => vi.unstubAllGlobals());

it("creates dependencies before orders and never rewrites on replay", async () => {
  const { send, writes } = hospital();
  await seed(fixture);
  await seed(fixture);
  expect(writes.flat()).toEqual([
    "PUT Patient/P1",
    "PUT Medication/M1",
    "PUT MedicationRequest/R1",
  ]);
  expect(writes.at(-1)).toEqual(["PUT MedicationRequest/R1"]);
  for (const [url, options] of send.mock.calls) {
    expect(options?.signal).toBeInstanceOf(AbortSignal);
    expect(options?.redirect).toBe("error");
    expect(options?.cache).toBe("no-store");
    if (options?.body) expect(String(url)).toBe(base);
  }
});

it("resumes a partial seed by writing only confirmed missing resources", async () => {
  const { writes } = hospital(patient, medication);
  await seed(fixture);
  expect(writes).toEqual([["PUT MedicationRequest/R1"]]);
});

it("checks missing IDs independently before writing into a stale search", async () => {
  const { writes, send } = hospital(patient);
  send.mockResolvedValueOnce(Response.json(page([])));
  await expect(seed(fixture)).rejects.toThrow();
  expect(writes).toHaveLength(0);
});

it.each([
  { ...patient, active: false },
  { ...patient, meta: { ...meta, versionId: "2" } },
  { ...patient, meta: { ...meta, tag: [{ code: "extra" }] } },
  { resourceType: "Immunization", id: "extra" },
])(
  "rejects extra data or unexpected revisions before writing",
  async (unexpected) => {
    const { writes } = hospital(unexpected);
    await expect(seed(fixture)).rejects.toThrow();
    expect(writes).toHaveLength(0);
  },
);

it.each(
  [
    [patient, patient],
    [{ ...patient, id: "1234" }],
    [{ ...patient, id: ".." }],
    [{ ...patient, contained: [other] }],
    [{ ...patient, link: [{ other: { reference: "Patient/P3" } }] }],
    [{ ...patient, link: [{ other: { identifier: { value: "unknown" } } }] }],
    [
      patient,
      {
        resourceType: "Immunization",
        id: "I1",
        patient: { reference: "#contained" },
      },
    ],
    [patient, order],
    [
      patient,
      medication,
      { ...order, subject: { identifier: { value: "missing" } } },
    ],
    [
      patient,
      medication,
      { ...order, subject: { reference: "Medication/M1" } },
    ],
    [
      patient,
      medication,
      { ...order, subject: { reference: "https://invalid.test/Patient/P1" } },
    ],
  ].map((resources) => ({ resources })),
)("rejects invalid fixture graphs before connecting", async ({ resources }) => {
  const { send } = hospital();
  await expect(seed(resources)).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
});

it("follows opaque next links on short pages and verifies all six types without writes", async () => {
  const { send, writes } = hospital();
  const next = base + "?_getpages=example&_getpagesoffset=1";
  send
    .mockResolvedValueOnce(Response.json({ ...page([other], next), total: 2 }))
    .mockResolvedValueOnce(Response.json({ ...page([patient]), total: 2 }));
  await verify([patient, other]);
  expect(String(send.mock.calls[1]?.[0])).toBe(next);
  expect(
    send.mock.calls.map(([url]) => new URL(String(url)).pathname).sort(),
  ).toEqual([
    "/fhir",
    "/fhir/Condition",
    "/fhir/Immunization",
    "/fhir/Medication",
    "/fhir/MedicationRequest",
    "/fhir/Observation",
    "/fhir/Patient",
  ]);
  expect(writes).toHaveLength(0);
});

it.each([
  "https://hapi:8080/fhir?x=1",
  "http://bad.test/fhir?x=1",
  "http://name@hapi:8080/fhir?x=1",
  "/fhir2?x=1",
  "/fhir/../fhir?x=1",
  "/fhir/%2e%2e/fhir?x=1",
  "/fhir/Patient/other?x=1",
  "/fhir?x=1#fragment",
  "//bad.test/fhir?x=1",
])("refuses an unsafe next link %s", async (url) => {
  const { send } = hospital();
  send.mockResolvedValueOnce(Response.json(page([patient], url)));
  await expect(verify([patient])).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(1);
});

it("stops cyclic pagination before fetching a page twice", async () => {
  const { send } = hospital();
  send.mockImplementation(async () =>
    Response.json(page([], "/fhir?loop=yes")),
  );
  await expect(verify([patient])).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(2);
});

it.each([
  { ...page([]), total: 1 },
  { ...page([]), total: undefined },
  { ...page([]), type: "collection" },
  {
    ...page([]),
    entry: [
      {
        search: { mode: "outcome" },
        resource: { resourceType: "OperationOutcome" },
      },
    ],
  },
  { ...page([]), link: [{ relation: "next" }] },
  { ...page([]), entry: {} },
  page([patient, patient]),
  page([medication]),
])("rejects malformed or truncated pages before writing", async (bundle) => {
  const { send, writes } = hospital();
  send.mockResolvedValueOnce(Response.json(bundle));
  await expect(seed(fixture)).rejects.toThrow();
  expect(writes).toHaveLength(0);
});

it("rejects silent truncation even if the reported total agrees", async () => {
  hospital(patient);
  await expect(verify([patient, other])).rejects.toThrow();
});

it("reads capability metadata only at the pinned endpoint", async () => {
  const { send } = hospital();
  send.mockResolvedValueOnce(
    Response.json({ resourceType: "CapabilityStatement" }),
  );
  expect(await getMetadata()).toMatchObject({
    resourceType: "CapabilityStatement",
  });
  expect(String(send.mock.calls[0]?.[0])).toBe(base + "/metadata");
});

it.each([
  new Response(null, { status: 503 }),
  new Response("sensitive-error-detail", {
    headers: { "Content-Type": "application/json" },
  }),
  new Response("{}", { headers: { "Content-Type": "text/html" } }),
  Response.json({ value: "x".repeat(4 * 1024 * 1024) }),
])(
  "fails closed on unsuccessful, malformed or oversized responses",
  async (response) => {
    hospital().send.mockResolvedValueOnce(response);
    await expect(getMetadata()).rejects.toThrow(/^FHIR/);
  },
);

it("counts a new cursor against the page budget even on an empty page", async () => {
  const { send } = hospital();
  let n = 0;
  send.mockImplementation(async () =>
    Response.json(page([], "?cursor=" + ++n)),
  );
  await expect(verify([patient])).rejects.toThrow();
  expect(n).toBe(300);
});

it("discards unexpected content without reading the remainder", async () => {
  const cancel = vi.fn();
  hospital().send.mockResolvedValueOnce(
    new Response(new ReadableStream({ cancel }), { status: 500 }),
  );
  await expect(getMetadata()).rejects.toThrow();
  expect(cancel).toHaveBeenCalledOnce();
});

it("suppresses network error details from metadata reads", async () => {
  hospital().send.mockRejectedValueOnce(new Error("private upstream error"));
  await expect(getMetadata()).rejects.toThrow(/^FHIR request failed$/);
});

it("checks every receipt, including errors alongside successful statuses", async () => {
  const { send, writes } = hospital();
  const answer = send.getMockImplementation()!;
  send.mockImplementation(async (url, options) => {
    const response = await answer(url, options);
    if (options?.method !== "POST") return response;
    const receipt = (await response.json()) as {
      entry: { response: Record<string, unknown> }[];
    };
    if (receipt.entry.length === 2)
      receipt.entry[1]!.response.outcome = {
        resourceType: "OperationOutcome",
        issue: [{ severity: "error" }],
      };
    return Response.json(receipt);
  });
  await expect(seed([patient, other, medication])).rejects.toThrow();
  expect(writes).toHaveLength(1);
});

it("recovers after a committed transaction loses its receipt", async () => {
  const { send, writes } = hospital();
  const answer = send.getMockImplementation()!;
  send.mockImplementation(async (url, options) => {
    const response = await answer(url, options);
    if (options?.method === "POST")
      throw new Error("private transport diagnostics");
    return response;
  });
  await expect(seed(fixture)).rejects.toThrow(/^FHIR transaction failed$/);
  send.mockImplementation(answer);
  await seed(fixture);
  expect(writes.flat()).toEqual([
    "PUT Patient/P1",
    "PUT Medication/M1",
    "PUT MedicationRequest/R1",
  ]);
});

it("requires a full successful read-back after a valid receipt", async () => {
  const { send } = hospital();
  send.mockImplementation(async (_, options) =>
    Response.json(
      options?.method === "POST"
        ? {
            resourceType: "Bundle",
            type: "transaction-response",
            entry: [
              {
                response: {
                  status: "201 Created",
                  location: base + "/Patient/P1/_history/1",
                },
              },
            ],
          }
        : page([]),
    ),
  );
  await expect(seed([patient])).rejects.toThrow();
});
