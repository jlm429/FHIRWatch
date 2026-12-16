import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  gapQuery,
  querySchema,
  rosterQuery,
  type Query,
} from "@fhirwatch/domain";
import {
  runQuery,
  type Catalog,
  type Progress,
  type Result,
} from "./run-client";
import { Results, SearchTrace } from "./results";
import { Hospital } from "./hospital";

type Run =
  | { state: "idle" | "cancelled" }
  | { state: "running"; progress?: Progress }
  | { state: "failed"; message: string; progress: Progress | undefined }
  | { state: "complete"; result: Result; stale: boolean };

type Controls = {
  catalog: Catalog;
  active: RefObject<AbortController | null>;
  started: RefObject<string | null>;
  onRunning: (running: boolean) => void;
};

export function Explorer({ catalog, active, started, onRunning }: Controls) {
  const { dataset } = catalog;
  const [gap, setGap] = useState(false);
  const [months, setMonths] = useState("12");
  const [run, setRun] = useState<Run>({ state: "idle" });
  const field = useRef<HTMLInputElement>(null);
  const running = run.state === "running";
  const query = gap
    ? gapQuery(dataset.asOf, Number(months))
    : rosterQuery(dataset.asOf);
  const valid = querySchema(
    dataset.asOf,
    dataset.historyStart,
    catalog.gap,
  ).safeParse(query);

  const submit = useCallback(
    async (query: Query) => {
      if (active.current) return;
      const controller = new AbortController();
      active.current = controller;
      onRunning(true);
      setRun({ state: "running" });
      let progress: Progress | undefined;
      try {
        const result = await runQuery(
          query,
          catalog,
          controller.signal,
          (event) => {
            if (active.current === controller) {
              progress = event;
              setRun({ state: "running", progress });
            }
          },
        );
        if (active.current === controller)
          setRun({ state: "complete", result, stale: false });
      } catch (error) {
        if (active.current === controller)
          setRun({
            state: "failed",
            message:
              error instanceof Error ? error.message : "Retry the search.",
            progress,
          });
      } finally {
        if (active.current === controller) {
          active.current = null;
          onRunning(false);
        }
      }
    },
    [active, catalog, onRunning],
  );

  useEffect(() => {
    if (started.current !== dataset.digest) {
      started.current = dataset.digest;
      void submit(rosterQuery(dataset.asOf));
    }
  }, [started, dataset, submit]);

  function change(useGap: boolean, value: string) {
    setGap(useGap);
    setMonths(value);
    setRun(
      run.state === "complete" ? { ...run, stale: true } : { state: "idle" },
    );
  }

  const announcement =
    run.state === "complete"
      ? run.stale
        ? "Previous results. Run again to apply changes."
        : "Search complete."
      : run.state === "cancelled"
        ? "Search cancelled. Run again when ready."
        : run.state === "idle"
          ? "Run to see results."
          : run.state === "failed"
            ? "Search incomplete"
            : gap
              ? "Running query"
              : "Loading roster";

  return (
    <div className="workspace">
      <aside>
        <form
          className="card editor"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (running) return;
            if (valid.success) void submit(valid.data);
            else field.current?.focus();
          }}
        >
          <div className="card-title">
            <h2>Query</h2>
            <button
              className="text-button"
              type="button"
              disabled={running}
              onClick={() => change(false, "12")}
            >
              Reset
            </button>
          </div>
          <fieldset disabled={running}>
            <legend>Preset</legend>
            <label className="choice">
              <input
                type="radio"
                name="preset"
                checked={!gap}
                onChange={() => change(false, months)}
              />
              All patients
            </label>
            {catalog.gap && (
              <label className="choice">
                <input
                  type="radio"
                  name="preset"
                  checked={gap}
                  onChange={() => change(true, months)}
                />
                Diabetes · HbA1c record gap
              </label>
            )}
            {gap && (
              <>
                <label className="months">
                  Lookback (months)
                  <input
                    ref={field}
                    value={months}
                    type="number"
                    min="1"
                    max="24"
                    required
                    aria-invalid={!valid.success}
                    aria-describedby={!valid.success ? "invalid" : undefined}
                    onChange={(event) => change(true, event.target.value)}
                  />
                </label>
                {!valid.success && (
                  <p className="failure" id="invalid">
                    Enter a whole number from 1 to 24 months.
                  </p>
                )}
              </>
            )}
          </fieldset>
          <div className="preview">
            <h3>Criteria</h3>
            <p>
              {gap
                ? "Active, confirmed diabetes with no qualifying HbA1c record in the selected period."
                : "Everyone in the verified synthetic dataset."}
            </p>
            {valid.success && (
              <details>
                <summary>Show query JSON</summary>
                <pre>{JSON.stringify(valid.data, null, 2)}</pre>
              </details>
            )}
          </div>
          <button
            className="run"
            type={running ? "button" : "submit"}
            onClick={(event) => {
              if (!running) return;
              event.preventDefault();
              active.current?.abort();
              active.current = null;
              setRun({ state: "cancelled" });
              onRunning(false);
            }}
          >
            {running ? "Cancel" : run.state === "failed" ? "Retry" : "Run"}
          </button>
          <a href="#results">Jump to results ↓</a>
        </form>
        <section className="source-card">
          <Hospital />
          <div>
            <h2>HAPI FHIR R4</h2>
            <p>Read-only snapshot</p>
          </div>
          <p>
            History from{" "}
            <time dateTime={dataset.historyStart}>{dataset.historyStart}</time>{" "}
            through <time dateTime={dataset.asOf}>{dataset.asOf}</time>.
          </p>
        </section>
      </aside>
      <section
        className="card results"
        id="results"
        aria-label="Results"
        tabIndex={-1}
      >
        <div
          role="status"
          aria-atomic="true"
          className={
            run.state === "complete"
              ? run.stale
                ? "stale"
                : "sr-only"
              : "notice"
          }
        >
          <h2>{announcement}</h2>
          {(run.state === "running" || run.state === "failed") &&
            run.progress && (
              <p>
                {run.progress.stage} · {run.progress.pages}{" "}
                {run.progress.pages === 1 ? "page" : "pages"}
              </p>
            )}
        </div>
        {run.state === "failed" && (
          <div className="recovery">
            <p>{run.message}</p>
            {run.progress && (
              <details>
                <summary>Run details</summary>
                <SearchTrace trace={run.progress.trace} />
              </details>
            )}
          </div>
        )}
        {run.state === "complete" && (
          <Results
            key={String(run.stale)}
            result={run.result}
            stale={run.stale}
          />
        )}
      </section>
    </div>
  );
}
