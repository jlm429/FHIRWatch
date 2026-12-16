import { Fragment, useEffect, useRef, useState } from "react";
import type { Result, Trace } from "./run-client";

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
  return (
    <details className="audit">
      <summary>Run details</summary>
      <p>
        Verified FHIR R4 metadata, then checked each search against the
        snapshot.
      </p>
      <SearchTrace trace={result.trace} />
      {result.interval && (
        <p>
          Joined Condition and Observation to Patient by subject reference. Each
          eligible patient counts once. The synthetic diabetes set uses active,
          confirmed records. The HbA1c set covers LOINC 4548-4 with numeric UCUM
          percent results only.
        </p>
      )}
      <h3>Executed query</h3>
      <pre>{JSON.stringify(result.query, null, 2)}</pre>
      <dl>
        <div>
          <dt>Run ID</dt>
          <dd>{result.runId}</dd>
        </div>
        <div>
          <dt>Engine</dt>
          <dd>{result.engine}</dd>
        </div>
        <div>
          <dt>Duration</dt>
          <dd>{result.elapsedMs} ms</dd>
        </div>
        <div>
          <dt>Query SHA-256</dt>
          <dd>{result.queryDigest}</dd>
        </div>
        <div>
          <dt>Dataset SHA-256</dt>
          <dd>{result.datasetDigest}</dd>
        </div>
        <div>
          <dt>Terminology SHA-256</dt>
          <dd>{result.terminologyDigest}</dd>
        </div>
      </dl>
    </details>
  );
}

const labels = {
  gap: "Record gap",
  unclear: "Evidence unclear",
  recorded: "Recorded",
  excluded: "Excluded",
  uncertainEligibility: "Eligibility unclear",
  roster: "Roster",
};

function Patients({
  rows,
  showStatus,
  label,
}: {
  rows: Result["rows"];
  showStatus: boolean;
  label: string;
}) {
  const [selected, setSelected] = useState<string>();
  const inspect = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!selected) return;
    function close(event: KeyboardEvent) {
      if (
        event.key === "Escape" &&
        inspect.current?.closest("table")?.contains(document.activeElement)
      ) {
        setSelected(undefined);
        inspect.current.focus();
      }
    }
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [selected]);
  return (
    <table aria-label={label}>
      <thead>
        <tr>
          <th scope="col">Patient ID</th>
          {showStatus ? (
            <>
              <th scope="col">Finding</th>
              <th scope="col">Reason</th>
            </>
          ) : (
            <>
              <th scope="col">Age</th>
              <th scope="col">Administrative gender</th>
            </>
          )}
          <th scope="col">Evidence</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const open = selected === row.id;
          return (
            <Fragment key={row.id}>
              <tr className={open ? "selected" : ""}>
                <th scope="row">
                  <span className="patient">{row.id}</span>
                </th>
                {showStatus ? (
                  <>
                    <td>
                      <span className={"finding " + row.status}>
                        {labels[row.status]}
                      </span>
                    </td>
                    <td>{row.reason}</td>
                  </>
                ) : (
                  <>
                    <td data-field="Age">{row.age ?? "Unknown"}</td>
                    <td data-field="Administrative gender">
                      {row.gender ?? "Missing"}
                    </td>
                  </>
                )}
                <td>
                  <button
                    type="button"
                    aria-label={(open ? "Close " : "Inspect ") + row.id}
                    aria-expanded={open}
                    className="text-button inspect"
                    onClick={(event) => {
                      inspect.current = event.currentTarget;
                      event.currentTarget.focus();
                      setSelected(open ? undefined : row.id);
                    }}
                  >
                    {open ? "Close" : "Inspect"}{" "}
                    <span aria-hidden="true">{open ? "−" : "+"}</span>
                  </button>
                </td>
              </tr>
              {open && (
                <tr className="evidence">
                  <td colSpan={4}>
                    <h3>Evidence for {row.id}</h3>
                    {row.status === "gap" && (
                      <p>
                        No matching record in this dataset during the searched
                        interval.
                      </p>
                    )}
                    {row.evidence.map((item) => (
                      <div key={item.resource}>
                        <strong>
                          {item.resource} · v{item.version}
                        </strong>
                        <p>{item.detail}</p>
                      </div>
                    ))}
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

export function Results({ result, stale }: { result: Result; stale: boolean }) {
  const { rows, interval, eligible, matched, unknown, uncertainEligibility } =
    result;
  const members = rows.filter(
    (row) => row.status !== "excluded" && row.status !== "uncertainEligibility",
  );
  const excluded = rows.filter(
    (row) => row.status === "excluded" || row.status === "uncertainEligibility",
  );
  return (
    <>
      <div className="result-top">
        <div className="card-title">
          <h2>{interval ? "HbA1c record gap" : "Patient roster"}</h2>
          <span className="elapsed">{result.elapsedMs} ms</span>
        </div>
        {interval ? (
          <>
            <p className="metric">
              {eligible
                ? `${matched} of ${eligible} eligible patients have a record gap`
                : "No eligible patients"}
            </p>
            <p>
              Searched {interval.start} through {result.query.asOf} (UTC). A gap
              describes this dataset only.
            </p>
            <div className="breakdown">
              <div>
                <strong>{matched}</strong>Record gap
              </div>
              <div>
                <strong>{unknown}</strong>Evidence unclear
              </div>
              <div>
                <strong>{eligible - matched - unknown}</strong>Recorded
              </div>
            </div>
          </>
        ) : (
          <p>All {rows.length} synthetic patients in this snapshot.</p>
        )}
        <RunDetails result={result} />
      </div>
      {!stale && (
        <>
          {members.length > 0 && (
            <Patients
              rows={members}
              label={interval ? "Eligible patients" : "All patients"}
              showStatus={!!interval}
            />
          )}
          {excluded.length > 0 && (
            <details className="exclusions">
              <summary>
                Outside the denominator ({excluded.length}) ·{" "}
                {uncertainEligibility} with unclear eligibility
              </summary>
              <Patients
                rows={excluded}
                showStatus
                label="Outside the denominator"
              />
            </details>
          )}
        </>
      )}
    </>
  );
}
