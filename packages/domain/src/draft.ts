import { z } from "zod";
import { querySchema, type Leaf } from "./query";

export const presetIds = [
  "conditionOver65",
  "orderOver65",
  "hba1cGap",
  "prevalence",
  "recall",
  "outbreak",
] as const;
// The provider proposes a closed specification. It never names a FHIR field,
// destination or arbitrary code. Null means the question supplied no bound.
const ageValue = z.int().min(0).max(130).nullable();
export const draftIntent = z.strictObject({
  search: z.enum([
    "diabetes",
    "missingHbA1c",
    "diabetesPrevalence",
    "productAOrders",
    "missingVaccineA",
    "clarify",
    "unsupported",
  ]),
  ageMin: ageValue,
  ageMax: ageValue,
  lookbackMonths: z.int().min(1).max(120).nullable(),
  groupBy: z.enum(["ageBand", "administrativeGender", "none"]).nullable(),
});

type Age = Extract<Leaf, { kind: "age" }>;
const unsupported = { kind: "unsupported" } as const;
const clarify = { kind: "clarify" } as const;

const units =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " ",
  );
const tens =
  "zero ten twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const words = new RegExp(
  "\\b(" +
    tens.slice(2).join("|") +
    ")([ -](" +
    units.slice(1, 10).join("|") +
    "))?\\b|\\b(" +
    units.join("|") +
    ")\\b",
  "g",
);
function normalize(text: string) {
  return text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(
      /\b(?:haven't|hasn't|hadn't|have not|has not|had not) (?:had|received|gotten)\b/g,
      "without",
    )
    .replace(
      /\b(?:haven't|hasn't|don't|doesn't|didn't|do not|does not|did not) (?:have|show|get)\b/g,
      "without",
    )
    .replace(
      /\b(?:(?:an?|their) )?(?:hba1c|a1c|haemoglobin a1c|hemoglobin a1c)\b/g,
      "a1c",
    )
    .replace(
      /\b(?:in|over) the (?:last|past) (?:a |one )?year\b/g,
      "in 12 months",
    )
    .replace(
      /\b(?:haven't|hasn't|have not|has not) been tested for a1c\b/g,
      "without a1c",
    )
    .replace(/\bbetween (?:the )?ages? of\b/g, "between ages")
    .replace(
      /\bin their (\d{1,2}0)s\b/g,
      (_, start) => `aged ${start} to ${Number(start) + 9}`,
    )
    .replace(/\b(?:year|years)[ -]old\b/g, "years old")
    .replace(
      /\byears? (?=(?:and|or) (?:over|under|older|younger|above|below|up)\b)/g,
      "",
    )
    .replace(
      /\b(?:aged?|ages) (\d+) (?:through|to) (\d+) years\b/g,
      "age $1 to $2",
    )
    .replace(/\b(?:and|or) above\b/g, "or above")
    .replace(/\b(\d+) (through|to) age (\d+)\b/g, "$1 $2 $3")
    .replace(/\bat least one (?=(?:product a )?(?:order|prescription)\b)/g, "")
    .replace(/\beven one completed dose\b/g, "a completed dose")
    .replace(
      /\b(?:listed|recorded) as an? (?:active )?condition\b/g,
      "documented",
    )
    .replace(/\boutbreak follow[- ]up\b/g, "outbreak review")
    .replace(
      /\b(?:without grouping|no grouping|one figure for everyone|one overall)\b/g,
      "overall",
    )
    .replace(
      /\b(?:entire|whole) (?:patient )?(?:roster|population)\b/g,
      "overall",
    )
    .replace(/\bdiabetes (?:mellitus|diagnosis)\b/g, "diabetes")
    .replace(/\boverdue for a1c\b/g, "missing recent a1c")
    .replace(/[?:,.]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseBounds(input: string) {
  let age: Age | undefined;
  let months: number | undefined;
  let invalid = false;
  const set = (min?: number, max?: number) => {
    if (age) invalid = true;
    age = {
      kind: "age",
      ...(min === undefined ? {} : { min }),
      ...(max === undefined ? {} : { max }),
    };
    return " AGE ";
  };
  const text = input
    .replace(words, (_, t, _space, u, single) =>
      String(
        t
          ? 10 * tens.indexOf(t) + (u ? units.indexOf(u) : 0)
          : units.indexOf(single),
      ),
    )
    .replace(/\b(?:a|an) (year|month)\b/g, "1 $1")
    .replace(
      /\b((?:(?:over|under|above|below|than|at least|at most) (?:age )?|\d+\s*(?:to|through|and|[-–])\s*)\d+) years?(?: old)?\b/g,
      "$1",
    )
    .replace(/\b(\d+)[ -]years? old\b(?! (?:or|and))/g, "age $1 to $1")
    .replace(
      /\b(\d+) years? (?!old)(?=(?:or|and) (?:older|younger|over|under))/,
      "$1 ",
    )
    .replace(/\b(?:last|past) year\b/g, "1 year")
    .replace(/\b(\d+)\s*[- ]?\s*(months?|years?)(?! old)\b/g, (_, n, unit) => {
      if (months !== undefined) invalid = true;
      months = Number(n) * (unit.startsWith("year") ? 12 : 1);
      return " WINDOW ";
    })
    .replace(/\b(\d+) up to and including (?:age )?(\d+)\b/g, "$1 through $2")
    .replace(/\bbetween ages? (\d+) and (\d+)\b/g, "ages $1 to $2")
    .replace(/\bbetween (\d+) and (\d+)\b/g, (_, a, b) =>
      set(Number(a), Number(b)),
    )
    .replace(/\b(\d+)\s*(?:to|through|[-–])\s*(\d+)\b/g, (_, a, b) =>
      set(Number(a), Number(b)),
    )
    .replace(
      /\b(\d+)\s*(?:years? old )?(?:(?:and|or) (older|above|over|up|younger|under|below)\b|\+)/g,
      (_, n, op) =>
        ["younger", "under", "below"].includes(op)
          ? set(undefined, Number(n))
          : set(Number(n)),
    )
    .replace(
      /(?:\b(over|above|older than|greater than|under|below|younger than|less than|at least|at most)\b|([<>]=?))\s*(?:age )?(\d+)\b/g,
      (_, word, symbol, n) => {
        const op = word ?? symbol;
        const value = Number(n);
        if (["under", "below", "younger than", "less than", "<"].includes(op))
          return set(undefined, value - 1);
        if (["at most", "<="].includes(op)) return set(undefined, value);
        return set(value + (["at least", ">="].includes(op) ? 0 : 1));
      },
    )
    .replace(
      /\b(?:aged?|ages) (\d+)\b/g,
      (_, n) => "age " + set(Number(n), Number(n)),
    );
  return {
    age,
    months,
    text,
    invalid: invalid || /[0-9<>+]/.test(text.replace(/\b(?:hb)?a1c\b/g, "")),
  };
}

// An English vocabulary guard catches unsupported qualifiers even when
// the model guesses a familiar intent. Unknown words require a manual edit.
const common = `
a an the please i me my we us our who which what how many much is are was were does do has have had
show get give list find identify count see of for from in during within on and with among all any this
there that those where whose people patients population individuals everyone persons patient person
matching match known age ages aged older younger
currently could can would you tell display return anyone years old inclusive their look check roster
want to need like help pull bring up include including list identify show having living diagnosed
whom searching search retrieve select provide distinct kindly
`;
const diabetesWords =
  "confirmed active diagnosis diagnoses diagnosed diabetes diabetic diabetics";
const recordWords = "record recorded records documentation documented file";
const orders =
  "order orders ordered prescription prescriptions written medication product placed";
const windowWords = "last past previous most";
const vocabulary = {
  conditionOver65:
    diabetesWords +
    " share prevalence percentage rate proportion percent fraction common",
  prevalence:
    diabetesWords +
    " common compare break broken down to by prevalence rate rates percent percentage proportion distribution grouped group groups band bands gender administrative across overall share fraction brackets bracket breakdown per categories category each",
  orderOver65: orders + " by at ever been",
  recall: [
    orders,
    windowWords,
    "recall recalled review screen screening across them",
  ].join(" "),
  hba1cGap: [diabetesWords, windowWords, "but still yet"].join(" "),
  outbreak: "outbreak review",
};

// An absence search can represent one evidence clause. Consume that clause
// once, then check the remainder with no evidence nouns in its vocabulary.
// Another clause, even one with unfamiliar terminology, must fail closed.
const absence = {
  outbreak:
    /\b(?:no|without|lacking|lack|lacks|missing) (?:a |any )?(?:(?:record|documentation) (?:of |for ))?(?:a )?(?:recorded |documented )?(?:completed )?(?:doses? of )?vaccine a(?: (?:doses?|vaccination|immunization))?(?: record)?\b/,
  hba1cGap:
    /\b(?:no|without|lacking|lack|lacks|missing) (?:an? |any )?(?:(?:record|documentation|results?|tests?) (?:of |for ))?(?:an? )?(?:qualifying )?(?:recorded |documented )?a1c(?: (?:lab|test))?(?: (?:tests?|results?|measurements?|labs?))?(?: (?:done|checked|taken))?\b|\ba1c (?:record )?gap\b/,
};

function consumeAbsence(intent: keyof typeof absence, text: string) {
  const match = absence[intent].exec(text);
  if (!match) return;
  // A record type can qualify this absence only at the clause boundary.
  const recordType =
    intent === "outbreak" ? "(?:immunization|vaccination)" : "lab";
  const records = "(?:" + recordType + " )?records";
  const before = text
    .slice(0, match.index)
    .replace(new RegExp("\\bwhose " + records + " (?:show )?$"), "");
  const after = text
    .slice(match.index + match[0].length)
    .replace(
      new RegExp(
        "^(?: (?:recorded|documented))?(?: (?:on file|on record|in their " +
          records +
          "))?\\b",
      ),
      "",
    );
  const remaining = (before + " " + after).trim();
  if (intent === "outbreak") return remaining;
  // Documentation of the diabetes diagnosis belongs to the population.
  return remaining
    .replace(/\b(?:recorded|documented) (diabetes|diabetic)\b/g, "$1")
    .replace(
      /\bdiabetes (?:record|documented|recorded|on file)\b/g,
      "diabetes",
    );
}

type Intent = (typeof presetIds)[number];
function checkMeaning(
  intent: Intent,
  text: string,
  age: Age | undefined,
  months: number | undefined,
) {
  // Keep each parsed qualifier in place until its subject is verified. For
  // example, "above 8" after "A1c" cannot safely become an age filter.
  if (
    age &&
    !/\band (?:is|are) AGE\b/.test(text) &&
    !/(?:^|\b(?:who|those|anyone|everyone|people|patients?|individuals|persons?|diabetics?|diabetes|ages?|aged)(?: who)?(?: are| is)?) ?AGE\b/.test(
      text,
    )
  )
    return unsupported;
  // Only a single evidence requirement fits each preset. Reject repeated
  // evidence or unbounded history instead of substituting a default window.
  if (intent === "hba1cGap" || intent === "recall") {
    if (
      /\b(?:any|all)\b(?! (?:ages|patients|people|individuals|persons)\b)/.test(
        text,
      )
    )
      return unsupported;
  }
  if (months !== undefined) {
    const prefix = text.slice(0, text.indexOf("WINDOW")).trim();
    const leadingWindow =
      /^(?:in|over|during|within)(?: (?:the )?(?:last|past|previous))?$/.test(
        prefix,
      ) && !/\bdiagnosed\b/.test(text);
    if (intent === "hba1cGap") {
      if (/\bgone WINDOW without\b/.test(text)) {
        text = text.replace(/\bgone WINDOW without\b/, "without");
      } else if (
        !leadingWindow &&
        !/\ba1c(?: (?:lab|test|result|measurement|record|on|file|their|done|checked|taken|for|during|in|within|the|last|past|previous|from|over|of|any|documented|recorded|missing|gap)s?)*$/.test(
          prefix,
        )
      )
        return unsupported;
    } else if (intent === "recall") {
      if (
        !leadingWindow &&
        !/\b(?:orders?|prescriptions?|ordered|product a|recall)(?: (?:written|placed|across all ages|for|during|in|within|the|last|past|previous|from|over|of|on|file))*$/.test(
          prefix,
        )
      )
        return unsupported;
    } else return unsupported;
  }
  text = text
    .replace(/\b(age|aged) AGE today\b/g, "$1 AGE")
    .replace(
      /\bAGE\b|(?:\bover (?:the )?(?:last |past |previous )?)?WINDOW/g,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
  const gap = intent === "outbreak" || intent === "hba1cGap";
  if (gap) {
    const remaining = consumeAbsence(intent, text);
    if (remaining === undefined) return unsupported;
    text = remaining;
  }
  const allowed = new Set(
    [common, vocabulary[intent], gap ? "" : recordWords]
      .join(" ")
      .trim()
      .split(/\s+/),
  );
  if (
    text &&
    text
      .trim()
      .split(/\s+/)
      .some((w) => !allowed.has(w))
  )
    return unsupported;
  if (/\b(older|younger|recent)\b/.test(text)) return clarify;

  if (!age && ["conditionOver65", "orderOver65", "outbreak"].includes(intent))
    return clarify;

  if (intent === "outbreak") return;
  if (intent === "orderOver65" || intent === "recall") {
    if (!/\bproduct a\b/.test(text)) return unsupported;
    // Historical orders cannot establish current medication use.
    if (/\bcurrently\b|\bon\b(?! (?:file|order)\b)/.test(text))
      return unsupported;
    if (!/\b(orders?|ordered|prescriptions?)\b/.test(text)) return clarify;
    return;
  }
  if (!/\b(diabetes|diabetics?)\b/.test(text)) return unsupported;
}

// All explanations are application-owned. Never echo arbitrary model output.
const messages = {
  age: "What age range should I use? For example, 65 and older or 50 to 70.",
  period: "How far back should I check? For example, 6 months or 1 year.",
  grouping:
    "How should I group these results? Choose age bands, administrative gender or overall.",
  criteria:
    "Which records and filters should I use? Add a specific age, time window or grouping.",
  orders:
    "The demo has Product A orders only. It cannot confirm dispensing, current use or receipt of a specific lot.",
  lab: "I can check for a missing HbA1c result in people with diabetes. I cannot combine it with a separate lab requirement or filter by lab value.",
  vaccine:
    "I can check for a missing completed Vaccine A dose by age. I cannot also require a separate vaccine record, location or immunity.",
  medication:
    "Only Product A orders are available. Specify an age range or a review period.",
  scope:
    "This demo supports diabetes, missing HbA1c results, Product A orders and missing Vaccine A doses. Try one of those questions.",
  bounds:
    "I could not verify the requested ages or dates. Use whole years of age and a time window within the displayed history.",
  ambiguity:
    "I could not verify every filter in this question. Try one supported question at a time or use Build your own.",
  action:
    "Drafting supports read-only searches. It cannot export records, execute commands or ignore filters.",
};
type Reason = keyof typeof messages;
function explain(kind: "clarify" | "unsupported", reason: Reason) {
  return { kind, message: messages[reason] };
}

function refusal(text: string): Reason {
  if (/\b(vaccine|vaccination|immunity|immunization)\b/.test(text))
    return "vaccine";
  if (
    /\b(lot|lots|received|receipt|dispensed|taking|ingested|currently on)\b/.test(
      text,
    )
  )
    return "orders";
  if (/\ba1c\b/.test(text)) return "lab";
  if (/\b(product|drug|medication|prescription)\b/.test(text))
    return "medication";
  if (!/\b(diabetes|diabetics?)\b/.test(text)) return "scope";
  return "ambiguity";
}
const vagueAge =
  /\b(?:older|younger|elderly|seniors?|(?:over|under|above|below) (?:a certain age|the age cutoff)|age cutoff)\b(?! (?:than|and|or))/;
const vaguePeriod =
  /\b(?:recently|recent|(?:few|several|some) (?:months?|years?))\b/;
const vagueGrouping =
  /\b(?:age(?: (?:bands?|groups?|brackets?))? (?:or|and) (?:administrative )?gender|(?:administrative )?gender (?:or|and) age(?: (?:bands?|groups?|brackets?))?|across groups|by groups?|by categor(?:y|ies)|by demographic)\b/;
function missingDetail(text: string): Reason | undefined {
  if (vaguePeriod.test(text)) return "period";
  if (vagueGrouping.test(text)) return "grouping";
  if (vagueAge.test(text) && !/(?:and|or) (?:older|younger)/.test(text))
    return "age";
}

// Resolve just the missing slot. Do not let a follow-up replace a population,
// change a drug or discard existing constraints.
function followUp(text: string, answer: string, reason: Reason | undefined) {
  if (reason === "period" || /\b(?:months?|years?)$/.test(answer)) {
    const base = text.replace(vaguePeriod, "").replace(/\s+/g, " ");
    const subject =
      /\ba1c(?: (?:lab|test|result|measurement|record|on|file|done|checked|taken)s?)*(?: in their records)?\b/;
    if (subject.test(base))
      return base.replace(subject, (match) => match + " in " + answer);
    return base + " in " + answer;
  }
  if (
    reason === "grouping" ||
    /^(?:age bands?|administrative gender|gender|overall)$/.test(answer)
  ) {
    const by = /^(?:age bands?|(?:administrative )?gender)$/.test(answer)
      ? "by "
      : "";
    return text.replace(vagueGrouping, "") + " " + by + answer;
  }
  return text.replace(vagueAge, "") + " age " + answer;
}

// Resolve only subjects with a corresponding catalog template. Each candidate
// must still pass the evidence, qualifier, date and schema checks below.
function sourceTemplate(
  text: string,
  age: Age | undefined,
): Intent | undefined {
  if (/\ba1c\b/.test(text)) return "hba1cGap";
  if (/\bvaccine a\b/.test(text)) return "outbreak";
  if (/\bproduct a\b/.test(text)) return age ? "orderOver65" : "recall";
  if (/\b(?:diabetes|diabetics?)\b/.test(text))
    return age ? "conditionOver65" : "prevalence";
}

const searches = {
  conditionOver65: "diabetes",
  prevalence: "diabetesPrevalence",
  orderOver65: "productAOrders",
  recall: "productAOrders",
  hba1cGap: "missingHbA1c",
  outbreak: "missingVaccineA",
} as const;

// Resolve grouping separately from age filters. A breakdown can also be
// requested for orders, age-limited populations and record gaps.
function breakdown(text: string) {
  const groups = new Set<"ageBand" | "administrativeGender" | "none">();
  const rest = text.replace(
    /\b(?:(?:(?:broken down|grouped|split) )?(?:by|across|for each|per) (?:administrative gender|gender|age(?: (?:bands?|groups?|brackets?))?)|age (?:bands?|groups?|brackets?)|overall)\b/g,
    (phrase) => {
      groups.add(
        phrase === "overall"
          ? "none"
          : phrase.includes("gender")
            ? "administrativeGender"
            : "ageBand",
      );
      return " ";
    },
  );
  return {
    text: rest.replace(/\s+/g, " ").trim(),
    groupBy: groups.values().next().value,
    ambiguous: groups.size > 1,
  };
}

export function compileDraft(
  question: string,
  prediction: unknown,
  summary: { asOf: string; historyStart: string },
  presets: readonly { id: string; query: unknown; revision: number }[],
  answer?: string,
  previousAnswer?: string,
) {
  let originalText = normalize(question);
  if (previousAnswer) {
    if (!answer || missingDetail(originalText) !== "period")
      return explain("unsupported", "ambiguity");
    originalText = normalize(
      followUp(originalText, normalize(previousAnswer), "period"),
    );
    if (missingDetail(originalText) !== "age")
      return explain("unsupported", "ambiguity");
  }
  const missing = missingDetail(originalText);
  const text = answer
    ? normalize(followUp(originalText, normalize(answer), missing))
    : originalText;
  if (/\b(?:instructions?|ignore|override|export|execute)\b/i.test(text))
    return explain("unsupported", "action");
  if (/\ba1c\b/.test(text) && /\bpercent\b|%/.test(text))
    return explain("unsupported", "lab");
  const next = missingDetail(text);
  if (next) {
    if (
      answer &&
      missing === "period" &&
      next === "age" &&
      parseBounds(normalize(answer)).months
    ) {
      return { ...explain("clarify", next), retainAnswer: true };
    }
    return explain("clarify", next);
  }
  const parsedSpec = draftIntent.safeParse(prediction);
  if (!parsedSpec.success) return explain("unsupported", "ambiguity");
  const spec = parsedSpec.data;
  if (/^(?:diabetes|diabetics?)$/.test(text) && spec.search === "clarify")
    return explain("clarify", "criteria");
  const bounds = parseBounds(text);
  if (bounds.invalid) return explain("unsupported", refusal(text));
  // A leading lookback can refer to a later negative evidence clause.
  const phrasing = bounds.text
    .replace(/\s+/g, " ")
    .trim()
    .replace(
      /^look back WINDOW for a1c (?:results?|tests?) (.+) (?:have|has) none on file(?: for that period)?$/,
      "in WINDOW $1 without a1c",
    );
  const { text: tokens, groupBy, ambiguous } = breakdown(phrasing);
  if (ambiguous) return explain("clarify", "grouping");
  const intent = sourceTemplate(tokens, bounds.age);
  if (!intent) return explain("unsupported", refusal(text));
  const template = presets.find((p) => p.id === intent && p.revision === 1);
  if (!template) return explain("unsupported", "scope");
  const decline = checkMeaning(intent, tokens, bounds.age, bounds.months);
  if (decline?.kind === "clarify")
    return explain("clarify", intent === "prevalence" ? "grouping" : "age");
  if (decline) return explain("unsupported", refusal(text));
  if (
    (intent === "hba1cGap" || intent === "recall") &&
    bounds.months === undefined
  )
    return explain("clarify", "period");
  if (
    intent === "prevalence" &&
    !groupBy &&
    /\b(?:compare|group|breakdown|break down)\b/.test(tokens)
  )
    return explain("clarify", "grouping");

  // A refusal or disagreement is a review signal, never a source of new
  // filters. Use only values independently established from the request.
  const declined = spec.search === "unsupported" || spec.search === "clarify";
  const sameFamily =
    spec.search === searches[intent] ||
    ((spec.search === "diabetes" || spec.search === "diabetesPrevalence") &&
      (intent === "prevalence" || intent === "conditionOver65"));
  if (!declined && !sameFamily) return explain("unsupported", refusal(text));
  const adjusted =
    spec.search !== searches[intent] ||
    (bounds.age?.min ?? null) !== spec.ageMin ||
    (bounds.age?.max ?? null) !== spec.ageMax ||
    (bounds.months ?? null) !== spec.lookbackMonths ||
    (groupBy ?? null) !== spec.groupBy;
  const review = declined
    ? ("fallback" as const)
    : adjusted
      ? ("adjusted" as const)
      : undefined;
  const schema = querySchema(summary.asOf, summary.historyStart, true);
  const original = schema.parse(template.query);
  const query = structuredClone(original);
  const { age, months } = bounds;
  if (age) {
    query.population = {
      all:
        intent === "hba1cGap"
          ? [age, { kind: "condition", set: "diabetes.v1" }]
          : [age],
    };
  }
  if (months !== undefined && "all" in query.criteria) {
    const rule = query.criteria.all[0];
    if (
      rule &&
      "kind" in rule &&
      (rule.kind === "medicationOrder" || rule.kind === "observation")
    )
      rule.months = months;
  }
  if (groupBy) query.groupBy = groupBy;
  else if (intent === "prevalence") query.groupBy = "none";
  const parsed = schema.safeParse(query);
  if (!parsed.success)
    return {
      kind: "unsupported" as const,
      message:
        messages.bounds +
        " Available dates are " +
        summary.historyStart +
        " through " +
        summary.asOf +
        ".",
    };
  return {
    kind: "draft" as const,
    query: parsed.data,
    ...(review ? { review } : {}),
    provenance: {
      kind: "gemma" as const,
      templateId: intent,
      revision: 1 as const,
      edited: JSON.stringify(parsed.data) !== JSON.stringify(original),
    },
  };
}
