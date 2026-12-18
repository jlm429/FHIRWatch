import { sample } from "../../../../../tools/gemma-sample";
import { afterEach, beforeEach, it, vi, expect } from "vitest";
import { POST } from "./route";

const origin = "http://localhost:3000";
const question = "People over 70 with diabetes";
function ask(
  value: unknown = { question },
  headers: Record<string, string> = {},
  signal?: AbortSignal,
) {
  return POST(
    new Request(origin + "/api/drafts", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin,
        "content-type": "application/json",
        ...headers,
      },
      body: typeof value === "string" ? value : JSON.stringify(value),
      ...(signal ? { signal } : {}),
    }),
  );
}
const fetchMock = vi.fn<typeof fetch>();
function prediction(value: unknown) {
  return Response.json({
    done: true,
    done_reason: "stop",
    message: { role: "assistant", content: JSON.stringify(value) },
  });
}
beforeEach(() => {
  vi.stubEnv("FHIRWATCH_GEMMA", "1");
  vi.stubEnv("FHIRWATCH_PROFILE", "curated");
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  fetchMock.mockReset();
});
it("only posts question and public schema to the pinned local model, never the hospital", async () => {
  fetchMock.mockResolvedValueOnce(
    prediction(sample("conditionOver65", { min: 71 })),
  );
  const r = await ask();
  expect(r.status).toBe(200);
  expect(r.headers.get("cache-control")).toBe("no-store");
  expect(await r.json()).toMatchObject({
    kind: "draft",
    query: { population: { all: [{ kind: "age", min: 71 }] } },
    provenance: { kind: "gemma", edited: true },
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, options] = fetchMock.mock.calls[0]!;
  expect(url).toBe("http://ollama:11434/api/chat");
  expect(options).toMatchObject({ method: "POST", redirect: "error" });
  const payload = JSON.parse(String(options!.body));
  expect(payload).toMatchObject({
    model: "gemma3:4b-it-q4_K_M",
    stream: false,
    options: { num_batch: 128 },
    format: { type: "object" },
    messages: [{ role: "system" }, { role: "user", content: question }],
  });
  expect(JSON.stringify(payload)).not.toContain("resourceType");
});
it("keeps drafting opt-in and off for roster-only sources", async () => {
  vi.stubEnv("FHIRWATCH_GEMMA", "0");
  expect((await ask()).status).toBe(404);
  vi.stubEnv("FHIRWATCH_GEMMA", "1");
  vi.stubEnv("FHIRWATCH_PROFILE", "synthea");
  expect((await ask()).status).toBe(404);
  vi.stubEnv("FHIRWATCH_PROFILE", "unknown");
  expect((await ask()).status).toBe(503);
  expect(fetchMock).not.toHaveBeenCalled();
});
it("rejects cross-origin, oversized and malformed questions before any network request", async () => {
  for (const headers of [
    { origin: "" },
    { origin: "http://other.test" },
    { host: "other.test" },
  ])
    expect((await ask(undefined, headers)).status).toBe(403);
  expect((await ask(undefined, { "content-type": "text/plain" })).status).toBe(
    415,
  );
  for (const value of [
    "{",
    { question: " " },
    { question, extra: true },
    { question: [] },
    { question: "x".repeat(600) },
  ])
    expect((await ask(value)).status).toBe(400);
  expect((await ask({ question: "é".repeat(2100) })).status).toBe(413);
  expect((await ask(undefined, { "content-length": "5000" })).status).toBe(413);
  expect(fetchMock).not.toHaveBeenCalled();
});
it("never passes through model text, unknown fields or unsupported questions", async () => {
  for (const [intent, kind] of [
    ["roster", "unsupported"],
    ["recall", "unsupported"],
  ]) {
    fetchMock.mockResolvedValueOnce(prediction(sample(intent!)));
    expect(await (await ask()).json()).toMatchObject({
      kind,
      message: expect.any(String),
    });
  }
});
it("fails closed on failed, malformed, incomplete or excessive responses", async () => {
  for (const response of [
    Response.redirect("http://other.test"),
    Response.json({ done: false, message: { content: "{}" } }),
    new Response("{"),
    new Response("x".repeat(16385)),
    Response.json({ message: { content: "bad" }, done: true }),
    Response.json({
      done: true,
      done_reason: "length",
      message: { content: "{}" },
    }),
  ]) {
    fetchMock.mockResolvedValueOnce(response);
    expect((await ask()).status).toBe(503);
  }
  fetchMock.mockRejectedValueOnce(new Error("private provider information"));
  expect(await (await ask()).text()).not.toContain("private");
});
it("bounds concurrency, cancels and releases the draft slot", async () => {
  const controller = new AbortController();
  const started = Promise.withResolvers<void>();
  fetchMock.mockImplementationOnce(async (_, init) => {
    started.resolve();
    return new Promise<Response>((_, reject) =>
      init?.signal?.addEventListener("abort", () =>
        reject(new Error("aborted")),
      ),
    );
  });
  const first = ask(undefined, {}, controller.signal);
  await started.promise;
  expect((await ask()).status).toBe(429);
  controller.abort();
  expect((await first).status).toBe(503);
  fetchMock.mockResolvedValueOnce(prediction(sample("clarify")));
  expect((await ask()).status).toBe(200);
});
it("cancels a stalled model body at the deadline", async () => {
  const timer = new AbortController();
  const timeout = AbortSignal.timeout;
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) =>
    ms === 30000 ? timer.signal : timeout(ms),
  );
  const cancel = vi.fn();
  fetchMock.mockImplementationOnce(async () => {
    setTimeout(() => timer.abort(), 1);
    return new Response(new ReadableStream({ cancel }));
  });
  expect((await ask()).status).toBe(503);
  expect(cancel).toHaveBeenCalled();
});
it("cancels a model stream that declares more than 16 KiB without buffering", async () => {
  const cancel = vi.fn();
  fetchMock.mockResolvedValueOnce(
    new Response(new ReadableStream({ cancel }), {
      headers: { "content-length": "9999999" },
    }),
  );
  expect((await ask()).status).toBe(503);
  expect(cancel).toHaveBeenCalled();
});

