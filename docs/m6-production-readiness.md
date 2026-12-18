# M6 · From local prototype to production readiness

**Deferred.** FHIRWatch stops at [M5](m5-verification.md), a local demonstration with synthetic records. M6 would establish whether the system is ready for a limited pilot. A hospital deployment would require a separate decision with the participating organization.

## What M6 would verify

The starting point is [GitHub Actions CI](../.github/workflows/ci.yml) and a single active population search per web process. The estimates below cover engineering and verification on synthetic data. They assume one engineer with agent assistance, existing fixtures and no major redesign.

| Work | Evidence needed to proceed | Effort |
| --- | --- | --- |
| 1. Reproducibility and testability | Extend CI with isolated Compose and Playwright tests. Run all six scenarios on 12 and 250 patients, check the 100-person Synthea roster and repeat offline on Apple Silicon after setup. Require exact agreement with the expected patient sets and counts. | 2–3 days |
| 2. Reliability and auditability | Exercise missing pages, duplicate records, stalled responses, cancellation and failed imports. Show that incomplete retrieval never publishes a false care gap. Verify retries, restart, recovery and an evidence trail for each outcome. | 1–2 days |
| 3. Performance and scalability | Use local k6 tests for baseline, spikes, sustained load and recovery. Report successful searches, busy responses (HTTP 429), timeouts, p50/p95 latency and peak memory separately. Measure how quickly normal service resumes. | 1–2 days |
| 4. Security and privacy | Add dependency and code scanning, test input limits and service isolation, and verify logs exclude sensitive data. Exercise the independent security review and require passing checks on protected branches. | 1–2 days |
| 5. Accessibility and AI quality | Verify keyboard, zoom, contrast and screen-reader flows. Compare manual and AI-assisted searches on fresh wording. Measure wrong filters, omissions, corrections and refusals separately. Preserve a fully usable AI-off path. | 1–2 days |
| 6. Release and recovery | Rehearse a clean install, backup, restore and rollback. Publish a runbook, test results, known limitations and a recommendation to proceed or pause. | 1 day |

**Estimated effort is 7–12 engineer-days.** An initial automated pass may take 3–6 hours. The full estimate includes building the tests, investigating failures, repeating measurements and documenting evidence.

## Local test budget

| Resource | Planning estimate |
| --- | --- |
| Compute | Existing Apple Silicon Mac with 24 GiB RAM. Keep the Docker VM at 4 CPUs and 8 GiB. Allow 2–4 GiB more for browser and test tools. Run load and Gemma tests separately. |
| Storage | [M5 measured](m5-verification.md#local-footprint-and-reproduction) about 17 GB including the VM. Allow 20–25 GB total, temporarily up to 30 GB for isolated builds, volumes and reports. |
| Services | Reuse local Docker, synthetic fixtures and optional Gemma weights. No paid model or cloud service is required for local testing. |

Start with 20 warm runs per scenario. The provisional [performance target](kickoff/architecture.md) is p95 at or below five seconds for the 100-person roster. Report failures separately. Fast rejections do not count as successful throughput. Local spikes test overload handling. Distributed denial-of-service protection needs separate assessment at the deployment boundary.

## Before any live pilot

1. **Agree on clinical scope.** A clinical owner and FHIR integration engineer validate terminology, source completeness, permissions and expected findings against an authorized test environment. Document what a missing record means at that site.
2. **Protect access and data.** Security and privacy owners review identity, least privilege, SMART on FHIR authorization where supported, consent, encryption, audit retention and applicable obligations. Keep AI disabled until its data flow receives separate approval.
3. **Prove operational readiness.** Operations sets availability and recovery targets, monitors latency and errors, rehearses incident response and rollback, and validates capacity and network protections. Restrict rollout to an agreed cohort with an identified stop authority.

Estimate hosting and staffing after the site supplies patient volume, concurrent users, FHIR quotas, retention and uptime requirements. A pilot proceeds only with documented clinical, security, privacy and operations approval. Otherwise keep the system synthetic and local.
