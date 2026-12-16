# M2 verification

16 December 2026 · BEADS `fhirwatch-pu5` · [Local runbook](local-development.md#synthetic-profiles)

M2 supplies the synthetic data portion of R1. The dashboard reports the verified profile, patient count and snapshot date. Query execution and roster display remain future work.

## Frozen inputs

The [manifest](../tools/fixtures/manifest.json) pins each revision, date range, resource counts and SHA-256 digests. The [profile selector](../tools/fixtures/profile.ts) hashes JSON with recursively sorted object keys and original array order. Change a fixture and its expected results together, review them independently, then advance the revision and pin the new digests. Never regenerate expectations from the evaluator.

- [Curated v1](../tools/fixtures/curated.json) spans 2024-01-01 through 2026-01-01 inclusive. It contains 12 Patients, 10 Conditions, 6 Observations, 1 Medication, 8 MedicationRequests and 5 Immunizations. The [catalog](../tools/fixtures/catalog.json) uses local synthetic condition, product and vaccine codes, LOINC 4548-4 and UCUM percent. These are intentionally narrow demonstration definitions.
- [Synthea v1](../tools/fixtures/synthea.md) projects 100 Patients and 176 Conditions across 95 patients from two reproducible offline generator runs. It retains up to two onsets per person within 2024-01-02 through 2026-01-01 and uses a generic synthetic condition code. It supports paging and scale checks only. Its catalog exposes no clinical presets. No generator runs on application startup.

## Expected answers for future query tests

A reviewer independently derived and compared all 30 ID sets and 23 group counts against the [fixed oracle](../tools/fixtures/oracle.json). Each denominator includes only definite population members. Uncertain criteria remain in that denominator. Empty groups are omitted. These counts describe the fixtures, not execution results.

| Example | Matches / eligible | Uncertain criterion | Uncertain eligibility |
| --- | ---: | ---: | ---: |
| Over 65 with an active diabetes record | 2 / 4 | 0 | 1 |
| Over 65 with a product A order | 3 / 4 | 1 | 1 |
| Diabetes and no matching HbA1c in 12 months | 2 / 6 | 2 | 0 |
| Recorded active diabetes prevalence | 6 / 12 | 0 | 0 |
| Product A recall, orders in 12 months | 4 / 12 | 1 | 0 |
| Outbreak, ages 0 through 44 without a completed dose | 3 / 5 | 0 | 1 |

P02 and P04 have no qualifying HbA1c record in the window. P03 has a missing result and P06 a preliminary one. Both are uncertain. A documented dose not given remains distinct from no matching event. See [evidence rules](kickoff/query-contract.md#evidence-rules).

## Local checks

| Test | Outcome |
| --- | --- |
| Fresh startup on ARM64 | Compose with cached images and separate clean volumes took 23.3 seconds for curated and 28.7 seconds for Synthea. The one-shot seed exited 0 before web startup. Only web was published on loopback. |
| Idempotence | Recreated each stack twice with builds and pulls disabled. Sorted IDs, versions and last-updated timestamps hashed identically before and after each replay for all six types. The scale scan used two Patient pages and four Condition pages. |
| Recovery | In a private test hospital, loading the Patient subset alone reproduced an interrupted seed. Full verification rejected that state. Resuming completed the missing records. Unit tests cover an interrupted write with a lost receipt. |
| Refusing changes | The curated loader refused a Synthea volume. Adding the two legacy probe records to a separate disposable curated stack caused readiness and catalog to return 503 and the loader to exit 1. Fingerprints remained unchanged across each failed attempt. Unit tests also reject an altered field, a revised version and unsafe paging. |
| Outage and offline startup | Stopping HAPI produced 503 on both endpoints. Restart restored readiness with 100 patients. A further scale restart with all three networks internal, no build and no pulls passed via an in-container HTTP check. |
| Browser | Chrome verified both profiles at 1280, 390 and 320 px. Keyboard recheck, removal of stale counts during failure and successful retry passed. |
| Engineering | 114 tests passed. Lines 98.67%, branches 94.49%, functions 98.59%, statements 97.59%. Strict type checking, lint, formatting and production build passed. Independent implementation and baseline security reviews found no blockers. |

The pinned HAPI server is the sole source of hospital reads and writes via REST. A single loader checks the six supported live collections, confirms missing IDs, submits ordered transactions of up to 50 records, checks receipts and validates the result. Readiness and catalog repeat the bounded scan, checking IDs, content and version 1. They do not audit deleted resources, unrelated types or historical versions. Concurrent writers, arbitrary upstream systems and real data are outside this trust boundary. Full scans on every check are appropriate for these small snapshots. Reassess the cost before increasing the dataset size.