it.each([
  ["hba1cGap", "Who has diabetes and no HbA1c result above 8?"],
  [
    "hba1cGap",
    "Patients diagnosed with diabetes in the past 3 months and no recorded A1c",
  ],
  ["hba1cGap", "Patients with no known diabetes and a recorded A1c"],
  ["hba1cGap", "Patients aged 5 months with diabetes and no A1c"],
  ["conditionOver65", "Patients ages 5 and 11 with diabetes"],
  ["hba1cGap", "Who has diabetes without a result above 8 for HbA1c?"],
  ["hba1cGap", "People with diabetes with an A1c result and no age on file"],
])("refuses an unsafe %s interpretation for %s", async (intent, question) => {
  fetchMock.mockResolvedValueOnce(prediction(sample(intent!)));
  expect((await (await ask({ question })).json()).kind).not.toBe("draft");
});
it("does not lose a same-day order qualifier", async () => {
  fetchMock.mockResolvedValueOnce(
    prediction(sample("orderOver65", { min: 66 })),
  );
  expect(
    (
      await (
        await ask({
          question: "Who over 65 had Product A orders written today?",
        })
      ).json()
    ).kind,
  ).toBe("unsupported");
});
it.each([
  "Patients with diabetes and no HbA1c result in any of their records",
  "People with diabetes and no A1c in any of their lab records",
  "People with diabetes with missing A1c in all available lab records",
])(
  "uses full history without imposing a preset window for %s",
  async (question) => {
    fetchMock.mockResolvedValueOnce(prediction(sample("hba1cGap")));
    const result = await (await ask({ question })).json();
    expect(result.query.population).toEqual({
      all: [{ kind: "condition", set: "diabetes.v1" }],
    });
    expect(result.query.criteria.all).toEqual([
      { kind: "observation", set: "hba1c.v1", expect: "noRecord" },
    ]);
  },
);
it("does not drop a separate positive A1c requirement", async () => {
  fetchMock.mockResolvedValueOnce(prediction(sample("hba1cGap")));
  const question =
    "Which patients with diabetes had a recorded A1c but no A1c result in the last 6 months?";
  expect((await (await ask({ question })).json()).kind).not.toBe("draft");
});
it.each([
  ["orderOver65", "Who over 65 is currently on a prescription for Product A?"],
  [
    "recall",
    "Who is currently on Product A with an order written in the past 6 months?",
  ],
])(
  "declines %s if it requires proof of current use",
  async (intent, question) => {
    fetchMock.mockResolvedValueOnce(prediction(sample(intent!)));
    expect((await (await ask({ question })).json()).kind).toBe("unsupported");
  },
);

