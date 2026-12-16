import { setTimeout as wait } from "node:timers/promises";

export const base = "http://hapi:8080/fhir";
export const mediaType = "application/fhir+json";

export function check(ok: unknown): asserts ok {
  if (!ok) throw new Error("FHIR integrity check failed");
}

export function record(value: unknown): Record<string, unknown> {
  check(value && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}

export function budget(milliseconds = 30_000) {
  return {
    signal: AbortSignal.timeout(milliseconds),
    deadline: Date.now() + milliseconds,
    retries: 0,
    remaining: 64 * 1024 * 1024,
    pages: 300,
    records: 20_000,
  };
}
export type Budget = ReturnType<typeof budget>;

// Enforce both per-response and aggregate limits on decoded bytes, including
// chunked and compressed bodies. Never surface remote content in errors.
export async function readJson(response: Response, limits: Budget) {
  try {
    check(response.status === 200 && response.body);
    check(
      /^application\/(?:fhir\+)?json(?:\s*;|$)/i.test(
        response.headers.get("content-type") ?? "",
      ),
    );
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let bytes = 0;
    let text = "";
    for await (const chunk of response.body) {
      limits.signal.throwIfAborted();
      bytes += chunk.length;
      limits.remaining -= chunk.length;
      check(bytes <= 4 * 1024 * 1024 && limits.remaining >= 0);
      text += decoder.decode(chunk, { stream: true });
    }
    return record(JSON.parse(text + decoder.decode()));
  } catch {
    if (!response.bodyUsed) await response.body?.cancel().catch(() => {});
    throw new Error("FHIR response rejected");
  }
}

function retryDelay(response?: Response) {
  const after = response?.headers.get("retry-after");
  if (!after) return 150;
  if (/^\d+$/.test(after)) return Number(after) * 1000;
  const date = Date.parse(after);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : 150;
}

export async function get(url: string, limits: Budget) {
  check(url.startsWith(base + "/") || url.startsWith(base + "?"));
  while (true) {
    limits.signal.throwIfAborted();
    check(limits.pages-- > 0);
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: mediaType, "Cache-Control": "no-cache" },
      redirect: "error",
      cache: "no-store",
      signal: limits.signal,
    }).catch(() => undefined);
    if (response && ![429, 500, 502, 503, 504].includes(response.status))
      return readJson(response, limits);
    await response?.body?.cancel().catch(() => {});
    const delay = retryDelay(response);
    if (limits.retries === 0 || Date.now() + delay >= limits.deadline)
      throw new Error("FHIR request failed");
    limits.retries--;
    await wait(delay, undefined, { signal: limits.signal });
  }
}

export function getMetadata(limits = budget(10_000)) {
  return get(base + "/metadata", limits);
}
