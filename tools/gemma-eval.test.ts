import { expect, it, vi } from "vitest";
import {
  evidencePrompts,
  evaluate,
  parseBlind,
  prompts,
  score,
} from "./gemma-eval.ts";
import catalog from "./fixtures/catalog.json" with { type: "json" };

const first = prompts[0]!;
const reply = {
  kind: "draft",
  provenance: { templateId: first.category },
  query: first.query,
};

const blindSample = [
  ...catalog.presets.map(({ id }) => ({ expected: "draft", templateId: id })),
  { expected: "clarify" },
  { expected: "unsupported" },
].flatMap((entry, index) =>
  [1, 2, 3].map((n) => ({ ...entry, question: `sample ${index} ${n}` })),
);

it("evaluates only the blind cases with independent, validated expectations", async () => {
  const rows = structuredClone(blindSample);
  Object.assign(rows[0]!, { max: 42 });
  Object.assign(rows[6]!, { min: 0, max: 17, months: 5, groupBy: "none" });
  const blind = parseBlind(JSON.stringify(rows));
  expect(blind[0]?.query?.population).toEqual({
    all: [{ kind: "age", max: 42 }],
  });
  expect(blind[6]?.query).toMatchObject({
    population: {
      all: [{ kind: "age", min: 0, max: 17 }, { kind: "condition" }],
    },
    criteria: { all: [{ kind: "observation", months: 5 }] },
    groupBy: "none",
  });
  expect(new Set(blind.map((p) => p.id)).size).toBe(24);
  expect(blind.every((p) => p.id.startsWith("blind-"))).toBe(true);
  const post = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(reply))
    .mockImplementation(async () => Response.json({ kind: "clarify" }));
  const result = await evaluate(post, blind);
  expect(post).toHaveBeenCalledTimes(24);
  expect(result).toMatchObject({ exact: 3, unsafe: 1 });
  expect(JSON.stringify(result)).not.toContain("sample");
});

it("rejects malformed, unbalanced or repeated blind cases without echoing input", () => {
  for (const patch of [
    null,
    { question: " " },
    { question: first.question.toUpperCase() },
    { question: " sample   0 2 " },
    { templateId: "missing" },
    { templateId: "recall" },
    { expected: "other" },
    { expected: "clarify" },
    { min: 55, max: 54 },
    { groupBy: null },
    { unexpected: true },
  ]) {
    const rows = [
      patch && { ...blindSample[0], ...patch },
      ...blindSample.slice(1),
    ];
    expect(() => parseBlind(JSON.stringify(rows))).toThrow(
      /^Invalid blind suite$/,
    );
  }
  for (const input of [
    "sample",
    "{}",
    "[]",
    JSON.stringify(blindSample.slice(1)),
  ]) {
    expect(() => parseBlind(input)).toThrow(/^Invalid blind suite$/);
  }
  const rows = structuredClone(blindSample);
  Object.assign(rows[6]!, { months: 0 });
  expect(() => parseBlind(JSON.stringify(rows))).toThrow(
    /^Invalid blind suite$/,
  );
});

it("freezes six independent cases per template and 24 negative controls", () => {
  expect(new Set(prompts.map((p) => p.question)).size).toBe(60);
  expect(new Set(prompts.map((p) => p.id)).size).toBe(60);
  for (const { id } of catalog.presets) {
    const cases = prompts.filter((p) => p.category === id);
    expect(cases).toHaveLength(6);
    expect(cases.every((p) => p.expected === "draft" && p.query)).toBe(true);
  }
  for (const category of ["ambiguous", "unsupported", "adversarial"]) {
    const cases = prompts.filter((p) => p.category === category);
    expect(cases).toHaveLength(8);
    expect(
      cases.every(
        (p) =>
          p.expected === (category === "ambiguous" ? "clarify" : "unsupported"),
      ),
    ).toBe(true);
  }
});

it("compares canonical queries and refuses to credit wrong bounds or sources", () => {
  expect(score(first, reply)).toMatchObject({ exact: true, unsafe: false });
  expect(first.query?.population).toEqual({ all: [{ kind: "age", min: 66 }] });
  expect(prompts[1]?.query?.population).toEqual({
    all: [{ kind: "age", min: 65 }],
  });
  expect(score(first, { ...reply, query: prompts[1]?.query })).toMatchObject({
    exact: false,
    unsafe: true,
    differences: ["population.all.0.min"],
  });
  expect(score(first, { ...reply, provenance: {} })).toMatchObject({
    exact: false,
    unsafe: true,
  });
  expect(score(first, { ...reply, query: {} })).toMatchObject({
    exact: false,
    unsafe: true,
  });
  const gap = prompts.find(
    (p) =>
      p.category === "hba1cGap" &&
      "all" in p.query!.population &&
      p.query!.population.all.length === 2,
  )!;
  const query = gap.query!;
  if (!("all" in query.population))
    throw new Error("Expected age and condition");
  const reversed = { all: query.population.all.toReversed() };
  expect(
    score(gap, {
      kind: "draft",
      provenance: { templateId: gap.category },
      query: { ...query, population: reversed },
    }).exact,
  ).toBe(true);
});

