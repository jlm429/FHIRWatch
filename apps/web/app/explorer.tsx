import { useCallback, useEffect, useState, type RefObject } from "react";
import { querySchema } from "@fhirwatch/domain";
import {
  runQuery,
  type Catalog,
  type Progress,
  type Result,
} from "./run-client";
import { Results, SearchTrace } from "./results";
import { Editor, initialDraft, type Draft } from "./editor";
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
  const [explore, setExplore] = useState(() => initialDraft(catalog));
  const [eventDraft, setEventDraft] = useState(() =>
    initialDraft(catalog, "recall", true),
  );
  const [simulation, setSimulation] = useState(false);
  const draft = simulation ? eventDraft : explore;
  const { query, provenance } = draft;
  const roster = "everyone" in query.population && "everyone" in query.criteria;
  const [run, setRun] = useState<Run>({ state: "idle" });

  const running = run.state === "running";
  const valid = querySchema(
    dataset.asOf,
    dataset.historyStart,
    catalog.gap,
  ).safeParse(query);

  const submit = useCallback(
    async ({ query, provenance }: Draft) => {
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
          provenance,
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
      void submit(initialDraft(catalog));
    }
  }, [started, dataset, submit, catalog]);

  function invalidate() {
    setRun(
      run.state === "complete" ? { ...run, stale: true } : { state: "idle" },
    );
  }

  function switchMode(next: boolean, copy = false) {
    if (next === simulation) return;
    if (copy) setExplore(eventDraft);
    setSimulation(next);
    invalidate();
  }

  function change(next: Draft) {
    if (simulation) setEventDraft(next);
    else setExplore(next);
    invalidate();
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
            : !roster
              ? "Running query"
              : "Loading roster";

  return (
    <div className="workspace">
      <aside>
        <form
          className="card editor"
          id="query-editor"
          tabIndex={-1}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (running) return;
            if (valid.success) void submit({ query: valid.data, provenance });
            else
              event.currentTarget
                .querySelector<HTMLElement>(
                  '[aria-invalid="true"],#invalid-query',
                )
                ?.focus();
          }}
        >
          <div className="card-title">
            <h2>Query</h2>
            <button
              className="text-button"
              type="button"
              disabled={running}
              onClick={() =>
                change(
                  initialDraft(
                    catalog,
                    simulation ? "recall" : "roster",
                    simulation,
                  ),
                )
              }
            >
              Reset
            </button>
          </div>
          <fieldset className="qb" disabled={running}>
            <Editor
              catalog={catalog}
              draft={draft}
              change={change}
              simulation={simulation}
              switchMode={switchMode}
              normalized={valid.data}
            />
          </fieldset>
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
