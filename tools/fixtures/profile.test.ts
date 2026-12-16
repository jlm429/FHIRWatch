import { it, expect } from "vitest";
import { profile, digest } from "./profile";

it.each([
  ["curated", 12, 6],
  ["synthea", 100, 0],
] as const)("pins %s to a frozen revision", (name, count, presets) => {
  const { resources, summary, catalog } = profile(name);
  expect(summary).toMatchObject({
    name,
    revision: name + ".v1",
    asOf: "2026-01-01",
    patients: count,
    digest: digest(resources),
  });
  expect(resources.filter((r) => r.resourceType === "Patient")).toHaveLength(
    count,
  );
  expect(catalog.presets).toHaveLength(presets);
  expect(catalog.terminologyDigest).toBe(digest(catalog.sets));
  expect(JSON.stringify(catalog)).not.toContain('"resourceType"');
});
it("rejects unknown profiles and changes in the pinned dataset", () => {
  expect(() => profile("unknown")).toThrow();
  const { resources } = profile("curated");
  const saved = resources.pop()!;
  try {
    expect(() => profile("curated")).toThrow(/integrity/);
  } finally {
    resources.push(saved);
  }
});
