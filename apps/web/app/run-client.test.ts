import { afterEach, expect, it, vi } from "vitest";
import { profile } from "../../../tools/fixtures/profile";
import { rosterQuery } from "@fhirwatch/domain";
import { loadCatalog, runQuery } from "./run-client";

const { summary: dataset, catalog } = profile("curated");
const source = {
  dataset,
  gap: true,
  presets: [],
  terminologyDigest: catalog.terminologyDigest,
};
const signal = new AbortController().signal;
const progress = {
  type: "progress",
  stage: "search",
  runId: "r1",
  trace: [],
  pages: 0,
};
const failure = {
  ...progress,
  type: "failure",
  code: "INCOMPLETE",
  retryable: true,
};
function stream(text: string) {
  const bytes = new TextEncoder().encode(text);
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(bytes.slice(0, 5));
        controller.enqueue(bytes.slice(5));
        controller.close();
      },
    }),
    { headers: { "content-type": "application/x-ndjson" } },
  );
}
afterEach(() => vi.unstubAllGlobals());
it("loads only the supported preset from the verified catalog", async () => {
  const get = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ ready: true, dataset, ...catalog }))
    .mockResolvedValueOnce(
      Response.json({ ready: true, dataset, ...catalog, presets: [] }),
    );
  vi.stubGlobal("fetch", get);
  expect((await loadCatalog(signal)).gap).toBe(true);
  await expect(loadCatalog(signal)).rejects.toThrow();
});
it("rejects stale, unfinished, malformed, failed and oversized streams", async () => {
  const draft = rosterQuery(dataset.asOf);
  const fetchRun = vi.fn();
  vi.stubGlobal("fetch", fetchRun);
  for (const tail of [
    "",
    "{}\n",
    "private diagnostics\n",
    JSON.stringify(failure) + "\n",
    JSON.stringify({ ...progress, runId: "r2" }) + "\n",
    " ".repeat(4194305),
  ]) {
    fetchRun.mockResolvedValueOnce(
      stream(JSON.stringify(progress) + "\n" + tail),
    );
    const report = vi.fn();
    await expect(runQuery(draft, source, signal, report)).rejects.toThrow(
      /incomplete/i,
    );
    expect(report.mock.calls.length).toBeLessThanOrEqual(1);
  }
  fetchRun.mockResolvedValueOnce(new Response(null, { status: 429 }));
  await expect(runQuery(draft, source, signal, vi.fn())).rejects.toThrow(
    /busy/i,
  );
});
it("exposes all six validated query drafts, rejects altered and duplicate IDs, and keeps scale roster only", async () => {
  const body = { ready: true, dataset, ...catalog };
  const scale = profile("synthea");
  const get = vi
    .fn()
    .mockResolvedValueOnce(Response.json(body))
    .mockResolvedValueOnce(
      Response.json({
        ...body,
        presets: catalog.presets.map((p) => ({ ...p, id: "recall" })),
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        ...body,
        presets: catalog.presets.map((p) => ({
          ...p,
          query: { ...p.query, extra: true },
        })),
      }),
    )
    .mockResolvedValueOnce(
      Response.json({ ready: true, dataset: scale.summary, ...scale.catalog }),
    );
  vi.stubGlobal("fetch", get);
  expect((await loadCatalog(signal)).presets).toHaveLength(6);
  await expect(loadCatalog(signal)).rejects.toThrow();
  await expect(loadCatalog(signal)).rejects.toThrow();
  expect((await loadCatalog(signal)).presets).toEqual([]);
});

it("supports the six demo questions only on a known demo revision with the complete catalog", async () => {
  const demo = { ...dataset, revision: "demo.v1", patients: 250 };
  const body = { ready: true, dataset: demo, gemmaEnabled: true, ...catalog };
  const get = vi
    .fn()
    .mockResolvedValueOnce(Response.json(body))
    .mockResolvedValueOnce(Response.json({ ...body, presets: [] }))
    .mockResolvedValueOnce(
      Response.json({ ...body, dataset: { ...demo, revision: "demo.v2" } }),
    );
  vi.stubGlobal("fetch", get);
  const source = await loadCatalog(signal);
  expect(source.gap).toBe(true);
  expect(source.gemmaEnabled).toBe(true);
  expect(source.presets).toHaveLength(6);
  await expect(loadCatalog(signal)).rejects.toThrow();
  await expect(loadCatalog(signal)).rejects.toThrow();
});

it("forwards the optional Gemma capability on the reference catalog", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ ready: true, dataset, ...catalog, gemmaEnabled: true }),
      ),
  );
  expect((await loadCatalog(signal)).gemmaEnabled).toBe(true);
});
