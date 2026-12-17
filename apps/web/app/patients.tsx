import { useCallback, useEffect, useRef, useState } from "react";
import type { Result } from "./run-client";

type Row = Result["rows"][number];
const labels = {
  gap: "Record gap",
  unclear: "Evidence unclear",
  recorded: "Recorded",
  excluded: "Excluded",
  uncertainEligibility: "Eligibility unclear",
  roster: "Roster",
  match: "Match",
  miss: "No match",
};
const size = 10;
const sortFields = {
  id: "Patient ID",
  age: "Age",
  gender: "Administrative gender",
  status: "Finding",
};
type Field = keyof typeof sortFields;

function Evidence({
  row,
  result,
  onClose,
}: {
  row: Row;
  result: Result;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useCallback(() => {
    // Disable the native focus trap before returning focus to the table.
    dialog.current?.close?.();
    onClose();
  }, [onClose]);
  useEffect(() => {
    const element = dialog.current!;
    if (element.showModal) element.showModal();
    else element.setAttribute("open", "");
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    };
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("keydown", escape);
      element.close?.();
    };
  }, [close]);
  return (
    <dialog
      className="evidence evidence-panel"
      ref={dialog}
      aria-labelledby="evidence-title"
      onCancel={close}
    >
      <div className="card-title">
        <h2 id="evidence-title">Evidence for {row.id}</h2>
        <button
          className="secondary"
          type="button"
          onClick={close}
          aria-label={"Close " + row.id}
        >
          Close <span aria-hidden="true">×</span>
        </button>
      </div>
      <p>
        Synthetic patient · Age {row.age ?? "unknown"} · Administrative gender{" "}
        {row.gender ?? "missing"}
      </p>
      <h3>Why is this person listed?</h3>
      <strong>{row.reason}</strong>
      <p>
        {result.interval
          ? "Searched " + result.interval.start + " through "
          : "As of "}
        {result.query.asOf} (UTC)
      </p>
      {row.status === "gap" && (
        <p>No matching record in this dataset during the searched interval.</p>
      )}
      <h3>Supporting records</h3>
      {row.evidence.map((item, index) => (
        <div className="evidence-item" key={index}>
          <strong>
            {item.resource} · v{item.version}
          </strong>
          <p>{item.detail}</p>
        </div>
      ))}
      <h3>Verified search</h3>
      <p>
        All pages checked against this snapshot. A missing record only describes
        the searched data.
      </p>
      {result.trace.map((item) => (
        <p key={item.resource}>
          {item.resource} · {item.pages} {item.pages === 1 ? "page" : "pages"} ·{" "}
          {item.records} records
        </p>
      ))}
    </dialog>
  );
}

export function Patients({
  rows,
  roster,
  result,
  label,
}: {
  rows: Row[];
  roster: boolean;
  result: Result;
  label: string;
}) {
  const [selected, setSelected] = useState<Row>();
  const inspect = useRef<HTMLButtonElement | null>(null);
  const [page, setPage] = useState(0);
  const [field, setField] = useState<Field>("id");
  const [desc, setDesc] = useState(false);
  const sorted = rows.toSorted((a, b) => {
    const x = a[field],
      y = b[field];
    if (x === null || y === null)
      return Number(x === null) - Number(y === null);
    const compare =
      typeof x === "number" && typeof y === "number"
        ? x - y
        : field === "status"
          ? labels[a.status].localeCompare(labels[b.status])
          : String(x).localeCompare(String(y));
    return desc ? -compare : compare;
  });
  const dismiss = useCallback(() => {
    setSelected(undefined);
    inspect.current?.focus();
  }, []);
  if (!rows.length)
    return <p className="empty-list">No patients in this selection.</p>;
  const start = page * size;
  return (
    <div className="patient-list">
      <div className="patient-tools">
        <p aria-live="polite">
          {start + 1}–{Math.min(start + size, rows.length)} of {rows.length}{" "}
          {rows.length === 1 ? "patient" : "patients"}
        </p>
        <label>
          Sort
          <select
            aria-label="Sort patients"
            value={field}
            onChange={(event) => {
              setField(event.target.value as Field);
              setDesc(false);
              setPage(0);
            }}
          >
            {Object.entries(sortFields)
              .filter(([key]) =>
                roster ? key !== "status" : key === "status" || key === "id",
              )
              .map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
          </select>
        </label>
        <button
          className="secondary"
          type="button"
          aria-label={desc ? "Sort ascending" : "Sort descending"}
          onClick={() => {
            setDesc(!desc);
            setPage(0);
          }}
        >
          {desc ? "↓" : "↑"}
        </button>
      </div>
      <table aria-label={label}>
        <thead>
          <tr>
            <th scope="col">Patient ID</th>
            {roster ? (
              <>
                <th scope="col">Age</th>
                <th scope="col">Administrative gender</th>
              </>
            ) : (
              <>
                <th scope="col">Finding</th>
                <th scope="col">Reason</th>
              </>
            )}
            <th scope="col">Evidence</th>
          </tr>
        </thead>
        <tbody>
          {sorted.slice(start, start + size).map((row) => (
            <tr key={row.id}>
              <th scope="row">
                <span className="patient">{row.id}</span>
              </th>
              {roster ? (
                <>
                  <td data-field="Age">{row.age ?? "Unknown"}</td>
                  <td data-field="Administrative gender">
                    {row.gender ?? "Missing"}
                  </td>
                </>
              ) : (
                <>
                  <td data-field="Finding">
                    <span className={"finding " + row.status}>
                      {labels[row.status]}
                    </span>
                  </td>
                  <td data-field="Reason">{row.reason}</td>
                </>
              )}
              <td>
                <button
                  type="button"
                  aria-label={"Inspect " + row.id}
                  aria-haspopup="dialog"
                  className="text-button inspect"
                  onClick={(event) => {
                    inspect.current = event.currentTarget;
                    event.currentTarget.focus();
                    setSelected(row);
                  }}
                >
                  Inspect <span aria-hidden="true">+</span>
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > size && (
        <nav aria-label="Patient pages" className="page-links">
          <button
            type="button"
            className="secondary"
            aria-label="Previous page"
            disabled={!page}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </button>
          <span>
            Page {page + 1} of {Math.ceil(rows.length / size)}
          </span>
          <button
            type="button"
            className="secondary"
            aria-label="Next page"
            disabled={start + size >= rows.length}
            onClick={() => setPage(page + 1)}
          >
            Next
          </button>
        </nav>
      )}
      {selected && (
        <Evidence row={selected} result={result} onClose={dismiss} />
      )}
    </div>
  );
}