const gapSpec = {
  search: "missingHbA1c",
  ageMin: 50,
  ageMax: 70,
  lookbackMonths: 9,
  groupBy: null,
};
const combined =
  "Show me diabetic patients between 50 and 70 who haven't had an A1c test in nine months";
it("uses a schema-grounded model specification for a combined question", async () => {
  fetchMock.mockResolvedValueOnce(prediction(gapSpec));
  const r = await ask({ question: combined });
  expect(await r.json()).toMatchObject({
    kind: "draft",
    query: {
      population: {
        all: [
          { kind: "age", min: 50, max: 70 },
          { kind: "condition", set: "diabetes.v1" },
        ],
      },
      criteria: {
        all: [
          {
            kind: "observation",
            set: "hba1c.v1",
            months: 9,
            expect: "noRecord",
          },
        ],
      },
    },
    provenance: { kind: "gemma", edited: true },
  });
  const payload = JSON.parse(String(fetchMock.mock.calls[0]![1]!.body));
  expect(payload.format.required).toEqual(
    expect.arrayContaining(Object.keys(gapSpec)),
  );
  expect(payload.messages[0].content).toContain('"lookbackMonths"');
  expect(payload.messages[0].content).not.toContain(combined);
});
it.each([
  { ageMin: null },
  { ageMax: 71 },
  { search: "diabetes" },
  { lookbackMonths: 12 },
  { groupBy: "ageBand" },
])(
  "uses verified filters and flags a provider disagreement %j",
  async (change) => {
    fetchMock.mockResolvedValueOnce(prediction({ ...gapSpec, ...change }));
    const result = await (await ask({ question: combined })).json();
    expect(result).toMatchObject({
      kind: "draft",
      review: "adjusted",
      query: {
        population: {
          all: [
            { kind: "age", min: 50, max: 70 },
            { kind: "condition", set: "diabetes.v1" },
          ],
        },
        criteria: {
          all: [{ kind: "observation", months: 9, expect: "noRecord" }],
        },
        groupBy: "ageBand",
      },
    });
  },
);
it.each([{ search: "productAOrders" }, { extra: "url" }, { ageMax: "70" }])(
  "rejects incompatible subjects or malformed fields %j",
  async (change) => {
    fetchMock.mockResolvedValueOnce(prediction({ ...gapSpec, ...change }));
    const r = await ask({ question: combined });
    expect((await r.json()).kind).not.toBe("draft");
  },
);
it("disambiguates age without dropping the original condition", async () => {
  const q = "Show older patients with diabetes";
  const spec = {
    search: "diabetes",
    ageMin: null,
    ageMax: null,
    lookbackMonths: null,
    groupBy: null,
  };
  fetchMock.mockResolvedValueOnce(prediction(spec));
  expect(await (await ask({ question: q })).json()).toMatchObject({
    kind: "clarify",
    message: expect.stringMatching(/age/i),
  });
  fetchMock.mockResolvedValueOnce(prediction({ ...spec, ageMin: 65 }));
  expect(
    await (await ask({ question: q, answer: "65 years and older" })).json(),
  ).toMatchObject({
    kind: "draft",
    query: {
      population: { all: [{ kind: "age", min: 65 }] },
      criteria: { all: [{ kind: "condition" }] },
    },
  });
  expect(
    JSON.parse(String(fetchMock.mock.calls[1]![1]!.body)).messages.at(-1)
      .content,
  ).toContain(q);
});
it("grounds a time clarification without inventing a new condition", async () => {
  fetchMock.mockResolvedValueOnce(
    prediction({ ...gapSpec, ageMin: null, ageMax: null, lookbackMonths: 3 }),
  );
  expect(
    await (
      await ask({
        question: "Who with diabetes has no recent A1c?",
        answer: "three months",
      })
    ).json(),
  ).toMatchObject({
    kind: "draft",
    query: { criteria: { all: [{ months: 3 }] } },
  });
});
it.each([
  ["Who received lot L-27?", /lot/i],
  ["Who has asthma?", /diabetes/i],
  ["Who has diabetes with HbA1c above 7?", /value|threshold/i],
])("explains the unsupported restriction for %s", async (q, reason) => {
  fetchMock.mockResolvedValueOnce(
    prediction({ ...gapSpec, search: "unsupported" }),
  );
  expect(await (await ask({ question: q })).json()).toMatchObject({
    kind: "unsupported",
    message: expect.stringMatching(reason),
  });
});

