import { useId } from "react";
import {
  intervalFor,
  type Expression,
  type Leaf,
  type Group,
  type Query,
} from "@fhirwatch/domain";

const templates = [
  { label: "Age in years", leaf: { kind: "age", min: 18 } },
  { label: "Active diabetes", leaf: { kind: "condition", set: "diabetes.v1" } },
  {
    label: "Product A order",
    leaf: { kind: "medicationOrder", set: "product.v1" },
  },
  {
    label: "HbA1c result",
    leaf: {
      kind: "observation",
      set: "hba1c.v1",
      expect: "recorded",
      months: 12,
    },
  },
  {
    label: "Vaccine A dose",
    leaf: { kind: "immunization", set: "vaccine.v1", expect: "recorded" },
  },
] satisfies { label: string; leaf: Leaf }[];

function children(group: Group) {
  return "all" in group ? group.all : group.any;
}

export function countRules(expr: Expression): number {
  if ("everyone" in expr) return 0;
  return children(expr).reduce(
    (sum, item) => sum + ("kind" in item ? 1 : countRules(item)),
    0,
  );
}

const date = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
  year: "numeric",
});
export function snapshotDate(day: string) {
  return date.format(new Date(day));
}

export function describeLeaf(rule: Leaf, asOf: string, historyStart?: string) {
  if (rule.kind === "age") {
    if (rule.min == null) return "age up to " + rule.max;
    if (rule.max == null) return "age " + rule.min + " or older";
    return "age " + rule.min + " to " + rule.max;
  }
  if (rule.kind === "condition") return "active, confirmed diabetes";
  const fact =
    rule.kind === "medicationOrder"
      ? "active or completed Product A order"
      : rule.kind === "immunization"
        ? "completed Vaccine A dose"
        : "qualifying HbA1c result";
  const start =
    rule.months == null ? historyStart : intervalFor(asOf, rule.months).start;
  const time = start
    ? "from " +
      snapshotDate(start) +
      " through " +
      snapshotDate(asOf) +
      " (UTC)"
    : "in available history through " + snapshotDate(asOf);
  const prefix =
    "expect" in rule && rule.expect === "noRecord"
      ? "no recorded "
      : "recorded ";
  if (rule.kind === "medicationOrder") return "an " + fact + " written " + time;
  return prefix + fact + " " + time;
}

function describe(
  expr: Expression,
  asOf: string,
  historyStart?: string,
): string {
  if ("everyone" in expr) return "everyone";
  return children(expr)
    .map((item) =>
      "kind" in item
        ? describeLeaf(item, asOf, historyStart)
        : "(" + describe(item, asOf, historyStart) + ")",
    )
    .join("all" in expr ? " AND " : " OR ");
}

export function QuerySummary({
  query,
  historyStart,
  completed = false,
  notesOnly = false,
}: {
  completed?: boolean;
  notesOnly?: boolean;
  query: Query;
  historyStart?: string;
}) {
  const { population, criteria, asOf } = query;
  const who =
    "everyone" in population
      ? "everyone"
      : "patients matching " + describe(population, asOf);
  const what =
    "everyone" in criteria
      ? "all eligible patients"
      : describe(criteria, asOf, historyStart);
  const leaves = new Set<Leaf["kind"]>();
  function collect(group: Expression) {
    if (!("everyone" in group))
      for (const item of children(group)) {
        if ("kind" in item) leaves.add(item.kind);
        else collect(item);
      }
  }
  collect(criteria);
  return (
    <>
      {!notesOnly && (
        <p>
          {completed ? "Checked" : "Check"} {who} as of {snapshotDate(asOf)}.{" "}
          {completed ? "Searched for" : "Look for"} {what}.
        </p>
      )}
      {leaves.has("medicationOrder") && (
        <p className="scope-note">
          Orders cannot confirm dispensing, use or receipt of a specific lot.
        </p>
      )}
      {leaves.has("immunization") && (
        <p className="scope-note">
          These records cannot establish immunity or exposure. A dose documented
          as not given is shown separately from missing evidence.
        </p>
      )}
      {leaves.has("observation") && (
        <p className="scope-note">
          A missing result does not establish that a test was skipped.
        </p>
      )}
    </>
  );
}

type RuleControls = { rule: Leaf; onChange: (rule: Leaf) => void };

function AgeFields({
  rule,
  onChange,
}: RuleControls & { rule: Extract<Leaf, { kind: "age" }> }) {
  const id = useId();
  const invalid = (n?: number) =>
    n != null && (!Number.isInteger(n) || n < 0 || n > 130);
  const error =
    rule.min == null && rule.max == null
      ? "Set at least one age bound."
      : invalid(rule.min) || invalid(rule.max)
        ? "Use whole ages from 0 to 130."
        : rule.min != null && rule.max != null && rule.min > rule.max
          ? "Minimum cannot exceed maximum."
          : null;
  return (
    <>
      <div className="qb-age">
        {(["min", "max"] as const).map((field) => (
          <label key={field}>
            {field === "min" ? "Min age" : "Max age"}
            <input
              type="number"
              min={0}
              max={130}
              placeholder="Any"
              value={Number.isNaN(rule[field]) ? "" : (rule[field] ?? "")}
              aria-invalid={
                !!error &&
                (invalid(rule[field]) ||
                  (!invalid(rule.min) && !invalid(rule.max)))
              }
              aria-describedby={error ? id : undefined}
              onInput={(event) => {
                // React's change event can miss an empty-to-empty transition.
                // Keep an incomplete number invalid until corrected or cleared.
                const input = event.currentTarget;
                const next = { ...rule };
                if (input.value === "" && !input.validity.badInput)
                  delete next[field];
                else next[field] = input.valueAsNumber;
                onChange(next);
              }}
            />
          </label>
        ))}
      </div>
      {error && (
        <p className="failure" id={id}>
          {error}
        </p>
      )}
    </>
  );
}

