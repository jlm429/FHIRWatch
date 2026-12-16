"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { Explorer } from "./explorer";
import { loadCatalog, type Catalog } from "./run-client";
import { Hospital } from "./hospital";

const icons = {
  flask:
    "M9 3h6M10 3v6l-6 10a1.4 1.4 0 0 0 1.2 2h13.6a1.4 1.4 0 0 0 1.2-2L14 9V3M8 14h8",
  refresh:
    "M20.5 10A8.5 8.5 0 0 0 6 6L3 9m0-5v5h5M3.5 14A8.5 8.5 0 0 0 18 18l3-3m0 5v-5h-5",
  check: "M5 12l4.5 4.5L19 7",
  unavailable: "M12 6v7m0 4v1",
  clock: "M12 7v5l3.5 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0",
  details: "M4 3h16v7H4zM4 14h16v7H4zM7 6.5h.5M7 17.5h.5",
  history: "M3 11a9 9 0 1 1 2.6 7.4M3 5v6h6M12 8v4l3 2",
  monitor: "M2 4h20v13H2zM12 17v4M8 21h8",
};

function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[name]} />
    </svg>
  );
}

const readiness = z.object({
  ready: z.literal(true),
  dataset: z.object({
    patients: z.number().int().positive(),
    revision: z.string().min(1),
    asOf: z.iso.date(),
    digest: z.string().length(64),
  }),
});
type Check = { time: Date; ready: boolean; ms: number };

const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: "medium" });

type Dataset = z.infer<typeof readiness>["dataset"];
type Stage =
  | "Checking hospital"
  | "Hospital connected"
  | "Hospital unavailable"
  | "Loading presets"
  | "Presets unavailable";

