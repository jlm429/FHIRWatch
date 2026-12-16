# M3 verification

16 December 2026 · BEADS `fhirwatch-co1` · [Local runbook](local-development.md#try-the-first-population-query)

The local dashboard now runs two queries against HAPI FHIR R4. The first loads the roster. The second looks for active, confirmed diabetes with no qualifying HbA1c record in a chosen interval. All records are synthetic.

## Reproduce the result

1. Follow the [startup instructions](local-development.md#start-locally). Expect one automatic roster run with 12 patients on curated.v1.
2. Choose **Diabetes · HbA1c record gap** and **Run** with 12 months. The interval includes 2 January 2025 through 1 January 2026 UTC. The six eligible patients include two gaps, two unclear results and two recorded results. The browser matched the exact ID sets in the [frozen oracle](../tools/fixtures/oracle.json).
3. Use **Inspect** to distinguish a missing record from an older result, a missing value and a preliminary result. Escape closes the evidence. Expand the exclusions to inspect the remaining six patients.
4. Open **Run details** to check the normalized criteria, resource searches, page counts, join rule, engine version and hashes. Run again to compare the same query on the same snapshot. Run IDs and elapsed times vary.
5. Change the lookback and check the stale result warning. The 24-month history limit prevents an absence claim outside the known period. **Reset** restores the roster criteria. Press **Run** to execute them.

A record gap describes only this bounded search. It does not establish that a test never happened. The diabetes set is synthetic. The lab definition covers only LOINC 4548-4 with a numeric UCUM percent result and a qualifying status. The separate Synthea profile supports only the roster.

## Execution boundary

The browser checks readiness and catalog agreement before its initial run. [POST /api/runs](../apps/web/app/api/runs/route.ts) accepts a same-origin JSON [query](../packages/domain/src/query.ts) up to 16 KiB. Only the roster and the diabetes preset are supported. Invalid inputs receive 400, oversized bodies 413, unsupported media 415, untrusted origins 403 and overlapping runs 429. The active-run limit is per server process.

The [reader](../tools/fixtures/scan.ts) checks R4 capabilities, follows bounded GET searches and validates the complete set of IDs, versions and contents against the immutable snapshot. The [evaluator](../packages/domain/src/evaluate.ts) uses the verified hospital responses, indexes related resources by patient and counts each eligible patient once. The default run allows 30 seconds, 300 requests including metadata and retries, 20,000 resources and 64 MiB of decoded input. Reads are sequential with up to two transient retries.

The [client](../apps/web/app/run-client.ts) consumes newline-delimited JSON with a 4 MiB limit. Progress contains stage and page counts. Only one terminal success followed by clean end of stream can publish results. Failure and cancellation clear the result. Nothing is saved across reloads.

## Verification evidence

| Check | Outcome |
| --- | --- |
| Native Compose | The isolated curated stack loaded the automatic roster on clean startup and after rebuild and restart. The fingerprint of IDs, versions and timestamps across all six resource types stayed identical. The separate Synthea run returned 100 distinct patients across two pages. |
| Browser | Headless Chrome with Playwright checked the exact three patient sets, invalid lookback, keyboard execution, evidence, Escape and focus restoration, run details, cancellation and rerun. Layout checks passed at 1280, 640, 390 and 320 CSS pixels. |
| Incomplete searches | The [API harness](../apps/web/app/api/runs/route.test.ts) dropped an observation and adjusted the total to look complete. Verification returned failure without a result. A browser test removed the terminal frame from a real run. No counts or rows remained and retry succeeded. |
| Engineering | 164 tests passed. Coverage measured 98.44% lines, 93.67% branches, 96.15% functions and 97.04% statements against the unchanged 80% policy. Lint, format check, type checking and production build passed. |
| Independent review | Domain, transport, UI, integration and baseline security reviews passed. Reviewers caught a first-page failure reported as preflight. A regression test reproduced the error. The corrected search stage and zero-page trace passed re-review. |

The browser checks were local verification runs. Permanent browser automation, CI and performance evaluation remain planned for M5. The full query builder, charts, simulations and other presets remain outside M3. This single-operator prototype has no shared-user authentication or production deployment approval.
