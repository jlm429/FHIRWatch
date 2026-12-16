import { isDeepStrictEqual } from "node:util";
import { supportsHospital } from "../../packages/domain/src/index.ts";
import { base, budget, check, getMetadata } from "./transport.ts";
import {
  content,
  key,
  searchPages,
  validateFixture,
  type Resource,
} from "./snapshot.ts";

export type Trace = { resource: string; pages: number; records: number };

// This read-only path returns the hospital's records, never the expected
// fixtures. Report only page counters until every collection is complete.
export async function scan(
  resources: Resource[],
  types: string[],
  signal: AbortSignal,
  progress: (entry: Trace) => void,
  onSearchStart?: () => void,
): Promise<Resource[]> {
  check((process.env.FHIR_BASE_URL ?? base) === base);
  check(
    types.includes("Patient") &&
      new Set(types).size === types.length &&
      types.every((type) =>
        ["Patient", "Condition", "Observation"].includes(type),
      ),
  );
  const expected = resources.filter((r) => types.includes(r.resourceType));
  validateFixture(expected);
  const manifest = new Map(expected.map((r) => [key(r), r]));
  const limits = budget();
  limits.signal = AbortSignal.any([signal, limits.signal]);
  limits.retries = 2;
  check(supportsHospital(await getMetadata(limits), types));
  limits.signal.throwIfAborted();
  onSearchStart?.();
  const verified: Resource[] = [];
  for (const type of types) {
    const found = new Map<string, Resource>();
    let pages = 0;
    for await (const batch of searchPages(type, limits)) {
      for (const r of batch) {
        check(isDeepStrictEqual(manifest.get(key(r)), content(r)));
        const previous = found.get(r.id);
        if (previous) check(isDeepStrictEqual(previous, r));
        else found.set(r.id, r);
      }
      progress({ resource: type, pages: ++pages, records: found.size });
      limits.signal.throwIfAborted();
    }
    check(
      found.size === expected.filter((r) => r.resourceType === type).length,
    );
    verified.push(...found.values());
  }
  return verified;
}