export default function Page() {
  const [stage, setStage] = useState<Stage>("Checking hospital");
  const [history, setHistory] = useState<Check[]>([]);
  const [dataset, setDataset] = useState<Dataset>();
  const [catalog, setCatalog] = useState<Catalog>();
  const active = useRef<AbortController | null>(null);
  const [running, setRunning] = useState(false);
  const started = useRef<string | null>(null);

  const check = useCallback(async (retryPresets?: Dataset) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const signal = () =>
      AbortSignal.any([controller.signal, AbortSignal.timeout(40000)]);
    let verified = retryPresets;
    if (!verified) {
      setStage("Checking hospital");
      const start = performance.now();
      try {
        const response = await fetch("/api/ready", {
          cache: "no-store",
          redirect: "error",
          signal: signal(),
        });
        if (response.ok)
          verified = readiness.parse(await response.json()).dataset;
      } catch {
        verified = undefined;
      }
      if (controller.signal.aborted) return;
      const result = {
        time: new Date(),
        ready: Boolean(verified),
        ms: Math.round(performance.now() - start),
      };
      setHistory((previous) => [result, ...previous.slice(0, 4)]);
      setDataset(verified);
    }
    if (!verified) {
      setCatalog(undefined);
      setStage("Hospital unavailable");
    } else {
      setStage("Loading presets");
      try {
        const next = await loadCatalog(signal());
        if (controller.signal.aborted) return;
        const { revision, patients, asOf, digest } = next.dataset;
        if (
          revision !== verified.revision ||
          patients !== verified.patients ||
          asOf !== verified.asOf ||
          digest !== verified.digest
        )
          throw new Error("Dataset changed");
        setCatalog(next);
        setStage("Hospital connected");
      } catch {
        if (controller.signal.aborted) return;
        setCatalog(undefined);
        setStage("Presets unavailable");
      }
    }
    active.current = null;
  }, []);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    void check();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active.current?.abort();
      active.current = null;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [check]);

  const checking = stage === "Checking hospital" || stage === "Loading presets";
  const ready = stage === "Hospital connected";
  const latest = history[0];

  return (
    <>
      <header className="bg-white border-b border-slate-200">
        <div className="frame flex items-center justify-between gap-3 py-5">
          <div className="brand flex items-center gap-2.5">
            <svg viewBox="0 0 40 40" width="38" height="38" aria-hidden="true">
              <rect width="40" height="40" rx="12" fill="#087a75" />
              <path
                d="M6 21h8l4-12 5 22 4-10h7"
                fill="none"
                stroke="white"
                strokeWidth="3"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </svg>
            <span>
              FHIR<span className="text-teal-700">Watch</span>
            </span>
          </div>
          <div className="flex items-center gap-6">
            <span className="hidden sm:flex items-center gap-2 text-sm font-medium text-slate-600">
              <Icon name="monitor" />
              Local workspace
            </span>
            <span className="safety inline-flex items-center gap-2 rounded-full px-3 py-1.5 font-semibold">
              <Icon name="flask" />
              Synthetic data
            </span>
          </div>
        </div>
      </header>

      <main className="frame">
        <div className="intro">
          <div>
            <h1>Population explorer</h1>
            {!checking && dataset && (
              <p className="source-meta">
                <span>{dataset.revision}</span>
                <span>{dataset.patients} patients</span>
                <span>
                  As of <strong>{dataset.asOf}</strong>
                </span>
              </p>
            )}
          </div>
          <div
            className="connection"
            data-state={checking ? "checking" : ready ? "connected" : "offline"}
          >
            <div role="status" aria-atomic="true">
              <h2>{stage}</h2>
              {latest && (
                <p>
                  Last check{" "}
                  <time dateTime={latest.time.toISOString()}>
                    {timeFormat.format(latest.time)}
                  </time>
                </p>
              )}
            </div>
            <button
              type="button"
              className="secondary"
              onClick={() =>
                void check(
                  stage === "Presets unavailable" ? dataset : undefined,
                )
              }
              aria-disabled={checking || running}
            >
              <Icon name="refresh" />
              {checking ? "Checking…" : ready ? "Check again" : "Retry"}
            </button>
          </div>
        </div>
        {catalog ? (
          <div hidden={checking}>
            <Explorer
              key={catalog.dataset.digest}
              catalog={catalog}
              active={active}
              started={started}
              onRunning={setRunning}
            />
          </div>
        ) : (
          <div className="placeholder">
            <p>
              {checking
                ? "Verifying the synthetic hospital and its query presets."
                : dataset
                  ? "The presets could not be verified against this dataset. Retry to reload them."
                  : "Could not verify the hospital and its dataset. Check the local services and seed status, then retry."}
            </p>
            <Hospital />
          </div>
        )}
        <details className="system">
          <summary>Connection details &amp; recent checks</summary>
          <div className="panels grid md:grid-cols-2 gap-5">
            <section>
              <h2>
                <Icon name="details" />
                Connection details
              </h2>
              <dl>
                <div>
                  <dt>Source</dt>
                  <dd>HAPI FHIR</dd>
                </div>
                <div>
                  <dt>Protocol</dt>
                  <dd>HL7 FHIR R4</dd>
                </div>
                <div>
                  <dt>Access</dt>
                  <dd>Read-only REST</dd>
                </div>
                {!checking && dataset && (
                  <>
                    <div>
                      <dt>Snapshot</dt>
                      <dd>{dataset.digest.slice(0, 12)}</dd>
                    </div>
                  </>
                )}
              </dl>
            </section>
            <section>
              <h2>
                <Icon name="history" />
                Recent checks
              </h2>
              {history.length === 0 ? (
                <p className="py-5 text-slate-600">
                  Waiting for the first check…
                </p>
              ) : (
                <ol>
                  {history.map(({ time, ready, ms }) => (
                    <li key={time.toISOString()}>
                      <span className={ready ? "success" : "failure"}>
                        <Icon name={ready ? "check" : "unavailable"} />
                        {ready ? "Connected" : "Unavailable"}
                      </span>
                      <span className="duration">{ms.toLocaleString()} ms</span>
                      <time dateTime={time.toISOString()}>
                        {timeFormat.format(time)}
                      </time>
                    </li>
                  ))}
                </ol>
              )}
              <p className="note text-sm text-slate-500">
                Up to five checks from this session.
              </p>
            </section>
          </div>
        </details>
      </main>
    </>
  );
}
