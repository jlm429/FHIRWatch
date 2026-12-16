import {
  evaluate,
  querySchema,
  rosterQuery,
  type Query,
  type Expression,
} from "@fhirwatch/domain";
import { profile, digest } from "../../../../../tools/fixtures/profile";
import { scan } from "../../../../../tools/fixtures/scan";
import { localRequest } from "../source";
import {
  resourceTypes,
  envelope,
  type Provenance,
  maxStreamBytes,
  type Progress,
  type Result,
} from "../../run-contract";

const headers = { "Cache-Control": "no-store" };
const maxInput = 16 * 1024;
let active = false;

function reject(
  status: number,
  code: string,
  issues = [{ path: [] as PropertyKey[], code }],
) {
  return Response.json(
    { code, issues },
    {
      status,
      headers: {
        ...headers,
        ...(status === 429 ? { "Retry-After": "1" } : {}),
      },
    },
  );
}

async function readInput(request: Request) {
  if (Number(request.headers.get("content-length")) > maxInput)
    return reject(413, "TOO_LARGE");
  const reader = request.body?.getReader();
  if (!reader) return reject(400, "INVALID_JSON");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let json = "";
  const timeout = AbortSignal.any([request.signal, AbortSignal.timeout(5000)]);
  const cancel = () => {
    void reader.cancel().catch(() => {});
  };
  timeout.addEventListener("abort", cancel, { once: true });
  try {
    for (;;) {
      timeout.throwIfAborted();
      const { done, value } = await reader.read();
      timeout.throwIfAborted();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxInput) return reject(413, "TOO_LARGE");
      json += decoder.decode(value, { stream: true });
    }
    return { data: JSON.parse(json + decoder.decode()) as unknown };
  } catch {
    return reject(400, "INVALID_JSON");
  } finally {
    timeout.removeEventListener("abort", cancel);
    cancel();
  }
}

export async function POST(request: Request) {
  if (!localRequest(request) || !request.headers.get("origin"))
    return reject(403, "ORIGIN");
  if (
    !/^application\/json(?:\s*;|$)/i.test(
      request.headers.get("content-type") ?? "",
    )
  )
    return reject(415, "JSON_REQUIRED");
  if (active) return reject(429, "BUSY");
  const input = await readInput(request);
  if (input instanceof Response) return input;
  let source: ReturnType<typeof profile>;
  try {
    source = profile();
  } catch {
    return reject(503, "UNAVAILABLE");
  }
  const { summary, catalog } = source;
  const wrapped =
    input.data && typeof input.data === "object" && "query" in input.data;
  const payload = wrapped ? envelope.safeParse(input.data) : null;
  if (payload && !payload.success) return reject(400, "INVALID_PROVENANCE");
  const provenance = payload?.data.provenance;
  const schema = querySchema(
    summary.asOf,
    summary.historyStart,
    catalog.presets.some((p) => p.id === "hba1cGap"),
  );
  const parsed = schema.safeParse(payload ? payload.data.query : input.data);
  if (!parsed.success)
    return reject(
      400,
      "INVALID_QUERY",
      parsed.error.issues.map(({ path, code }) => ({ path, code })),
    );
  if (provenance) {
    const original =
      provenance.templateId === "roster"
        ? rosterQuery(summary.asOf)
        : catalog.presets.find(
            (p) =>
              p.id === provenance.templateId &&
              p.revision === provenance.revision,
          )?.query;
    if (!original) return reject(400, "UNAVAILABLE_PRESET");
    if (!provenance.edited) {
      const canonical = schema.safeParse(original);
      if (!canonical.success || digest(canonical.data) !== digest(parsed.data))
        return reject(400, "INVALID_PROVENANCE");
    }
  }
  if (active) return reject(429, "BUSY");
  active = true;
  const cancel = new AbortController();
  const signal = AbortSignal.any([
    cancel.signal,
    request.signal,
    AbortSignal.timeout(30000),
  ]);
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      void execute(parsed.data, source, signal, controller, provenance).finally(
        () => {
          active = false;
        },
      );
    },
    cancel() {
      cancel.abort();
    },
  });
  return new Response(body, {
    headers: {
      ...headers,
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "X-Accel-Buffering": "no",
    },
  });
}

// A validated draft chooses typed rules only. The server owns the scan order
// and the finite mapping to hospital collections, including reference targets.
function collections(query: Query) {
  const needed = new Set<string>(["Patient"]);
  function visit(expression: Expression) {
    if ("everyone" in expression) return;
    for (const rule of "all" in expression ? expression.all : expression.any) {
      if (!("kind" in rule)) visit(rule);
      else
        switch (rule.kind) {
          case "condition":
            needed.add("Condition");
            break;
          case "observation":
            needed.add("Observation");
            break;
          case "medicationOrder":
            needed.add("Medication");
            needed.add("MedicationRequest");
            break;
          case "immunization":
            needed.add("Immunization");
            break;
        }
    }
  }
  visit(query.population);
  visit(query.criteria);
  return resourceTypes.filter((type) => needed.has(type));
}

async function execute(
  query: Query,
  source: ReturnType<typeof profile>,
  signal: AbortSignal,
  controller: ReadableStreamDefaultController<Uint8Array>,
  provenance?: Provenance,
) {
  const start = performance.now();
  const runId = crypto.randomUUID();
  const encoder = new TextEncoder();
  let bytes = 0;
  function emit(frame: unknown) {
    const line = encoder.encode(JSON.stringify(frame) + "\n");
    if (bytes + line.length > maxStreamBytes) throw new Error("Stream limit");
    controller.enqueue(line);
    bytes += line.length;
  }
  const state: Progress = { runId, stage: "preflight", trace: [], pages: 0 };
  const report = () => emit({ type: "progress", ...state });
  try {
    signal.throwIfAborted();
    report();
    const types = collections(query);
    const records = await scan(
      source.resources,
      types,
      signal,
      (entry) => {
        signal.throwIfAborted();
        state.trace = state.trace.filter((t) => t.resource !== entry.resource);
        const resource = types.find((type) => type === entry.resource);
        if (!resource) throw new Error("Unexpected search");
        state.trace.push({ ...entry, resource });
        state.pages = state.trace.reduce((n, t) => n + t.pages, 0);
        report();
      },
      () => {
        state.stage = "search";
        report();
      },
    );
    signal.throwIfAborted();
    state.stage = "evaluate";
    report();
    const evaluation = evaluate(query, records, source.catalog.sets);
    const result: Result = {
      ...evaluation,
      runId,
      query,
      trace: state.trace,
      queryDigest: digest(query),
      datasetDigest: source.summary.digest,
      terminologyDigest: source.catalog.terminologyDigest,
      engine: "fhirwatch/2",
      ...(provenance ? { provenance } : {}),
      elapsedMs: Math.round(performance.now() - start),
    };
    signal.throwIfAborted();
    emit({ type: "success", runId, result });
  } catch {
    // A disconnected consumer may already have closed the stream.
    try {
      emit({ type: "failure", ...state, code: "INCOMPLETE", retryable: true });
    } catch {
      return;
    }
  } finally {
    try {
      controller.close();
    } catch {
      /* cancelled */
    }
  }
}
