import { sample } from "./gemma-sample";
import { it, expect } from "vitest";
import { compileDraft } from "../packages/domain/src/draft";
import blind from "./gemma-blind.json";
import { parseBlind, prompts, recoveryPrompts, score } from "./gemma-eval";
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

// Previously held out, now a regression set. Include a pessimistic provider
// response to distinguish a recoverable refusal from a missing constraint.
it.each([...parseBlind(JSON.stringify(blind)), ...recoveryPrompts])(
  "checks source wording independently of model refusals for $id",
  (p) => {
    const result = compileDraft(
      p.question,
      sample("unsupported"),
      manifest.demo,
      catalog.presets,
      p.answer,
    );
    // The frozen evaluator inherited a gender breakdown from the preset
    // for a single whole-roster percentage. Keep reporting this difference.
    if (p.id === "blind-prevalence-2") {
      expect(score(p, result)).toMatchObject({ differences: ["groupBy"] });
      expect(result).toMatchObject({ query: { groupBy: "none" } });
    } else {
      expect(score(p, result).exact, p.question).toBe(true);
    }
    if (p.expected === "draft")
      expect(result).toHaveProperty("review", "fallback");
  },
);