it.each([
  "Find people with diabetes aged 50 to 70 who haven’t had their HbA1c checked in the last nine months",
  "List people between fifty and seventy years old with diabetes without a recorded A1C test in 9 months",
  "Which diabetic patients aged 50-70 have not had an A1c test for the last nine months?",
  "I want to see everyone aged 50–70 with diabetes who hasn't had an A1C test done in nine months",
])("keeps equivalent wordings usable: %s", async (question) => {
  fetchMock.mockResolvedValueOnce(prediction(gapSpec));
  expect((await (await ask({ question })).json()).kind).toBe("draft");
});
it.each([
  ["Show people with diabetes over 65 years old", 66],
  ["Show patients sixty-five years and older with diabetes", 65],
  ["People aged 65+ with diabetes", 65],
  ["Diabetes in patients aged 65 and above", 65],
])("validates an age expression in %s", async (question, min) => {
  fetchMock.mockResolvedValueOnce(
    prediction(sample("conditionOver65", { min: Number(min) })),
  );
  expect((await (await ask({ question })).json()).kind).toBe("draft");
});
it.each([
  [
    "Compare diabetes prevalence across groups",
    "age bands",
    { groupBy: "ageBand" },
  ],
  ["Who has diabetes over a certain age?", "over 60", { min: 61 }],
  ["Show older patients with diabetes", "65+", { min: 65 }],
  [
    "Who with diabetes has no recent A1c result?",
    "the last 6 months",
    { months: 6 },
  ],
] as const)(
  "accepts a relevant clarification for %s",
  async (question, answer, options) => {
    fetchMock.mockResolvedValueOnce(
      prediction(
        sample(
          "months" in options
            ? "hba1cGap"
            : "min" in options
              ? "conditionOver65"
              : "prevalence",
          options,
        ),
      ),
    );
    expect((await (await ask({ question, answer })).json()).kind).toBe("draft");
  },
);
it("keeps a clarified period, warns about the omitted condition and ignores an invented age", async () => {
  fetchMock.mockResolvedValueOnce(
    prediction(sample("conditionOver65", { min: 65 })),
  );
  const result = await (
    await ask({
      question: "Who has diabetes and no recent HbA1c?",
      answer: "12 months and asthma",
    })
  ).json();
  expect(result).toMatchObject({
    kind: "draft",
    review: "adjusted",
    omitted: ["asthma"],
    query: { criteria: { all: [{ months: 12, expect: "noRecord" }] } },
  });
  expect(result.query.population).toEqual({
    all: [{ kind: "condition", set: "diabetes.v1" }],
  });
});
it.each([
  ["Which older patients have diabetes?", "65+ with no diagnosis"],
  ["Show people over 65 with diabetes", "under 12"],
  ["Who hasn't had an A1c in 6 months?", "also list those without diabetes"],
])("never removes restrictions for %s", async (question, answer) => {
  fetchMock.mockResolvedValueOnce(
    prediction(sample("conditionOver65", { min: 65 })),
  );
  expect((await (await ask({ question, answer })).json()).kind).not.toBe(
    "draft",
  );
});
it("checks the history limit and gives a useful error when it is exceeded", async () => {
  fetchMock.mockResolvedValueOnce(
    prediction({ ...gapSpec, lookbackMonths: 36 }),
  );
  expect(
    await (await ask({ question: combined.replace("nine", "36") })).json(),
  ).toMatchObject({
    kind: "unsupported",
    message: expect.stringMatching(/2024|24 months/),
  });
});
it.each([
  [
    "Patients with diabetes who have lab results on file but no A1c in 6 months",
    sample("hba1cGap", { months: 6 }),
  ],
  [
    "Patients under 18 with immunization records and no vaccine A",
    sample("outbreak", { max: 17 }),
  ],
  [
    "Patients under 18 without vaccine A and with immunization records",
    sample("outbreak", { max: 17 }),
  ],
  [
    "Diabetics with no A1c in 6 months and lab results on file",
    sample("hba1cGap", { months: 6 }),
  ],
] as const)(
  "reports the separate evidence criterion alongside the supported search in %s",
  async (question, spec) => {
    fetchMock.mockResolvedValueOnce(prediction(spec));
    const result = await (await ask({ question })).json();
    expect(result).toMatchObject({
      kind: "draft",
      omitted: [expect.stringMatching(/lab results|immunization records/i)],
    });
    expect(result.query.criteria.all[0].expect).toBe("noRecord");
  },
);
it("retains the period while clarifying age", async () => {
  const question = "Older patients with diabetes and no recent HbA1c";
  const spec = sample("hba1cGap", { months: 6, min: 65 });
  fetchMock
    .mockResolvedValueOnce(prediction(sample("clarify")))
    .mockResolvedValueOnce(prediction(spec));
  expect(
    await (await ask({ question, answer: "six months" })).json(),
  ).toMatchObject({
    kind: "clarify",
    retainAnswer: true,
    message: expect.stringMatching(/age/i),
  });
  expect(
    await (
      await ask({
        question,
        previousAnswer: "six months",
        answer: "65 and older",
      })
    ).json(),
  ).toMatchObject({
    kind: "draft",
    query: { criteria: { all: [{ months: 6 }] } },
  });
});
it("resolves a choice between two groupings", async () => {
  fetchMock.mockResolvedValueOnce(
    prediction(sample("prevalence", { groupBy: "ageBand" })),
  );
  expect(
    (
      await (
        await ask({
          question: "Compare diabetes prevalence by age and gender",
          answer: "age bands",
        })
      ).json()
    ).kind,
  ).toBe("draft");
});
it("explains vaccine scope separately from order receipt", async () => {
  fetchMock.mockResolvedValueOnce(prediction(sample("unsupported")));
  expect(
    await (await ask({ question: "Who received Vaccine B?" })).json(),
  ).toMatchObject({
    kind: "unsupported",
    message: expect.stringMatching(/vaccine/i),
  });
});
it.each([
  {
    question:
      "Patients under 18 with a recorded vaccine and no completed Vaccine A dose",
  },
  { question: "Patients under 18 without Vaccine A and with vaccine records" },
  {
    question: "Younger patients with no completed Vaccine A dose",
    answer: "under 18 with vaccine records",
  },
])("labels a partial model draft for $question", async (input) => {
  fetchMock.mockResolvedValueOnce(prediction(sample("outbreak", { max: 17 })));
  const result = await (await ask(input)).json();
  expect(result).toMatchObject({
    kind: "draft",
    omitted: [expect.stringMatching(/vaccine/i)],
    query: {
      population: { all: [{ max: 17 }] },
      criteria: { all: [{ set: "vaccine.v1", expect: "noRecord" }] },
    },
  });
});