export function RuleFields({
  rule,
  onChange,
  guided = false,
}: RuleControls & { guided?: boolean }) {
  const id = useId();
  if (rule.kind === "age") return <AgeFields rule={rule} onChange={onChange} />;
  if (rule.kind === "condition") return null;
  const invalid =
    rule.months !== undefined &&
    (!Number.isInteger(rule.months) || rule.months < 1 || rule.months > 24);
  return (
    <>
      {!guided && "expect" in rule && (
        <label>
          Evidence
          <select
            value={rule.expect}
            onChange={(event) =>
              onChange({
                ...rule,
                expect:
                  event.target.value === "recorded" ? "recorded" : "noRecord",
              })
            }
          >
            <option value="recorded">Recorded</option>
            <option value="noRecord">No matching record</option>
          </select>
        </label>
      )}
      {!guided && (
        <label className="qb-history">
          <input
            type="checkbox"
            checked={rule.months === undefined}
            onChange={(event) => {
              const next = { ...rule };
              if (event.target.checked) delete next.months;
              else next.months = 12;
              onChange(next);
            }}
          />
          All available history
        </label>
      )}
      {rule.months !== undefined && (
        <label>
          Lookback (months)
          <input
            type="number"
            min="1"
            max="24"
            aria-invalid={invalid}
            aria-describedby={invalid ? id : undefined}
            required
            value={Number.isNaN(rule.months) ? "" : rule.months}
            onChange={(e) =>
              onChange({ ...rule, months: e.currentTarget.valueAsNumber })
            }
          />
        </label>
      )}
      {invalid && (
        <p className="failure" id={id}>
          Enter a whole number from 1 to 24 months.
        </p>
      )}
    </>
  );
}

type Props = {
  name: string;
  expression: Expression;
  population: boolean;
  limit: boolean;
  onChange: (expression: Expression) => void;
  nested?: boolean;
};
export function QueryBuilder({
  name,
  expression,
  population,
  limit,
  onChange,
  nested = false,
}: Props) {
  const items = "everyone" in expression ? [] : children(expression);
  const operator = "any" in expression ? "any" : "all";
  function change(next: (Leaf | Group)[]) {
    onChange(
      !next.length
        ? { everyone: true }
        : operator === "all"
          ? { all: next }
          : { any: next },
    );
  }
  function replace(i: number, next: Expression | Leaf) {
    change(
      "everyone" in next
        ? items.filter((_, index) => index !== i)
        : items.with(i, next),
    );
  }
  const initial: Leaf = population
    ? { kind: "age", min: 18 }
    : { kind: "condition", set: "diabetes.v1" };
  return (
    <div
      className={nested ? "qb-nested" : "qb-section"}
      role="group"
      aria-label={name}
      id={nested ? undefined : name.toLowerCase()}
      tabIndex={-1}
    >
      <div className="qb-row">
        <h3>{nested ? "Group" : name}</h3>
        {items.length > 0 && (
          <select
            aria-label={name + " operator"}
            value={operator}
            onChange={(e) =>
              onChange(
                e.currentTarget.value === "all"
                  ? { all: items }
                  : { any: items },
              )
            }
          >
            <option value="all">All · AND</option>
            <option value="any">Any · OR</option>
          </select>
        )}
        {nested && (
          <button
            type="button"
            className="qb-remove"
            aria-label={"Remove " + name.replace(" ", " group ")}
            onClick={() => onChange({ everyone: true })}
          >
            ×
          </button>
        )}
      </div>
      {!items.length && (
        <p>
          {population ? "Everyone in the dataset" : "All eligible patients"}
        </p>
      )}
      {items.map((item, i) => {
        if (!("kind" in item))
          return (
            <QueryBuilder
              key={i}
              nested
              name={name + " " + (i + 1)}
              expression={item}
              population={population}
              limit={limit}
              onChange={(next) => replace(i, next)}
            />
          );
        const label = name + " rule " + (i + 1);
        return (
          <div className="qb-rule" key={i} role="group" aria-label={label}>
            <div className="qb-row">
              <select
                aria-label={label}
                value={item.kind}
                onChange={(e) => {
                  const next = templates.find(
                    (t) => t.leaf.kind === e.target.value,
                  );
                  if (next) replace(i, next.leaf);
                }}
              >
                {templates
                  .filter(
                    ({ leaf }) =>
                      !population ||
                      leaf.kind === "age" ||
                      leaf.kind === "condition",
                  )
                  .map(({ leaf, label }) => (
                    <option key={leaf.kind} value={leaf.kind}>
                      {label}
                    </option>
                  ))}
              </select>
              <button
                className="qb-remove"
                type="button"
                aria-label={"Remove " + label}
                onClick={() => replace(i, { everyone: true })}
              >
                ×
              </button>
            </div>
            <RuleFields rule={item} onChange={(next) => replace(i, next)} />
          </div>
        );
      })}
      <div className="qb-add">
        <button
          type="button"
          disabled={limit}
          aria-label={"Add rule to " + name}
          onClick={() => change([...items, initial])}
        >
          + Add rule
        </button>
        {!nested && (
          <button
            type="button"
            disabled={limit}
            aria-label={"Add group to " + name}
            onClick={() => change([...items, { all: [initial] }])}
          >
            + Add group
          </button>
        )}
      </div>
    </div>
  );
}
