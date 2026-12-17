import type { useSavedSearches } from "./saved-searches";
import { rosterQuery, type Query } from "@fhirwatch/domain";
import {
  QueryBuilder,
  RuleFields,
  countRules,
  QuerySummary,
  snapshotDate,
} from "./query-builder";
import type { Catalog, Provenance } from "./run-client";
import "./editor.css";

export type Draft = { query: Query; provenance: Provenance };

export function initialDraft(
  catalog: Catalog,
  id = "roster",
  simulation = false,
): Draft {
  const preset = catalog.presets.find((p) => p.id === id);
  if (!preset)
    return {
      query: rosterQuery(catalog.dataset.asOf),
      provenance: {
        kind: "builder",
        templateId: "roster",
        revision: 1,
        edited: false,
      },
    };
  return {
    query: preset.query,
    provenance: {
      kind: simulation ? "simulation" : "preset",
      templateId: preset.id,
      revision: preset.revision,
      edited: false,
    },
  };
}

type Template = Provenance["templateId"];

const questions = {
  roster: ["All patients", "Browse all patients", "Refresh roster"],
  hba1cGap: [
    "Missing HbA1c results",
    "Who has diabetes and no recent HbA1c result on file?",
    "Find record gaps",
  ],
  prevalence: [
    "Diabetes across groups",
    "How common is recorded diabetes across groups?",
    "Compare groups",
  ],
  conditionOver65: [
    "Diabetes over age 65",
    "Who over 65 has recorded diabetes?",
    "Find patients",
  ],
  orderOver65: [
    "Product A orders over age 65",
    "Who over 65 has a Product A order?",
    "Find patients with orders",
  ],
  recall: [
    "Medication recall",
    "Who might need review after a recall?",
    "Find patients with orders",
  ],
  outbreak: [
    "Disease outbreak",
    "Who has no completed Vaccine A dose on file?",
    "Check vaccination records",
  ],
} satisfies Record<Template, string[]>;

export function actionName({ provenance }: Draft, advanced: boolean) {
  return advanced || provenance.kind === "gemma"
    ? "Find patients"
    : questions[provenance.templateId][2];
}

const icons = {
  roster: "M4 5h16M4 12h16M4 19h16",
  hba1cGap: "M8 3h8M10 3v6L4 19q-1 2 2 2h12q3 0 2-2L14 9V3M8 14h8",
  prevalence: "M4 20V10h3v10zM11 20V4h3v16zM18 20v-7h3v7z",
  conditionOver65: "M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21v-2a8 6 0 0 1 16 0v2",
  orderOver65:
    "M4 12 12 4a5.66 5.66 0 0 1 8 8l-8 8a5.66 5.66 0 0 1-8-8ZM8 8l8 8",
  recall: "M11 4 2 19q-.5 2 1.5 2h17q2 0 1.5-2L13 4q-1-2-2 0ZM12 10v4m0 3v.1",
  outbreak: "M2 12h5l3-9 4 18 3-9h5",
};

export function Questions({
  selected,
  saved,
  openSaved,
  selectedName,
  ask,
  asking,
  choose,
  advanced,
  build,
  running,
}: {
  selected: Template | null;
  saved: ReturnType<typeof useSavedSearches>;
  openSaved: (query: Query, name: string) => void;
  selectedName?: string | undefined;
  ask: (() => void) | null;
  asking: boolean;
  choose: (id: Template) => void;
  advanced: boolean;
  build: () => void;
  running: boolean;
}) {
  const activeName =
    !asking && saved.custom.find((entry) => entry.name === selectedName)?.name;
  const remove = (name: string, onClick: () => void) =>
    saved.managing && (
      <button
        type="button"
        className="remove-search"
        aria-label={`Remove ${name}`}
        onClick={onClick}
      >
        ×
      </button>
    );
  const card = (id: Template) => (
    <button
      key={id}
      type="button"
      aria-pressed={!advanced && !activeName && selected === id}
      onClick={() => choose(id)}
    >
      <span>
        <svg
          aria-hidden="true"
          width="19"
          height="19"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={icons[id]} />
        </svg>
      </span>
      {questions[id][0]}
    </button>
  );
  return (
    <fieldset
      className="card questions"
      disabled={running}
      aria-label="Choose a question"
    >
      {ask && (
        <button
          type="button"
          className="ask-gemma"
          aria-pressed={asking}
          onClick={ask}
        >
          Ask Gemma
        </button>
      )}
      <div className="saved-heading">
        <h3>Saved searches</h3>
        <button
          type="button"
          className="text-button"
          aria-expanded={saved.managing}
          onClick={() => saved.setManaging(!saved.managing)}
        >
          {saved.managing ? "Done" : "Manage"}
        </button>
      </div>
      {saved.temporary && (
        <p className="storage-warning" role="alert">
          Changes to saved searches will be lost on reload.
        </p>
      )}
      {saved.visible.map((id) => (
        <div key={id} className="saved-row">
          {card(id)}
          {remove(questions[id][0]!, () => saved.hide(id))}
        </div>
      ))}
      {saved.custom.map(({ name, query }) => (
        <div key={`custom-${name}`} className="saved-row">
          <button
            type="button"
            aria-pressed={activeName === name}
            onClick={() => openSaved(query, name)}
          >
            <span aria-hidden="true">
              <svg
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
              >
                <path d="M6 4h12v17l-6-4-6 4z" />
              </svg>
            </span>
            {name}
          </button>
          {remove(name, () => saved.remove(name))}
        </div>
      ))}
      {saved.managing && saved.hidden.length > 0 && (
        <button
          type="button"
          className="restore-searches text-button"
          onClick={saved.restore}
        >
          Restore defaults
        </button>
      )}
      <button
        type="button"
        className="custom"
        aria-pressed={advanced && !asking && !activeName}
        onClick={build}
      >
        Build your own
      </button>
      <h3>Simulate an event</h3>
      {card("recall")}
      {card("outbreak")}
    </fieldset>
  );
}

