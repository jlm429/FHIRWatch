import { afterEach, expect, it, vi } from "vitest";
import { GET } from "./route";

const metadata = {
  resourceType: "CapabilityStatement",
  fhirVersion: "4.0.1",
  format: ["application/fhir+json"],
  rest: [
    {
      mode: "server",
      resource: [
        "Patient",
        "Condition",
        "Observation",
        "MedicationRequest",
        "Medication",
        "Immunization",
      ].map((type) => ({ type, interaction: [{ code: "search-type" }] })),
    },
  ],
};
const search = { resourceType: "Bundle", type: "searchset", total: 0 };
const request = (headers: Record<string, string> = {}) =>
  new Request("http://localhost:3000/api/ready", {
    headers: { host: "localhost:3000", ...headers },
  });
const probe = vi.fn();
afterEach(() => {
  probe.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("rejects a hospital with a missing population even when its metadata is correct", async () => {
  vi.stubGlobal(
    "fetch",
    probe
      .mockResolvedValueOnce(Response.json(metadata))
      .mockImplementation(() => Response.json(search)),
  );
  const response = await GET(request());
  expect(response.status).toBe(503);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toEqual({ ready: false });
  expect(probe.mock.calls[0]?.[0].toString()).toBe(
    "http://hapi:8080/fhir/metadata",
  );
  expect(probe.mock.calls.length).toBeGreaterThan(1);
  for (const [, options] of probe.mock.calls)
    expect(options).toMatchObject({
      redirect: "error",
      cache: "no-store",
      signal: expect.any(AbortSignal),
    });
});
it.each([
  { host: "untrusted.test" },
  { origin: "http://example.test" },
  { "sec-fetch-site": "cross-site" },
])(
  "rejects untrusted browser context %j before sending requests",
  async (headers) => {
    vi.stubGlobal("fetch", probe);
    expect((await GET(request(headers as Record<string, string>))).status).toBe(
      403,
    );
    expect(probe).not.toHaveBeenCalled();
  },
);
it.each([
  "http://other/fhir",
  "http://hapi:8080/fhir?url=unsafe",
  "http://hapi:8080/other",
])("rejects misconfigured destinations", async (value) => {
  vi.stubEnv("FHIR_BASE_URL", value);
  vi.stubGlobal("fetch", probe);
  expect((await GET(request())).status).toBe(503);
  expect(probe).not.toHaveBeenCalled();
});
it("does not probe patient search if metadata does not support R4", async () => {
  vi.stubGlobal(
    "fetch",
    probe.mockResolvedValueOnce(
      Response.json({ ...metadata, fhirVersion: "5.0.0" }),
    ),
  );
  expect((await GET(request())).status).toBe(503);
  expect(probe).toHaveBeenCalledTimes(1);
});
it.each([
  ["HTTP error", () => Response.json(search, { status: 503 })],
  [
    "error outcome inside a successful searchset",
    () =>
      Response.json({
        ...search,
        entry: [
          {
            resource: {
              resourceType: "OperationOutcome",
              issue: [{ severity: "error" }],
            },
          },
        ],
      }),
  ],
  ["HTML", () => new Response(JSON.stringify(search))],
  [
    "malformed JSON",
    () =>
      new Response("oops", {
        headers: { "content-type": "application/fhir+json" },
      }),
  ],
  [
    "oversized",
    () =>
      Response.json({ ...search, description: "a".repeat(4 * 1024 * 1024) }),
  ],
  ["error bundle", () => Response.json({ resourceType: "OperationOutcome" })],
  [
    "incorrect bundle type",
    () => Response.json({ ...search, type: "history" }),
  ],
  [
    "network failure",
    () => {
      throw new Error("private diagnostics");
    },
  ],
] as const)(
  "fails closed on %s without leaking FHIR content",
  async (_, reply) => {
    vi.stubGlobal(
      "fetch",
      probe
        .mockResolvedValueOnce(Response.json(metadata))
        .mockImplementationOnce(reply),
    );
    const response = await GET(request({ origin: "http://localhost:3000" }));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ready: false });
    expect(probe).toHaveBeenCalledTimes(2);
  },
);
