# M4 verification

16 December 2026 · BEADS `fhirwatch-q2c` · [Local demo steps](local-development.md#explore-groups-and-simulate-events)

The curated dashboard supports the six [catalog presets](../tools/fixtures/catalog.json), custom population and criteria groups, demographic comparisons and two local simulations. The synthetic hospital remains the only source of records. Neither simulation sends an alert or writes to the hospital.

## Expected and observed results

Each row matched the [independently frozen patient sets and group counts](../tools/fixtures/oracle.json) in domain tests and in Chrome against HAPI R4. Each eligible patient counts once. An unclear criterion stays in the denominator. Unclear eligibility is reported separately.

| Curated query | Matches / eligible | Unclear criterion | Unclear eligibility |
| --- | ---: | ---: | ---: |
| Over 65 with active, confirmed diabetes | 2 / 4 | 0 | 1 |
| Over 65 with a Product A order | 3 / 4 | 1 | 1 |
| Diabetes and no qualifying HbA1c record in 12 months | 2 / 6 | 2 | 0 |
| Recorded diabetes prevalence | 6 / 12 | 0 | 0 |
| Recall with Product A orders in 12 months | 4 / 12 | 1 | 0 |
| Outbreak, ages 0 to 44 without a recorded completed Vaccine A dose | 3 / 5 | 0 | 1 |

Orders alone cannot establish exposure. A documented dose not given has its own explanation. Missing vaccination evidence does not establish immunity status. Missing administrative gender and recorded unknown gender remain distinct groups.

## What changed

The [shared schema](../packages/domain/src/query.ts) validates both trees, dates, age bounds, coded sets and grouping. It limits depth before descending and counts the eight-rule budget before sorting and deduplicating predicates. Select **All available history** to search through the snapshot date without a fixed lookback. A specified window must fit that history.

The [run endpoint](../apps/web/app/api/runs/route.ts) accepts a query or an envelope with `query` and `provenance`. The source of a draft is descriptive. The server checks an unedited template claim against its canonical definition. It excludes provenance from the semantic hash. The server selects the necessary collections, including Medication for order references, and checks every collection against the pinned snapshot before [evaluation](../packages/domain/src/evaluate.ts). The [M3 transport limits](m3-verification.md#execution-boundary) still apply.

## Checks

| Area | Evidence |
| --- | --- |
| **Browser** | Playwright drove headless Chrome against the running Compose dashboard. It verified roster pagination and sorting, all six result sets, a nested AND/OR query, chart and table filtering, clearing a group, the keyboard evidence drawer and focus restoration. Layout checks covered 1280, 920, 862, 640, 390 and 320 CSS pixels. |
| **Simulation parity** | Both simulations required an explicit run. Opening the rules in Explore preserved their origin. Rebuilding each from an empty draft produced the same canonical query hash, classifications, reasons and evidence as the event. |
| **Recovery** | Dropping the terminal result frame hid the chart, rows and counts. Retry succeeded. Independent UI review led to a Chrome reproduction of an incomplete maximum age silently dropping the bound. The corrected input blocks submission and focuses the invalid field. A corrected age ran successfully. |
| **Security** | Independent review checked input limits, pinned GET destinations, service isolation and data exposure. A follow-up test confirmed that the live API rejects a roster falsely labelled as the original prevalence preset with HTTP 400. |
| **Engineering** | All 210 tests passed. Coverage reached 99.16% lines, 94.74% branches, 98.05% functions and 97.66% statements. The policy remains 80% for each. Lint, formatting, TypeScript and the production build passed. |

The browser checks were local verification runs. M5 covers permanent browser automation, CI, repeatable performance evaluation and release readiness. The 100-person Synthea profile remains roster-only. The curated terminology has one supported set per clinical rule type. No real data, model, cloud service or additional dependency is required.