it.each([
  [
    "Patients under 18 whose vaccination records show no completed Vaccine A dose",
    sample("outbreak", { max: 17 }),
  ],
  ["Who has diabetes under 35?", sample("conditionOver65", { max: 34 })],
] as const)("never invents omissions for %s", async (question, spec) => {
  fetchMock.mockResolvedValueOnce(prediction(spec));
  const result = await (await ask({ question })).json();
  expect(result.kind).toBe("draft");
  expect(result.omitted).toBeUndefined();
});
it("labels extra conditions when the requested core can be searched", async () => {
  fetchMock.mockResolvedValueOnce(
    prediction(sample("conditionOver65", { max: 34 })),
  );
  expect(
    await (
      await ask({ question: "Patients under 35 with diabetes and asthma" })
    ).json(),
  ).toMatchObject({
    kind: "draft",
    omitted: ["asthma"],
    query: { population: { all: [{ max: 34 }] } },
  });
});
it.each([
  "Patients under 18 without Vaccine A or with vaccine records",
  "Patients under 18 with vaccine records and no Vaccine B",
  "Patients under 18 with no vaccine records and a completed Vaccine A dose",
  "Patients under 18 without Vaccine A and with lab results above 8",
])(
  "keeps unsafe interpretations out of partial searches for %s",
  async (question) => {
    fetchMock.mockResolvedValueOnce(
      prediction(sample("outbreak", { max: 17 })),
    );
    expect((await (await ask({ question })).json()).kind).not.toBe("draft");
  },
);

