import { useCallback, useEffect, useState, type RefObject } from "react";
import { querySchema } from "@fhirwatch/domain";
import {
  runQuery,
  type Catalog,
  type Progress,
  type Result,
} from "./run-client";
import { Results, SearchTrace } from "./results";
import {
  Editor,
  Questions,
  actionName,
  initialDraft,
  type Draft,
} from "./editor";
import { SearchSummary } from "./search-summary";
import { useSavedSearches, SaveSearch } from "./saved-searches";
import { AskGemma, type Interpretation } from "./ask-gemma";
import { Hospital } from "./hospital";

type Run =
  | { state: "idle" | "cancelled" | "queued" }
  | { state: "running"; progress?: Progress }
  | { state: "failed"; message: string; progress: Progress | undefined }
  | { state: "complete"; result: Result };

type Controls = {
  checking: boolean;
  catalog: Catalog;
  active: RefObject<AbortController | null>;
  started: RefObject<string | null>;
  onRunning: (running: boolean) => void;
};

export function Explorer({
  catalog,
  active,
  started,
  onRunning,
  checking,
}: Controls) {
  const { dataset } = catalog;
  const [explore, setExplore] = useState(() => initialDraft(catalog));
  const [eventDraft, setEventDraft] = useState(() =>
    initialDraft(catalog, "recall", true),
  );
  const [simulation, setSimulation] = useState(false);
  const useGemma = !!(catalog.gemmaEnabled && catalog.gap);
  const [asking, setAsking] = useState(useGemma);
  const [initialQuestion, setInitialQuestion] = useState("");
  const [interpretation, setInterpretation] = useState<Interpretation>();
  const [selectedName, setSelectedName] = useState<string>();
  const saved = useSavedSearches(catalog);
  const [advanced, setAdvanced] = useState(false);
  const draft = simulation ? eventDraft : explore;
  const { query, provenance } = draft;
  const roster = "everyone" in query.population && "everyone" in query.criteria;
  const [run, setRun] = useState<Run>({ state: "idle" });

  const running = run.state === "running" || run.state === "queued";
  const summary = provenance.kind === "gemma" && !advanced && interpretation;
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
          setRun({ state: "complete", result });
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
      if (!useGemma) void submit(initialDraft(catalog));
    }
  }, [started, dataset, submit, catalog, useGemma]);

  // Commit the visible interpretation before dispatch. A simultaneous
  // connection check owns the shared controller until it finishes.
  useEffect(() => {
    if (run.state === "queued" && !checking) void submit(draft);
  }, [run.state, checking, submit, draft]);

  function invalidate() {
    setRun({ state: "idle" });
  }

  function openQuestion(value = "") {
    if (!asking) setInitialQuestion(value);
    setAsking(true);
    requestAnimationFrame(() =>
      document.querySelector<HTMLTextAreaElement>(".gemma textarea")?.focus(),
    );
  }
  function openSaved(query: Draft["query"], name: string) {
    setSelectedName(name);
    setExplore({
      query,
      provenance: {
        kind: "builder",
        templateId: "roster",
        revision: 1,
        edited: true,
      },
    });
    setAsking(false);
    setAdvanced(true);
    setSimulation(false);
    invalidate();
    focusEditor();
  }

  function focusEditor() {
    requestAnimationFrame(() =>
      document.getElementById("query-editor")?.focus(),
    );
  }
  function choose(id: Draft["provenance"]["templateId"]) {
    setSelectedName(undefined);
    setAsking(false);
    const event = id === "recall" || id === "outbreak";
    setSimulation(event);
    if (event) setEventDraft(initialDraft(catalog, id, true));
    else {
      setExplore(initialDraft(catalog, id));
      setAdvanced(false);
    }
    invalidate();
    focusEditor();
  }
  function build(copy = false) {
    setSelectedName(undefined);
    setAsking(false);
    if (copy) setExplore(draft);
    else if (!advanced || selectedName) setExplore(initialDraft(catalog));
    setSimulation(false);
    setAdvanced(true);
    invalidate();
    focusEditor();
  }

  function change(next: Draft) {
    setSelectedName(undefined);
    if (simulation) setEventDraft(next);
    else setExplore(next);
    invalidate();
  }
  const announcement =
    run.state === "complete"
      ? "Search complete."
      : run.state === "cancelled"
        ? "Search cancelled. Run again when ready."
        : run.state === "idle"
          ? "Ready to search."
          : run.state === "failed"
            ? "Search incomplete"
            : !roster
              ? "Running query"
              : "Loading roster";

  return (
    <div className="workspace">
      <aside>
        {catalog.gap && (
          <Questions
            selected={
              asking || provenance.kind === "gemma"
                ? null
                : provenance.templateId
            }
            ask={useGemma ? () => openQuestion() : null}
            saved={saved}
            openSaved={openSaved}
            selectedName={asking ? undefined : selectedName}
            asking={asking}
            choose={choose}
            advanced={advanced && !simulation}
            running={running}
            build={() => build()}
          />
        )}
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
      <div className="search-column">
        {asking ? (
          <AskGemma
            initialQuestion={initialQuestion}
            recall={() => choose("recall")}
            catalog={catalog}
            close={() => {
              setAsking(false);
              focusEditor();
            }}
            apply={(next, description) => {
              setSelectedName(undefined);
              setInterpretation(description);
              setSimulation(false);
              setAdvanced(false);
              setExplore(next);
              setAsking(false);
              setRun({ state: "queued" });
              focusEditor();
            }}
          />
        ) : (
          <form
            className="card editor"
            id="query-editor"
            tabIndex={-1}
            noValidate
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                event.target instanceof HTMLInputElement
              )
                event.preventDefault();
            }}
            onSubmit={(event) => {
              event.preventDefault();
              if (running || (summary && run.state === "complete")) return;
              if (valid.success) void submit({ query: valid.data, provenance });
              else
                event.currentTarget
                  .querySelector<HTMLElement>(
                    '[aria-invalid="true"],#invalid-query',
                  )
                  ?.focus();
            }}
          >
            {summary ? (
              <SearchSummary
                query={query}
                interpretation={summary}
                start={dataset.historyStart}
                running={running}
                edit={() => openQuestion(summary.question)}
                customize={() => build(true)}
              />
            ) : (
              <fieldset className="qb" disabled={running}>
                {provenance.kind === "gemma" &&
                  !!interpretation?.omitted.length && (
                    <p className="scope-note">
                      The original search omitted{" "}
                      {interpretation.omitted.join(", ")}. Only the filters
                      below will be used.
                    </p>
                  )}
                <Editor
                  catalog={catalog}
                  draft={draft}
                  change={change}
                  simulation={simulation}
                  advanced={advanced && !simulation}
                  running={running}
                  customize={() => build(true)}
                  back={() =>
                    choose(simulation ? provenance.templateId : "roster")
                  }
                  normalized={valid.data}
                />
              </fieldset>
            )}
            {!summary &&
              advanced &&
              !simulation &&
              valid.success &&
              !running && <SaveSearch saved={saved} query={valid.data} />}
            {(!summary || run.state !== "complete") && (
              <div className="search-actions">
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
                  {running
                    ? "Cancel"
                    : run.state === "failed"
                      ? "Retry"
                      : actionName(draft, advanced && !simulation)}
                </button>
                {!summary && run.state !== "idle" && (
                  <a href="#results">Jump to results ↓</a>
                )}
              </div>
            )}
          </form>
        )}

        <section
          hidden={asking || run.state === "idle"}
          className="card results"
          id="results"
          aria-label="Results"
          tabIndex={-1}
        >
          <div
            role="status"
            aria-atomic="true"
            className={run.state === "complete" ? "sr-only" : "notice"}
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
            <Results key={run.result.runId} result={run.result} stale={false} />
          )}
        </section>
      </div>
    </div>
  );
}
