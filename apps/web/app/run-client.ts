import { gapQuery, querySchema, type Query } from "@fhirwatch/domain";
import {
  catalogSchema,
  frames,
  maxStreamBytes,
  type Catalog,
  type Progress,
  type Result,
} from "./run-contract";
export type { Catalog, Progress, Result, Trace } from "./run-contract";

export async function loadCatalog(signal: AbortSignal): Promise<Catalog> {
  const response = await fetch("/api/catalog", {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(40000)]),
  });
  if (!response.ok) throw new Error("Catalog unavailable");
  const { dataset, presets, terminologyDigest } = catalogSchema.parse(
    await response.json(),
  );
  const gap = dataset.revision === "curated.v1";
  if (gap) {
    const preset = presets.filter((p) => p.id === "hba1cGap");
    const parsed = querySchema(
      dataset.asOf,
      dataset.historyStart,
      true,
    ).safeParse(preset[0]?.query);
    if (
      preset.length !== 1 ||
      preset[0]?.revision !== 1 ||
      !parsed.success ||
      JSON.stringify(parsed.data) !== JSON.stringify(gapQuery(dataset.asOf, 12))
    )
      throw new Error("Unsupported preset");
  } else if (dataset.revision !== "synthea.v1" || presets.length)
    throw new Error("Unsupported dataset");
  return { dataset, gap, terminologyDigest };
}

export async function runQuery(
  query: Query,
  catalog: Catalog,
  signal: AbortSignal,
  onProgress: (progress: Progress) => void,
): Promise<Result> {
  const { dataset, gap } = catalog;
  const draft = querySchema(dataset.asOf, dataset.historyStart, gap).safeParse(
    query,
  );
  if (!draft.success) throw new Error("Check the query and available history.");
  const body = JSON.stringify(draft.data);
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(35000)]);
  const response = await fetch("/api/runs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    cache: "no-store",
    redirect: "error",
    signal: deadline,
  }).catch(() => null);
  if (response?.status === 429)
    throw new Error("Hospital search busy. Retry in a moment.");
  const incomplete = new Error(
    "Search incomplete. Check the hospital connection and retry.",
  );
  if (
    !response?.ok ||
    !response.body ||
    response.headers.get("content-type")?.split(";")[0] !==
      "application/x-ndjson"
  )
    throw incomplete;
  const schema = frames(catalog);
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let buffer = "";
  let bytes = 0;
  let id: string | undefined;
  let result: Result | undefined;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      deadline.throwIfAborted();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxStreamBytes) throw incomplete;
      buffer += decoder.decode(value, { stream: true });
      let newline;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        if (result) throw incomplete;
        const event = schema.parse(JSON.parse(buffer.slice(0, newline)));
        buffer = buffer.slice(newline + 1);
        id ??= event.runId;
        if (event.runId !== id) throw incomplete;
        if (event.type === "success") {
          result = event.result;
          if (
            result.runId !== id ||
            result.datasetDigest !== dataset.digest ||
            result.terminologyDigest !== catalog.terminologyDigest ||
            JSON.stringify(result.query) !== body ||
            result.rows.length !== dataset.patients ||
            new Set(result.rows.map((r) => r.id)).size !== dataset.patients
          )
            throw incomplete;
        } else {
          const { runId, stage, pages, trace } = event;
          if (event.type === "failure") throw incomplete;
          onProgress({ runId, stage, pages, trace });
        }
      }
    }
    // Don't publish a candidate result until clean EOF confirms a single terminal frame.
    if (buffer + decoder.decode() || !result) throw incomplete;
    return result;
  } catch {
    void reader.cancel().catch(() => {});
    throw incomplete;
  } finally {
    reader.releaseLock();
  }
}