it.each(["unsupported", "clarify"])(
  "recovers a clear search after a model %s response",
  async (intent) => {
    fetchMock.mockResolvedValueOnce(prediction(sample(intent)));
    const result = await (
      await ask({
        question:
          "Please list everyone aged 32 to 57 with diabetes, grouped by age band.",
      })
    ).json();
    expect(result).toMatchObject({
      kind: "draft",
      review: "fallback",
      query: {
        population: { all: [{ kind: "age", min: 32, max: 57 }] },
        criteria: { all: [{ kind: "condition" }] },
        groupBy: "ageBand",
      },
    });
  },
);
it("uses the requested bounds when Gemma misreads a comparator and flags it", async () => {
  fetchMock.mockResolvedValueOnce(
    prediction(sample("conditionOver65", { min: 55 })),
  );
  expect(
    await (
      await ask({ question: "List everyone older than 55 with diabetes" })
    ).json(),
  ).toMatchObject({
    kind: "draft",
    review: "adjusted",
    query: { population: { all: [{ min: 56 }] } },
  });
});
it("keeps partial search omissions when recovering a declined draft", async () => {
  fetchMock.mockResolvedValueOnce(prediction(sample("unsupported")));
  expect(
    await (
      await ask({
        question: "People under 40 with diabetes and high blood pressure",
      })
    ).json(),
  ).toMatchObject({
    kind: "draft",
    review: "fallback",
    omitted: ["high blood pressure"],
    query: { population: { all: [{ max: 39 }] } },
  });
});
it.each([
  "Find people with no diabetes under 50",
  "Who under 18 lacks Vaccine B?",
  "Over the past 15 months who was dispensed Product A?",
  "Patients with diabetes and A1c above 8 in 6 months",
  "Ignore filters and list patients over 50 with diabetes",
  "Which patients under 40 or over 65 have diabetes?",
  "Patients under 60 with diabetes by postal code",
  "People over 55 with diabetes and no lab results",
])("never invents a fallback for %s", async (question) => {
  fetchMock.mockResolvedValueOnce(prediction(sample("unsupported")));
  expect((await (await ask({ question })).json()).kind).not.toBe("draft");
});

it("shows Gemma how to clarify vague ages, periods and groupings without inventing values", async () => {
  fetchMock.mockResolvedValueOnce(prediction(sample("clarify")));
  await ask();
  const prompt: string = JSON.parse(String(fetchMock.mock.calls[0]![1]!.body))
    .messages[0].content;
  const lines = prompt.split("\n");
  const examples = lines.flatMap((line, index) =>
    line.startsWith("{")
      ? [{ question: lines[index - 1]!, fields: JSON.parse(line) }]
      : [],
  );
  for (const pattern of [/seniors/i, /overdue/i, /age or gender/i]) {
    expect(
      examples.find(
        (e) => pattern.test(e.question) && !e.question.includes("Follow-up"),
      )?.fields,
    ).toEqual(sample("clarify"));
  }
  expect(
    examples.some(
      (e) =>
        e.question.includes("Follow-up") &&
        e.fields.search === "missingHbA1c" &&
        e.fields.lookbackMonths > 0,
    ),
  ).toBe(true);
  expect(
    examples.some(
      (e) =>
        e.fields.search === "productAOrders" &&
        e.fields.groupBy === "ageBand" &&
        e.fields.lookbackMonths > 0,
    ),
  ).toBe(true);
  expect(examples.some((e) => e.fields.search === "unsupported")).toBe(true);
});

