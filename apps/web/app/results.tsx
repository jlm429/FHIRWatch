import { useState } from "react";
import { isGapQuery } from "@fhirwatch/domain";
import { QuerySummary } from "./query-builder";
import { Patients } from "./patients";
import type { Result, Trace } from "./run-client";
import "./results.css";

export function SearchTrace({ trace }: { trace: Trace[] }) {
  return (
    <div className="trace">
      {trace.length === 0 && <p>No search pages received.</p>}
      {trace.map((item) => (
        <div key={item.resource}>
          <code>GET /{item.resource}</code>
          <span>
            {item.pages} {item.pages === 1 ? "page" : "pages"} · {item.records}{" "}
            records
          </span>
        </div>
      ))}
    </div>
  );
}

function RunDetails({ result }: { result: Result }) {
  const { provenance } = result;
  const resources = result.trace.map((item) => item.resource);
  return (
    <details className="audit">
      <summary>Run details</summary>
      {provenance && (
        <p className="run-origin">
          {provenance.kind === "simulation"
            ? "Simulation"
            : provenance.kind === "preset"
              ? "Preset"
              : provenance.kind === "gemma"
                ? "Gemma search"
                : "Builder"}{" "}
          · {provenance.templateId} v{provenance.revision}
          {provenance.edited ? " · edited" : ""}
        </p>
      )}

      <p>
        Verified FHIR R4 metadata, then checked each search against the
        snapshot. Each eligible patient counts once.
      </p>
      <SearchTrace trace={result.trace} />
      {resources.includes("Condition") && (
        <p>
          Conditions link by subject. The synthetic diabetes set uses active,
          confirmed records.
        </p>
      )}
      {(resources.includes("Observation") || result.interval) && (
        <p>
          Observations link by subject. The HbA1c set covers LOINC 4548-4 with
          numeric UCUM percent results only.
        </p>
      )}
      {resources.includes("MedicationRequest") && (
        <p>
          Medication orders link by subject. Product codes come from the order
          or a referenced Medication. Orders cannot establish use or lot
          exposure.
        </p>
      )}
      {resources.includes("Immunization") && (
        <p>
          Immunizations link by patient. A completed dose alone cannot establish
          immunity.
        </p>
      )}
      <h3>Executed query</h3>
      <pre>{JSON.stringify(result.query, null, 2)}</pre>
      <dl>
        {Object.entries({
          "Run ID": result.runId,
          Engine: result.engine,
          Duration: result.elapsedMs + " ms",
          "Query SHA-256": result.queryDigest,
          "Dataset SHA-256": result.datasetDigest,
          "Terminology SHA-256": result.terminologyDigest,
        }).map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

type Group = Result["groups"][number];
const percent = new Intl.NumberFormat("en", {
  style: "percent",
  maximumFractionDigits: 1,
});
function rate(group: Group) {
  return group.eligible
    ? percent.format(group.matched / group.eligible)
    : "No eligible patients";
}

function Comparison({
  result,
  selection,
  select,
}: {
  result: Result;
  selection: string | undefined;
  select: (group?: string) => void;
}) {
  const [table, setTable] = useState(false);
  const label =
    result.query.groupBy === "ageBand" ? "age band" : "administrative gender";
  function filter(g: Group) {
    return {
      type: "button" as const,
      "aria-pressed": selection === g.label,
      "aria-label": `Filter by ${g.label}, ${g.matched} of ${g.eligible} match, ${rate(g)}, ${g.unknown} unclear`,
      onClick: () => select(selection === g.label ? undefined : g.label),
    };
  }
  return (
    <section className="comparison">
      <div className="card-title">
        <h3>Matches by {label}</h3>
        <button
          type="button"
          className="text-button"
          onClick={() => setTable(!table)}
        >
          {table ? "View as chart" : "View as data"}
        </button>
      </div>
      <p className="chart-hint">
        Select a group to see patients. Percentages use eligible people in each
        group.
      </p>
      {table ? (
        <table aria-label={"Matches by " + label} className="group-data">
          <thead>
            <tr>
              <th scope="col">Group</th>
              <th scope="col">Matches</th>
              <th scope="col">Eligible</th>
              <th scope="col">Percent</th>
              <th scope="col">Unclear</th>
            </tr>
          </thead>
          <tbody>
            {result.groups.map((g) => (
              <tr key={g.label}>
                <th scope="row">
                  <button className="text-button" {...filter(g)}>
                    {g.label}
                  </button>
                </th>
                <td data-field="Matches">{g.matched}</td>
                <td data-field="Eligible">{g.eligible}</td>
                <td data-field="Percent">{rate(g)}</td>
                <td data-field="Unclear">{g.unknown}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="bars">
          {result.groups.map((g) => (
            <button className="group-bar" key={g.label} {...filter(g)}>
              <span>{g.label}</span>
              <span aria-hidden="true" className="track">
                <span style={{ width: g.eligible ? rate(g) : "0%" }} />
              </span>
              <strong>{rate(g)}</strong>
              <span className="counts">
                {g.matched} of {g.eligible} · {g.unknown} unclear
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

const views = {
  "All eligible": ["match", "miss", "gap", "recorded", "unclear", "roster"],
  Matches: ["match", "gap", "roster"],
  Unclear: ["unclear"],
  Excluded: ["excluded"],
  "Eligibility unclear": ["uncertainEligibility"],
};
type View = keyof typeof views;
function Drilldown({ result, roster }: { result: Result; roster: boolean }) {
  const [group, setGroup] = useState<string>();
  const defaultView =
    result.provenance?.kind === "gemma" && !roster ? "Matches" : "All eligible";
  const [view, setView] = useState<View>(defaultView);
  const grouped = result.query.groupBy !== "none" && result.groups.length > 0;
  const filtered = result.rows.filter((r) => !group || r.group === group);
  const rows = filtered.filter((row) => views[view].includes(row.status));
  const eligibleLabel = view === "All eligible" ? "Eligible patients" : view;
  function chooseGroup(label?: string) {
    setGroup(label);
    setView(defaultView);
  }
  return (
    <>
      {grouped && (
        <Comparison result={result} selection={group} select={chooseGroup} />
      )}
      <div className="drilldown">
        <div className="card-title">
          <h3>Patients</h3>
          {group && (
            <button
              className="text-button clear-group"
              type="button"
              aria-label={"Clear " + group + " filter"}
              onClick={() => chooseGroup()}
            >
              {group} ×
            </button>
          )}
        </div>
        {!roster && (
          <div
            className="patient-filters"
            role="group"
            aria-label="Patient filters"
          >
            {Object.entries(views).map(([name, states]) => {
              const outside =
                name === "Eligibility unclear" || name === "Excluded";
              const count = (outside ? result.rows : filtered).filter((row) =>
                states.includes(row.status),
              ).length;
              if (outside && !count) return null;
              return (
                <button
                  className="text-button"
                  type="button"
                  aria-pressed={view === name}
                  key={name}
                  onClick={() => {
                    if (outside) setGroup(undefined);
                    setView(name as View);
                  }}
                >
                  {name === "Matches" &&
                  result.provenance?.templateId === "recall" ? (
                    "Review " + count + (count === 1 ? " match" : " matches")
                  ) : name === "Unclear" &&
                    result.provenance?.templateId === "recall" ? (
                    "Inspect " +
                    count +
                    " unclear " +
                    (count === 1 ? "case" : "cases")
                  ) : (
                    <>
                      {name} <span>{count}</span>
                    </>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <Patients
        key={JSON.stringify([group, view])}
        rows={rows}
        label={roster ? "All patients" : eligibleLabel}
        roster={roster}
        result={result}
      />
    </>
  );
}

function outcome(query: Result["query"]) {
  const { criteria } = query;
  if ("everyone" in criteria) return "match";
  const items = "all" in criteria ? criteria.all : criteria.any;
  const rule = items[0];
  if (items.length !== 1 || !rule || !("kind" in rule)) return "match";
  switch (rule.kind) {
    case "medicationOrder":
      return "have matching orders";
    case "condition":
      return "have recorded diabetes";
    case "observation":
      return rule.expect === "noRecord"
        ? "have no qualifying HbA1c result on file"
        : "have a qualifying HbA1c result";
    case "immunization":
      return rule.expect === "noRecord"
        ? "have no completed Vaccine A dose on file"
        : "have a completed Vaccine A dose on file";
    default:
      return "match";
  }
}

export function Results({ result, stale }: { result: Result; stale: boolean }) {
  const { query, eligible, matched, unknown, provenance } = result;
  const gap = isGapQuery(query);
  const roster = "everyone" in query.population && "everyone" in query.criteria;
  const title = roster
    ? "Patient roster"
    : gap
      ? "HbA1c record gap"
      : provenance?.templateId === "prevalence" && !provenance.edited
        ? "Recorded diabetes prevalence"
        : "Population results";
  return (
    <>
      <div className="result-top">
        <div className="card-title">
          <h2>{title}</h2>
          <span className="elapsed">{result.elapsedMs} ms</span>
        </div>
        {roster ? (
          <p>All {eligible} synthetic patients in this snapshot.</p>
        ) : (
          <>
            <p className="metric">
              {!eligible
                ? "No eligible patients"
                : `${matched} of ${eligible} eligible patients ${gap ? "have a record gap" : outcome(query)}`}
            </p>
            <QuerySummary
              query={query}
              completed
              notesOnly={provenance?.kind === "gemma"}
            />
            {result.uncertainEligibility > 0 && (
              <p className="scope-note">
                {result.uncertainEligibility} with unclear eligibility outside
                this count.
              </p>
            )}
            {!matched && !stale && (
              <a href="#query-editor">
                {eligible ? "Edit criteria" : "Edit population"}
              </a>
            )}
            <div className="breakdown">
              <div>
                <strong>{matched}</strong>
                {gap ? "Record gap" : "Matches"}
              </div>
              <div>
                <strong>{unknown}</strong>Evidence unclear
              </div>
              <div>
                <strong>{eligible - matched - unknown}</strong>
                {gap ? "Recorded" : "No match"}
              </div>
            </div>
          </>
        )}
        <RunDetails result={result} />
      </div>
      {!stale && (
        <Drilldown key={result.runId} result={result} roster={roster} />
      )}
    </>
  );
}
