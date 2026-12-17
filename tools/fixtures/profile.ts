import { createHash } from "node:crypto";
import curated from "./curated.json" with { type: "json" };
import synthea from "./synthea.json" with { type: "json" };
import catalog from "./catalog.json" with { type: "json" };
import manifest from "./manifest.json" with { type: "json" };
import { demoResources } from "./demo.ts";
import type { Resource } from "./snapshot.ts";

// Hash the logical fixture, independent of pretty printing or JSON object key order.
export function digest(data: unknown) {
  return createHash("sha256")
    .update(
      JSON.stringify(data, (_, v: unknown) => {
        if (v && typeof v === "object" && !Array.isArray(v)) {
          return Object.fromEntries(
            Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
          );
        }
        return v;
      }),
    )
    .digest("hex");
}

export function profile(name = process.env.FHIRWATCH_PROFILE ?? "curated") {
  if (name !== "curated" && name !== "synthea" && name !== "demo")
    throw new Error("Unsupported synthetic profile");
  const resources: Resource[] =
    name === "demo" ? demoResources() : name === "curated" ? curated : synthea;
  const summary = manifest[name];
  const published = name !== "synthea" ? catalog : { presets: [], sets: {} };
  if (
    digest(resources) !== summary.digest ||
    digest(published) !== summary.catalogDigest ||
    resources.filter((r) => r.resourceType === "Patient").length !==
      summary.patients
  )
    throw new Error("Fixture integrity check failed");
  return {
    resources,
    summary,
    catalog: { ...published, terminologyDigest: digest(published.sets) },
  };
}
