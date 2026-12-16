import { rosterQuery, type Query } from "@fhirwatch/domain";
import {
  QueryBuilder,
  RuleFields,
  countRules,
  describe,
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

type EditorProps = {
  catalog: Catalog;
  draft: Draft;
  change: (draft: Draft) => void;
  simulation: boolean;
  switchMode: (simulation: boolean, copy?: boolean) => void;
  normalized: Query | undefined;
};

export function Editor({
  catalog,
  draft,
  change,
  simulation,
  switchMode,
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
  const recall = provenance.templateId === "recall";
  const eventRule = recall ? criteria : population;
  const parameter = "all" in eventRule ? eventRule.all[0] : undefined;
  return (
    <>
      {catalog.gap && (
        <>
          <div className="qb-switch">
            <button
              type="button"
              aria-pressed={!simulation}
              onClick={() => switchMode(false)}
            >
              Explore
            </button>
            <button
              type="button"
              aria-pressed={simulation}
              onClick={() => switchMode(true)}
            >
              Simulate
            </button>
          </div>
          {simulation ? (
            <div
              id="criteria"
              tabIndex={-1}
              className="qb-section"
              onKeyDown={(event) => {
                // Numeric parameters edit the draft. Only Run starts the simulation.
                if (
                  event.key === "Enter" &&
                  event.target instanceof HTMLInputElement
                )
                  event.preventDefault();
              }}
            >
              <label>
                Event
                <select
                  value={provenance.templateId}
                  onChange={(e) =>
                    change(initialDraft(catalog, e.target.value, true))
                  }
                >
                  <option value="recall">Medication recall</option>
                  <option value="outbreak">Disease outbreak</option>
                </select>
              </label>
              <div className="qb-simulation">
                <h3>{recall ? "Product A" : "Vaccine A"}</h3>
                <p>
                  {recall
                    ? "Find matching medication orders. Orders alone cannot establish exposure."
                    : "Find patients without a recorded completed dose. This does not establish immunity status."}
                </p>
              </div>
              {parameter && "kind" in parameter && (
                <RuleFields
                  recall={recall}
                  rule={parameter}
                  onChange={(rule) =>
                    update(
                      recall
                        ? { criteria: { all: [rule] } }
                        : { population: { all: [rule] } },
                    )
                  }
                />
              )}
              <p className="qb-origin">
                Local simulation only. No alert will be sent.
              </p>
              <button
                type="button"
                className="secondary"
                onClick={() => switchMode(false, true)}
              >
                Open in Explore
              </button>
            </div>
          ) : (
            <>
              <label>
                Preset
                <select
                  value={provenance.templateId}
                  onChange={(e) =>
                    change(initialDraft(catalog, e.target.value))
                  }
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
              <label>
                Group by
                <select
                  value={query.groupBy}
                  onChange={(e) =>
                    update({ groupBy: e.target.value as Query["groupBy"] })
                  }
                >
                  <option value="none">None</option>
                  <option value="ageBand">Age band</option>
                  <option value="administrativeGender">
                    Administrative gender
                  </option>
                </select>
              </label>
            </>
          )}
        </>
      )}
      <div className="preview">
        <h3>Query preview</h3>
        {(provenance.kind === "simulation" || provenance.edited) && (
          <p className="qb-origin">
            {provenance.kind === "simulation"
              ? recall
                ? "Simulated recall"
                : "Simulated outbreak"
              : "Custom query"}
            {provenance.edited && provenance.kind !== "builder"
              ? " · Edited"
              : ""}
          </p>
        )}
        {normalized ? (
          <>
            <p>
              {"everyone" in population
                ? "Start with everyone."
                : "Start with patients matching " +
                  describe(population) +
                  "."}{" "}
              {"everyone" in criteria
                ? "Include all eligible patients."
                : "Look for " + describe(criteria) + "."}
            </p>
            <details>
              <summary>Show query JSON</summary>
              <pre>{JSON.stringify(normalized, null, 2)}</pre>
            </details>
          </>
        ) : (
          <p id="invalid-query" role="alert" className="failure" tabIndex={-1}>
            Check your rules before running the query.
          </p>
        )}
      </div>
    </>
  );
}