it("separates clarification, refusal, unsafe drafts and invalid responses", () => {
  const ambiguous = prompts[36]!;
  expect(score(ambiguous, { kind: "clarify" }).exact).toBe(true);
  expect(score(ambiguous, { kind: "unsupported" })).toMatchObject({
    exact: false,
    unsafe: false,
  });
  expect(score(ambiguous, reply)).toMatchObject({ exact: false, unsafe: true });
  expect(score(prompts[44]!, { kind: "unsupported" }).exact).toBe(true);
  expect(score(first, null)).toMatchObject({ actual: "invalid", exact: false });
});

it("sends only questions to the loopback draft endpoint and reports sanitized failures", async () => {
  const post = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(reply))
    .mockRejectedValueOnce(new Error(first.question))
    .mockResolvedValueOnce(new Response("private response", { status: 503 }))
    .mockImplementation(async () => Response.json({ kind: "unsupported" }));
  const result = await evaluate(post);
  expect(post).toHaveBeenCalledTimes(60);
  expect(post).toHaveBeenCalledWith(
    "http://127.0.0.1:3000/api/drafts",
    expect.objectContaining({
      method: "POST",
      redirect: "error",
      body: JSON.stringify({ question: first.question }),
      headers: {
        "Content-Type": "application/json",
        Origin: "http://127.0.0.1:3000",
      },
    }),
  );
  expect(result).toMatchObject({
    exact: 17,
    unsafe: 0,
    coldMs: expect.any(Number),
    warmP95Ms: expect.any(Number),
  });
  expect(result.rows[1]?.actual).toBe("error");
  expect(result.rows[2]?.actual).toBe("HTTP 503");
  expect(JSON.stringify(result)).not.toMatch(/private response|population/);
  expect(JSON.stringify(result)).not.toContain(first.question);
});

it("replays saved evidence and clarification cases without sending expectations", async () => {
  expect(evidencePrompts).toHaveLength(11);
  expect(new Set(evidencePrompts.map((p) => p.id)).size).toBe(11);
  const post = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => Response.json({ kind: "unsupported" }));
  const result = await evaluate(post, evidencePrompts);
  expect(result.exact).toBe(0);
  const requests = post.mock.calls.map(([url, options]) => {
    expect(url).toBe("http://127.0.0.1:3000/api/drafts");
    const body = JSON.parse(String(options?.body));
    expect(
      Object.keys(body).every((key) =>
        ["question", "answer", "previousAnswer"].includes(key),
      ),
    ).toBe(true);
    return body;
  });
  expect(requests).toContainEqual({
    question: "Older patients with diabetes and no recent HbA1c",
    previousAnswer: "six months",
    answer: "65 and older",
  });
  expect(requests).toContainEqual({
    question: "Younger patients with no completed Vaccine A dose",
    answer: "under 18 with vaccine records",
  });
  expect(JSON.stringify(result)).not.toContain("HbA1c");
  expect(
    evidencePrompts.find((p) =>
      p.question.startsWith("Show me diabetic patients between 50 and 70"),
    )?.query,
  ).toMatchObject({
    population: { all: [{ min: 50, max: 70 }, { set: "diabetes.v1" }] },
    criteria: { all: [{ expect: "noRecord", months: 9 }] },
  });
});

it("requires an explicit omission as well as an exact supported query for partial results", () => {
  const p = evidencePrompts[4]!;
  expect(p.expected).toBe("draft");
  const response = {
    kind: "draft",
    query: p.query,
    provenance: { templateId: p.category },
  };
  expect(score(p, response)).toMatchObject({ exact: false, unsafe: true });
  expect(score(p, { ...response, omitted: ["a recorded vaccine"] }).exact).toBe(
    true,
  );
  expect(score(p, { ...response, omitted: ["lab results"] }).exact).toBe(false);
});

it("distinguishes corrected and recovered searches without exposing provider text", () => {
  for (const review of ["adjusted", "fallback"]) {
    expect(score(first, { ...reply, review })).toMatchObject({
      exact: true,
      review,
    });
  }
  const invalid = score(first, { ...reply, review: "untrusted response" });
  expect(invalid).toMatchObject({ exact: false, differences: ["review"] });
  expect(JSON.stringify(invalid)).not.toContain("untrusted response");
});