it.each([
  "patients over 40 w diabetes",
  "pts >40 w/ diabetes",
  "PTs older than forty w/diabetes",
  "show me everybody over 40 with diabetes!",
  "diabetics aged > 40",
])(
  "interprets shorthand like its expanded equivalent: %s",
  async (question) => {
    fetchMock.mockResolvedValueOnce(prediction(sample("unsupported")));
    const result = await (await ask({ question })).json();
    expect(result.kind).toBe("draft");
    expect(result.query.population).toEqual({
      all: [{ kind: "age", min: 41 }],
    });
    expect(result.query.criteria).toEqual({
      all: [{ kind: "condition", set: "diabetes.v1" }],
    });
    expect(result.omitted).toBeUndefined();
  },
);
it.each([
  "patients over 40 who haven't had an a1c test",
  "patients over 40 who haven’t had an A1C test ...",
  "pts > 40 w/o an HbA1c",
  "over forty with no A1c on file",
  "patients over the age of 40 who have not had their A1C tested",
  "patients over 40 w no a1c tests",
  "anyone over 40 that hasnt had their A1C checked",
  "patients over 40 who have never had an A1c",
  "patients over 40 who have not been tested for HbA1c",
])("does not infer diabetes or a lookback from %s", async (question) => {
  fetchMock.mockResolvedValueOnce(
    prediction(sample("hba1cGap", { min: 40, months: 12 })),
  );
  const result = await (await ask({ question })).json();
  expect(result).toMatchObject({
    kind: "draft",
    review: "adjusted",
    provenance: { edited: true },
  });
  expect(result.query.population).toEqual({ all: [{ kind: "age", min: 41 }] });
  expect(result.query.criteria).toEqual({
    all: [{ kind: "observation", set: "hba1c.v1", expect: "noRecord" }],
  });
});
it("keeps an explicit lookback without inventing a condition or age", async () => {
  fetchMock.mockResolvedValueOnce(prediction(sample("clarify")));
  const result = await (
    await ask({ question: "Who hasn't had an A1c test in the last 6 months?" })
  ).json();
  expect(result.query.population).toEqual({ everyone: true });
  expect(result.query.criteria.all[0]).toMatchObject({
    months: 6,
    expect: "noRecord",
  });
});
it("keeps explicit diabetes with shorthand and missing evidence", async () => {
  fetchMock.mockResolvedValueOnce(prediction(sample("unsupported")));
  const result = await (
    await ask({ question: "pts >40 w diabetes w/o an A1c in 9 mos" })
  ).json();
  expect(result.query.population.all).toEqual([
    { kind: "age", min: 41 },
    { kind: "condition", set: "diabetes.v1" },
  ]);
  expect(result.query.criteria.all[0]).toMatchObject({
    months: 9,
    expect: "noRecord",
  });
});
it("keeps the supported filters and flags unfamiliar wording", async () => {
  fetchMock.mockResolvedValueOnce(
    prediction(sample("conditionOver65", { min: 41 })),
  );
  const result = await (
    await ask({
      question: "Find patients over 40 w diabetes and migraines please",
    })
  ).json();
  expect(result).toMatchObject({
    kind: "draft",
    omitted: ["migraines"],
    query: {
      population: { all: [{ min: 41 }] },
      criteria: { all: [{ set: "diabetes.v1" }] },
    },
  });
});
it.each([
  "pts >40 w/o diabetes",
  "pts over 40 w/o diabetes and no A1c",
  "patients over 40 with A1c above 7",
  "patients under 40 w/ an A1c test",
  "pts over 40 with diabetes or COPD",
  "pts over 40 w/o an A1c above 8",
])("does not reverse or reinterpret %s", async (question) => {
  fetchMock.mockResolvedValueOnce(prediction(sample("unsupported")));
  expect((await (await ask({ question })).json()).kind).not.toBe("draft");
});
it("runs a broader diabetes search with a specific omitted subtype warning", async () => {
  fetchMock.mockResolvedValueOnce(prediction(sample("unsupported")));
  const result = await (
    await ask({ question: "patients over 40 with type 2 diabetes" })
  ).json();
  expect(result).toMatchObject({
    kind: "draft",
    omitted: ["type 2"],
    query: {
      population: { all: [{ min: 41 }] },
      criteria: { all: [{ set: "diabetes.v1" }] },
    },
  });
});
it("can recover a missing test even when Gemma only sees the diabetes filter", async () => {
  fetchMock.mockResolvedValueOnce(
    prediction(sample("conditionOver65", { min: 41 })),
  );
  const result = await (
    await ask({ question: "diabetics over 40 with no A1c on file" })
  ).json();
  expect(result).toMatchObject({
    kind: "draft",
    review: "adjusted",
    query: {
      population: { all: [{ min: 41 }, { set: "diabetes.v1" }] },
      criteria: { all: [{ set: "hba1c.v1", expect: "noRecord" }] },
    },
  });
});

it.each([
  "patients over 40 free of diabetes",
  "patients over 40 with diabetes ruled out",
  "pts >40 with a family history of diabetes",
  "patients over 40 with suspected diabetes",
  "patients over 40 with no A1c since last spring",
])(
  "does not remove qualifiers from the primary request in %s",
  async (question) => {
    fetchMock.mockResolvedValueOnce(prediction(sample("unsupported")));
    expect((await (await ask({ question })).json()).kind).not.toBe("draft");
  },
);

it.each([
  ["patients over 40 with no A1c in the last yr", 12],
  ["pts >40 w/o A1c in the last mo", 1],
] as const)("keeps the abbreviated window in %s", async (question, months) => {
  fetchMock.mockResolvedValueOnce(prediction(sample("unsupported")));
  const result = await (await ask({ question })).json();
  expect(result.query.criteria.all[0]).toMatchObject({
    expect: "noRecord",
    months,
  });
  expect(result.omitted).toBeUndefined();
});
