import { afterEach, expect, it, vi } from "vitest";
import { profile } from "../../../../../tools/fixtures/profile";
import { POST } from "./route";

const origin = "http://localhost:3000";
const { resources, catalog, summary } = profile("curated");
const gap = catalog.presets.find((p) => p.id === "hba1cGap")!.query;
const roster = {
  version: 1,
  asOf: summary.asOf,
  population: { everyone: true },
  criteria: { everyone: true },
  groupBy: "none",
};
function post(
  value: unknown = gap,
  headers: Record<string, string> = {},
  signal?: AbortSignal,
) {
  return POST(
    new Request(origin + "/api/runs", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin,
        "content-type": "application/json",
        ...headers,
      },
      body: typeof value === "string" ? value : JSON.stringify(value),
      ...(signal ? { signal } : {}),
    }),
  );
}
function hospital(truncated = false) {
  const read = vi.fn(async (url: string) => {
    const type = new URL(url).pathname.split("/").at(-1);
    if (type === "metadata")
      return Response.json({
        resourceType: "CapabilityStatement",
        fhirVersion: "4.0.1",
        format: ["json"],
        rest: [
          {
            mode: "server",
            resource: ["Patient", "Observation", "Condition"].map((type) => ({
              type,
              interaction: [{ code: "search-type" }],
            })),
          },
        ],
      });
    const matches = resources.filter((r) => r.resourceType === type);
    if (truncated && type === "Observation") matches.pop();
    const entry = matches.map((r) => ({
      search: { mode: "match" },
      resource: {
        ...r,
        meta: { versionId: "1", lastUpdated: "2026-01-01T00:00:00Z" },
      },
    }));
    return Response.json({
      resourceType: "Bundle",
      type: "searchset",
      total: entry.length,
      entry,
    });
  });
  vi.stubGlobal("fetch", read);
  return read;
}
async function events(response: Response) {
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toContain(
    "application/x-ndjson",
  );
  expect(response.headers.get("cache-control")).toContain("no-store");
  return (await response.text())
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it("scans only patients for a roster, then streams a repeatable verified query", async () => {
  const read = hospital();
  const first = await events(await post(roster));
  expect(read).toHaveBeenCalledTimes(2);
  expect(first.at(-1).result.rows).toHaveLength(12);
  const frames = await events(await post());
  expect(frames.slice(0, -1).every((frame) => frame.type === "progress")).toBe(
    true,
  );
  expect(new Set(frames.map((f) => f.runId)).size).toBe(1);
  const success = frames.at(-1);
  expect(success.type).toBe("success");
  const result = success.result;
  expect(result.eligible).toBe(6);
  expect(result.matched).toBe(2);
  expect(result.unknown).toBe(2);
  expect(result.trace.map((e: { resource: string }) => e.resource)).toEqual([
    "Patient",
    "Condition",
    "Observation",
  ]);
  expect(result.datasetDigest).toBe(summary.digest);
  expect(result.terminologyDigest).toBe(catalog.terminologyDigest);
  expect(result.queryDigest).toMatch(/^[a-f0-9]{64}$/);
  const repeat = (await events(await post())).at(-1).result;
  expect(repeat.runId).not.toBe(result.runId);
  expect(repeat.queryDigest).toBe(result.queryDigest);
  expect(JSON.stringify(repeat.rows) === JSON.stringify(result.rows)).toBe(
    true,
  );
});
it("reports a failed first Patient page as a search with zero verified pages", async () => {
  const read = hospital();
  const original = read.getMockImplementation()!;
  read.mockImplementation(async (url) =>
    new URL(url).pathname.endsWith("/Patient")
      ? new Response(null, { status: 400 })
      : original(url),
  );
  const frames = await events(await post());
  expect(frames.some((frame) => "result" in frame)).toBe(false);
  expect(
    frames.map(({ type, stage, pages, trace }) => ({
      type,
      stage,
      pages,
      trace,
    })),
  ).toEqual([
    { type: "progress", stage: "preflight", pages: 0, trace: [] },
    { type: "progress", stage: "search", pages: 0, trace: [] },
    { type: "failure", stage: "search", pages: 0, trace: [] },
  ]);
});
it("returns a failure without a result even when a silent truncation has a consistent total", async () => {
  hospital(true);
  const frames = await events(await post());
  expect(frames.at(-1)).toMatchObject({
    type: "failure",
    code: "INCOMPLETE",
    stage: "search",
  });
  expect(frames.some((frame) => "result" in frame)).toBe(false);
  expect(JSON.stringify(frames)).not.toMatch(
    /subject|_getpages|hapi:|reference|evidence/,
  );
});
it("rejects unwanted origins, invalid input and unsupported presets before a read", async () => {
  const read = hospital();
  for (const headers of [
    { host: "remote.example" },
    { origin: "http://remote.example" },
    { origin: "" },
    { "sec-fetch-site": "cross-site" },
  ]) {
    expect((await post(gap, headers as Record<string, string>)).status).toBe(
      403,
    );
  }
  expect((await post(gap, { "content-type": "text/plain" })).status).toBe(415);
  expect((await post(" ".repeat(16385))).status).toBe(413);
  for (const body of [
    "{",
    "[".repeat(1000) + "]".repeat(1000),
    { ...gap, url: "private invalid field" },
    { ...gap, asOf: "2001-01-01" },
  ]) {
    const response = await post(body);
    expect(response.status).toBe(400);
    const detail = await response.json();
    expect(detail.issues[0]).toHaveProperty("path");
    expect(JSON.stringify(detail)).not.toContain("private invalid field");
  }
  vi.stubEnv("FHIRWATCH_PROFILE", "synthea");
  expect((await post()).status).toBe(400);
  expect(read).not.toHaveBeenCalled();
});
it("allows a single active run, releases the slot on disconnect and never forwards upstream diagnostics", async () => {
  const abort = new AbortController();
  vi.stubGlobal(
    "fetch",
    vi.fn(
      (_url: string, { signal }: { signal: AbortSignal }) =>
        new Promise((_, reject) => {
          signal.addEventListener(
            "abort",
            () => reject(new Error("private upstream detail")),
            { once: true },
          );
        }),
    ),
  );
  const active = await post(roster, {}, abort.signal);
  const busy = await post();
  expect(busy.status).toBe(429);
  expect(busy.headers.has("retry-after")).toBe(true);
  abort.abort();
  expect(await active.text()).not.toMatch(/private|success/);
  hospital();
  expect((await events(await post(roster))).at(-1).type).toBe("success");
});

it("publishes only an intact response for the requested snapshot and query", async () => {
  const { runQuery } = await import("../../run-client");
  const { gapQuery } = await import("@fhirwatch/domain");
  hospital();
  const raw = await (await post()).text();
  const signal = new AbortController().signal;
  const source = {
    dataset: summary,
    gap: true,
    terminologyDigest: catalog.terminologyDigest,
  };
  const fetchRun = vi.fn();
  vi.stubGlobal("fetch", fetchRun);
  const run = (data: string, months = 12) => {
    fetchRun.mockResolvedValueOnce(
      new Response(data, {
        headers: { "Content-Type": "application/x-ndjson" },
      }),
    );
    return runQuery(gapQuery(summary.asOf, months), source, signal, vi.fn());
  };
  const result = await run(raw);
  expect(result.matched).toBe(2);
  expect(result.unknown).toBe(2);
  await expect(run(raw, 6)).rejects.toThrow(/incomplete/i);
  await expect(
    run(raw.replace(summary.digest, "0".repeat(64))),
  ).rejects.toThrow(/incomplete/i);
  await expect(run(raw + raw)).rejects.toThrow(/incomplete/i);
  await expect(run(raw.slice(0, -1))).rejects.toThrow(/incomplete/i);
});

it("releases the active slot if a client cancels while reading", async () => {
  const aborted = vi.fn();
  vi.stubGlobal(
    "fetch",
    vi.fn(
      (_url: string, { signal }: { signal: AbortSignal }) =>
        new Promise((_, reject) => {
          signal.addEventListener(
            "abort",
            () => {
              aborted();
              reject(new Error("abort"));
            },
            { once: true },
          );
        }),
    ),
  );
  const response = await post();
  const reader = response.body!.getReader();
  await reader.read();
  await reader.cancel();
  await vi.waitFor(() => expect(aborted).toHaveBeenCalledOnce());
  hospital();
  await vi.waitFor(async () =>
    expect((await events(await post(roster))).at(-1).type).toBe("success"),
  );
});
