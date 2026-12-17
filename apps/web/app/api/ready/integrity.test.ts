import { afterEach, expect, it, vi } from "vitest";
import { GET } from "./route";
import { GET as catalog } from "../catalog/route";
import { verify } from "../../../../../tools/fixtures/snapshot";
import { getMetadata } from "../../../../../tools/fixtures/transport";
vi.mock("../../../../../tools/fixtures/snapshot", () => ({ verify: vi.fn() }));
vi.mock("../../../../../tools/fixtures/transport", () => ({
  getMetadata: vi.fn(),
}));
const request = new Request("http://localhost:3000/api/catalog", {
  headers: { host: "localhost:3000" },
});
const metadata = {
  resourceType: "CapabilityStatement",
  fhirVersion: "4.0.1",
  format: ["json"],
  rest: [
    {
      mode: "server",
      resource: [
        "Patient",
        "Condition",
        "Medication",
        "MedicationRequest",
        "Observation",
        "Immunization",
      ].map((type) => ({ type, interaction: [{ code: "search-type" }] })),
    },
  ],
};
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});
it("serves versioned presets only after verifying the full snapshot", async () => {
  vi.stubEnv("FHIRWATCH_PROFILE", "curated");
  vi.mocked(getMetadata).mockResolvedValue(metadata);
  const r = await catalog(request);
  expect(r.status).toBe(200);
  expect(r.headers.get("cache-control")).toBe("no-store");
  const body = await r.json();
  expect(body.presets).toHaveLength(6);
  expect(body.dataset).toMatchObject({
    patients: 12,
    revision: "curated.v1",
    historyStart: "2024-01-01",
  });
  expect(verify).toHaveBeenCalledOnce();
  expect(JSON.stringify(body)).not.toContain('"resourceType"');
});
it("does not leak a partially verified catalog or stale readiness", async () => {
  vi.mocked(getMetadata).mockResolvedValue(metadata);
  vi.mocked(verify).mockRejectedValue(new Error("sensitive upstream failure"));
  for (const handler of [GET, catalog]) {
    const r = await handler(request);
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ ready: false });
  }
  expect(verify).toHaveBeenCalledTimes(2);
});
it("requires JSON and search support beyond Patient", async () => {
  vi.mocked(getMetadata)
    .mockResolvedValueOnce({ ...metadata, format: ["xml"] })
    .mockResolvedValueOnce({
      ...metadata,
      rest: [
        { mode: "server", resource: metadata.rest[0]!.resource.slice(0, 1) },
      ],
    });
  expect((await GET(request)).status).toBe(503);
  expect((await GET(request)).status).toBe(503);
  expect(verify).not.toHaveBeenCalled();
});
it("advertises Gemma only when explicitly enabled on a supported profile", async () => {
  vi.mocked(getMetadata).mockResolvedValue(metadata);
  for (const [mode, profile, enabled] of [
    ["0", "curated", false],
    ["1", "curated", true],
    ["1", "synthea", false],
  ] as const) {
    vi.stubEnv("FHIRWATCH_GEMMA", mode);
    vi.stubEnv("FHIRWATCH_PROFILE", profile);
    expect((await (await catalog(request)).json()).gemmaEnabled).toBe(enabled);
  }
});
