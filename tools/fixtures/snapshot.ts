import { isDeepStrictEqual } from "node:util";
import { base, budget, check, get, record, type Budget } from "./transport.ts";

export type Resource = {
  resourceType: string;
  id: string;
  [key: string]: unknown;
};
export const types = [
  "Patient",
  "Medication",
  "Condition",
  "Observation",
  "MedicationRequest",
  "Immunization",
];

export function key(resource: Resource) {
  return resource.resourceType + "/" + resource.id;
}

export function validateFixture(resources: Resource[]) {
  const keys = new Set(resources.map(key));
  check(keys.size > 0 && keys.size === resources.length && keys.size <= 20_000);
  for (const r of resources) {
    check(
      types.includes(r.resourceType) &&
        typeof r.id === "string" &&
        /^[A-Za-z0-9.-]{1,64}$/.test(r.id) &&
        /[A-Za-z]/.test(r.id),
    );
    check(!("meta" in r) && !("contained" in r));
    const allowed = new Set<unknown>();
    function requireReference(value: unknown, type: string) {
      const { reference } = record(value);
      check(
        typeof reference === "string" &&
          reference.startsWith(type + "/") &&
          keys.has(reference),
      );
      allowed.add(value);
    }
    if (r.resourceType === "Immunization")
      requireReference(r.patient, "Patient");
    else if (!["Patient", "Medication"].includes(r.resourceType))
      requireReference(r.subject, "Patient");
    if (r.resourceType === "MedicationRequest" && "medicationReference" in r) {
      requireReference(r.medicationReference, "Medication");
    }
    function walk(value: unknown) {
      if (value && typeof value === "object") {
        // Reference.identifier is singular, unlike resource identifier arrays.
        if (
          "reference" in value ||
          ("identifier" in value && !Array.isArray(value.identifier))
        ) {
          check(allowed.has(value));
        }
        Object.values(value).forEach(walk);
      }
    }
    walk(r);
  }
}

// Only HAPI's paging endpoint and the searched collection may be followed.
// Check the raw path before URL normalization could obscure traversal.
function nextPage(link: unknown, current: string, type: string) {
  if (link === undefined) return;
  check(Array.isArray(link));
  let next: string | undefined;
  for (const item of link) {
    const { relation, url } = record(item);
    check(
      typeof relation === "string" && typeof url === "string" && url.length,
    );
    if (relation !== "next") continue;
    check(!next && url.length <= 8192 && !/[\s#\\]/.test(url));
    const [path] = url.split("?");
    check(
      [
        "",
        base,
        base + "/",
        base + "/" + type,
        "/fhir",
        "/fhir/",
        "/fhir/" + type,
        type,
      ].includes(path!),
    );
    const resolved = new URL(url, current);
    check(resolved.search);
    next = resolved.href;
  }
  return next;
}

export async function* searchPages(
  type: string,
  limits: Budget,
  ids?: string[],
) {
  check(types.includes(type));
  let url: string | undefined =
    base + "/" + type + "?_count=50&_total=accurate";
  if (ids) url += "&_id=" + encodeURIComponent(ids.join(","));
  const seen = new Set<string>();
  const unique = new Set<string>();
  let count = 0;
  let total: unknown;
  while (url) {
    check(!seen.has(url));
    seen.add(url);
    const page = await get(url, limits);
    check(page.resourceType === "Bundle" && page.type === "searchset");
    total ??= page.total;
    check(Number.isSafeInteger(total) && page.total === total);
    const entries = page.entry === undefined ? [] : page.entry;
    check(Array.isArray(entries) && entries.length <= 50);
    limits.records -= entries.length;
    check(limits.records >= 0);
    const found: Resource[] = [];
    for (const item of entries) {
      const { search, resource } = record(item);
      if (search !== undefined) check(record(search).mode === "match");
      const r = record(resource);
      check(r.resourceType === type && typeof r.id === "string");
      unique.add(r.id);
      found.push(r as Resource);
    }
    url = nextPage(page.link, url, type);
    count += found.length;
    yield found;
  }
  // Overlapping pages may repeat a record. Neither total can substitute
  // for the caller's complete snapshot check.
  check(total === count || total === unique.size);
}

export async function search(type: string, limits: Budget, ids?: string[]) {
  const found: Resource[] = [];
  for await (const batch of searchPages(type, limits, ids))
    found.push(...batch);
  return found;
}

// A changed version violates the immutable snapshot even if the payload
// matches. Only server-managed version and timestamp are ignored in content.
export function content({ meta, ...resource }: Resource) {
  const properties = record(meta);
  check(
    properties.versionId === "1" && typeof properties.lastUpdated === "string",
  );
  check(
    Object.keys(properties).every((field) =>
      ["versionId", "lastUpdated"].includes(field),
    ),
  );
  return resource;
}

export async function missing(resources: Resource[]) {
  validateFixture(resources);
  const pending = new Map(resources.map((r) => [key(r), r]));
  const limits = budget();
  for (const type of types) {
    for (const resource of await search(type, limits)) {
      const id = key(resource);
      check(isDeepStrictEqual(pending.get(id), content(resource)));
      pending.delete(id);
    }
  }
  return [...pending.values()];
}

export async function verify(resources: Resource[]): Promise<void> {
  check((await missing(resources)).length === 0);
}
