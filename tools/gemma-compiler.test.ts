import { sample } from "./gemma-sample";
import { it, expect } from "vitest";
import { compileDraft } from "../packages/domain/src/draft";
import { prompts, score } from "./gemma-eval";
import catalog from "./fixtures/catalog.json";
import manifest from "./fixtures/manifest.json";

// Isolate TypeScript mapping from inference. Only live evaluation scores the model.
it.each(prompts.filter((p) => p.expected === "draft"))(
  "preserves the requested filters given the right intent for $id",
  (p) => {
    const query = p.query!;
    const age =
      "all" in query.population
        ? query.population.all.find((r) => "kind" in r && r.kind === "age")
        : undefined;
    const rule = "all" in query.criteria ? query.criteria.all[0] : undefined;
    const compiled = compileDraft(
      p.question,
      sample(p.category, {
        ...(age && "kind" in age && age.kind === "age" ? age : {}),
        months: rule && "months" in rule ? rule.months : undefined,
        groupBy: p.category === "prevalence" ? query.groupBy : undefined,
      }),
      manifest.demo,
      catalog.presets,
    );
    expect(score(p, compiled).exact).toBe(true);
  },
);
