import {
  key,
  missing,
  search,
  types,
  verify,
  type Resource,
} from "./snapshot.ts";
import {
  base,
  budget,
  check,
  mediaType,
  readJson,
  record,
  type Budget,
} from "./transport.ts";

async function write(batch: Resource[], limits: Budget) {
  const entry = batch.map((resource) => ({
    resource,
    request: { method: "PUT", url: key(resource) },
  }));
  const response = await fetch(base, {
    method: "POST",
    headers: { Accept: mediaType, "Content-Type": mediaType },
    signal: limits.signal,
    redirect: "error",
    cache: "no-store",
    body: JSON.stringify({
      resourceType: "Bundle",
      type: "transaction",
      entry,
    }),
  }).catch(() => {
    throw new Error("FHIR transaction failed");
  });
  const result = await readJson(response, limits);
  check(
    result.resourceType === "Bundle" && result.type === "transaction-response",
  );
  check(Array.isArray(result.entry) && result.entry.length === entry.length);
  for (const [index, item] of entry.entries()) {
    const { status, location, outcome } = record(
      record(result.entry[index]).response,
    );
    const expected = item.request.url + "/_history/1";
    check(
      status === "201 Created" &&
        (location === expected || location === base + "/" + expected),
    );
    if (outcome !== undefined) {
      const { resourceType, issue } = record(outcome);
      check(
        resourceType === "OperationOutcome" &&
          Array.isArray(issue) &&
          issue.length,
      );
      for (const item of issue) check(record(item).severity === "information");
    }
  }
}

export async function seed(resources: Resource[]): Promise<void> {
  const pending = await missing(resources);
  if (!pending.length) return;

  // Recheck every missing ID independently before any PUT. Keep type
  // boundaries so dependencies commit first, also when resuming a partial seed.
  const reads = budget();
  const batches: Resource[][] = [];
  for (const type of types) {
    const items = pending.filter((r) => r.resourceType === type);
    for (let i = 0; i < items.length; i += 50) {
      const batch = items.slice(i, i + 50);
      const ids = batch.map((r) => r.id);
      check((await search(type, reads, ids)).length === 0);
      batches.push(batch);
    }
  }
  const writes = budget(180_000);
  for (const batch of batches) await write(batch, writes);
  await verify(resources);
}