type EditorProps = {
  catalog: Catalog;
  draft: Draft;
  change: (draft: Draft) => void;
  simulation: boolean;
  advanced: boolean;
  running: boolean;
  customize: () => void;
  back: () => void;
  normalized: Query | undefined;
};

export function Editor({
  catalog,
  draft,
  change,
  simulation,
  advanced,
  running,
  customize,
  back,
  normalized,
}: EditorProps) {
  const { query, provenance } = draft;
  const { population, criteria } = query;
  const limit = countRules(population) + countRules(criteria) >= 8;
  const update = (fields: Partial<Query>) =>
    change({
      query: { ...query, ...fields },
      provenance: { ...provenance, edited: true },
    });
  const id = provenance.templateId;
  const recall = id === "recall";
  const gemma = provenance.kind === "gemma";
  const roster = id === "roster" && !advanced;
  const ageQuestion = id === "conditionOver65" || id === "orderOver65";
  const event = recall || id === "outbreak";
  const expression = ageQuestion || id === "outbreak" ? population : criteria;
  const parameter = "all" in expression ? expression.all[0] : undefined;
  return (
    <>
      <div className="card-title">
        <h2>
          {advanced
            ? "Custom search"
            : provenance.edited && ageQuestion
              ? id === "conditionOver65"
                ? "Recorded diabetes by age"
                : "Product A orders by age"
              : questions[id][1]}
        </h2>
        {catalog.gap && !roster && (
          <button
            type="button"
            className="text-button"
            disabled={running}
            onClick={back}
          >
            Reset
          </button>
        )}
      </div>
      {roster && (
        <p>
          {catalog.gap
            ? "Choose a question to preview the search, or inspect a patient below to explore the records."
            : "This dataset supports the patient roster only."}
        </p>
      )}
      {simulation && (
        <div className="qb-simulation">
          <h3>
            Simulated {recall ? "recall RX-014" : "outbreak"} ·{" "}
            {snapshotDate(query.asOf)}
          </h3>
          <p>
            {recall
              ? "A fictional manufacturer reports a packaging mix-up affecting Product A, lot L-27. Choose how far back to check orders. The search matches the product code directly or through a linked medication. It excludes drafts, cancellations and entries made in error."
              : "A fictional regional alert prompts a review of Vaccine A records. Choose an age range for this exercise. There is no location or exposure filter."}
          </p>
          <p className="qb-origin">
            Local simulation only. No alert will be sent.
          </p>
        </div>
      )}
      {advanced && (
        <>
          <label>
            Preset
            <select
              value={provenance.templateId}
              onChange={(e) => change(initialDraft(catalog, e.target.value))}
            >
              <option value="roster">All patients</option>
              {catalog.presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <QueryBuilder
            name="Population"
            expression={population}
            population
            limit={limit}
            onChange={(population) => update({ population })}
          />
          <QueryBuilder
            name="Criteria"
            expression={criteria}
            population={false}
            limit={limit}
            onChange={(criteria) => update({ criteria })}
          />
          {limit && (
            <p className="qb-origin">
              8 rules used. Remove a rule to add another.
            </p>
          )}
        </>
      )}
      {!advanced &&
        !gemma &&
        parameter &&
        "kind" in parameter &&
        (event || ageQuestion || id === "hba1cGap") && (
          <div className="qb-parameter">
            <RuleFields
              guided
              rule={parameter}
              onChange={(rule) =>
                update(
                  expression === population
                    ? { population: { all: [rule] } }
                    : { criteria: { all: [rule] } },
                )
              }
            />
          </div>
        )}
      {(advanced || id === "prevalence") && (
        <label>
          Group by
          <select
            value={query.groupBy}
            onChange={(e) =>
              update({ groupBy: e.target.value as Query["groupBy"] })
            }
          >
            {(advanced || gemma) && <option value="none">None</option>}
            <option value="ageBand">Age band</option>
            <option value="administrativeGender">Administrative gender</option>
          </select>
        </label>
      )}
      {!roster && (
        <div className="preview">
          <h3>Who will we check?</h3>
          {id === "prevalence" && !advanced && (
            <p>
              {query.groupBy === "none"
                ? "Show the share of the whole population with a recorded diagnosis."
                : "Compare the share of people in each group with a recorded diagnosis."}{" "}
              Each person counts once.
            </p>
          )}
          {normalized ? (
            <QuerySummary
              query={query}
              historyStart={catalog.dataset.historyStart}
            />
          ) : (
            <p
              id="invalid-query"
              role="alert"
              className="failure"
              tabIndex={-1}
            >
              Check your rules before running the query.
            </p>
          )}
          {!advanced && (
            <button type="button" className="text-button" onClick={customize}>
              {simulation ? "Open in Explore" : "Edit all filters"}
            </button>
          )}
        </div>
      )}
      {normalized && (
        <details className="json-detail">
          <summary>Show query JSON</summary>
          <pre>{JSON.stringify(normalized, null, 2)}</pre>
        </details>
      )}
    </>
  );
}
