import type { Expression, Query } from "@fhirwatch/domain";
import { describeLeaf, snapshotDate } from "./query-builder";
import type { Interpretation } from "./ask-gemma";

// The server supplies a canonical draft. Render the same rules passed to
// runQuery, never a second interpretation generated from the prompt.
function filters(expr: Expression, query: Query, start: string): string[] {
  if ("everyone" in expr) return ["All patients"];
  const group = "all" in expr ? expr.all : expr.any;
  const parts = group.map((r) => {
    if (!("kind" in r))
      return "(" + filters(r, query, start).join(" AND ") + ")";
    if (r.kind === "age") {
      if (r.min === undefined) return "Under " + (r.max! + 1) + " years old";
      if (r.max === undefined) return "Age " + r.min + " or older";
      return "Ages " + r.min + " to " + r.max + " inclusive";
    }
    const label = describeLeaf(r, query.asOf, start);
    const period =
      "months" in r && r.months
        ? " (" + r.months + (r.months === 1 ? " month)" : " months)")
        : "";
    return label[0]!.toUpperCase() + label.slice(1) + period;
  });
  return "all" in expr ? parts : [parts.join(" OR ")];
}
export function SearchSummary({
  query,
  interpretation,
  start,
  edit,
  customize,
  running,
}: {
  query: Query;
  interpretation: Interpretation;
  start: string;
  edit: () => void;
  customize: () => void;
  running: boolean;
}) {
  const { question, answers, omitted, review } = interpretation;
  const allHistory =
    "all" in query.criteria &&
    query.criteria.all.some(
      (rule) =>
        "kind" in rule &&
        rule.kind === "observation" &&
        rule.expect === "noRecord" &&
        rule.months === undefined,
    );
  const caution = review || omitted.length || allHistory;
  const grouping =
    query.groupBy === "none"
      ? "Whole population"
      : query.groupBy === "ageBand"
        ? "Age band"
        : "Administrative gender";
  const rules = [
    ...filters(query.population, query, start),
    ...filters(query.criteria, query, start),
  ];
  return (
    <div className="interpretation">
      <div className="card-title">
        <h2>Gemma search</h2>
        <button
          type="button"
          className="text-button"
          onClick={edit}
          disabled={running}
        >
          Edit question
        </button>
      </div>
      <p className="question-text">{question}</p>
      {answers.length > 0 && <p>Clarifications · {answers.join(" · ")}</p>}
      <div className="criteria-card">
        <h3>Search summary</h3>
        <ul>
          {rules.map((rule, i) => (
            <li key={i}>{rule}</li>
          ))}
        </ul>
        <p>
          As of {snapshotDate(query.asOf)} ·{" "}
          {query.groupBy === "none"
            ? grouping
            : "Grouped by " + grouping.toLowerCase()}
        </p>
      </div>
      <div
        className={caution ? "verify caution" : "verify"}
        role={caution ? "alert" : undefined}
      >
        {allHistory && (
          <p>
            <strong>All available history</strong> · We checked the full date
            range shown above. A missing result doesn’t tell us whether a test
            was performed.
          </p>
        )}
        {review && (
          <p>
            <strong className="review-title">Check the filters</strong>
            {review === "fallback"
              ? "Gemma couldn’t interpret the full question. FHIRWatch used the filters it recognized."
              : "Gemma and FHIRWatch disagreed. We used the filters in your question."}
          </p>
        )}
        {omitted.length > 0 && (
          <p>
            <strong>Not applied</strong> · {omitted.join(", ")}. Results may
            include patients who don’t meet these requirements.
          </p>
        )}
        <p>
          AI can make mistakes.
          {!review && " Check that these filters match your question."}
        </p>
      </div>
      <div className="query-tools">
        <button
          type="button"
          className="text-button"
          disabled={running}
          onClick={customize}
        >
          Edit filters
        </button>
        <a href="#results">View results ↓</a>
      </div>
      <details className="json-detail">
        <summary>Query JSON</summary>
        <pre>{JSON.stringify(query, null, 2)}</pre>
      </details>
    </div>
  );
}
