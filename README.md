# FHIRWatch

**Explore patient populations. Trace each finding back to the evidence.**

FHIRWatch aims to help healthcare teams identify groups of patients who may need follow-up and understand why each person appears on a list.

Consider a team looking for patients with diabetes who have no recorded HbA1c result in the past year. A pending lab result, a missing record and a failed search call for different responses. The design keeps those cases separate so a team can see what the data supports.

**v0.2.0 · Local prototype · Synthetic data only**

The dashboard connects to a simulated hospital over HL7 FHIR R4 and verifies its records against a known dataset. Six example questions have independently checked expected answers. The first interactive patient search comes in M3. Use it only for demonstrations.

<p align="center">
  <a href="docs/images/fhirwatch-v0.2.0.png"><img src="docs/images/fhirwatch-v0.2.0.png" width="480" alt="FHIRWatch connection dashboard showing a verified synthetic population of 12 patients as of January 1, 2026"></a>
</p>

## How we build with agents

FHIRWatch is also a case study in **human-directed, agentic software engineering**. The project owner sets priorities, approves milestones and authorizes publication. Codex agents work in separate contexts to implement changes and challenge each other's assumptions. The running application requires no AI model or API key.

| Tool | Role in the development lifecycle |
| --- | --- |
| [Metaswarm](https://github.com/dsifry/metaswarm) | Coordinates requirements, design review, planning and implementation. Six perspectives reviewed the design, then three independent reviewers checked the plan. |
| [Superpowers](https://github.com/obra/superpowers) | Guides test-driven development. Reproduce the failure, make the smallest change that passes, then verify the result independently. |
| [BEADS](https://github.com/gastownhall/beads) | Tracks work, dependencies, blockers and review outcomes across sessions. The local database stays out of Git. Verification reports preserve the results for readers. |

### A review that changed the test

A reviewer spotted a flaw in the restart test. The dashboard could turn green even after data loss if the loader recreated the same patients in an empty database. The [restart check](docs/local-development.md#verify-hospital-persistence) now compares fingerprints of record IDs, versions and update times before and after restart. Both datasets passed.

Before publication, a separate agent performs a focused backend security review. The [review gates](docs/metaswarm-setup.md#review-and-enforcement-smoke-test) depend on agent compliance. GitHub does not enforce them yet.

## Engineering for the long term

| Quality attribute | What the prototype demonstrates |
| --- | --- |
| Interoperability and maintainability | The TypeScript and Next.js app talks to HAPI FHIR through its REST API. Only the hospital service accesses PostgreSQL. |
| Reliability and auditability | Interrupted loads resume. A changed record or extra patient prevents the dashboard from reporting a verified dataset. [Expected results](tools/fixtures/oracle.json) are frozen before the query engine is built. |
| Privacy and security | Only the dashboard is exposed on localhost. The browser receives verified dataset metadata. Hospital and database services stay private. |
| Testability and accessibility | 114 tests passed, with all four coverage measures above the [80% threshold](.coverage-thresholds.json). Browser checks exercised keyboard navigation, mobile layouts and recovery from failure. |
| Portability and scalability | Both profiles ran on Apple Silicon with Docker Compose. The 100-patient profile exercised pagination and offline startup. Production scale and high availability remain open questions. |

## Milestones

| Stage | Outcome | Status |
| --- | --- | --- |
| [M1 · Foundation](docs/m1-verification.md) | Local hospital, connection dashboard and engineering checks | Complete |
| [M2 · Synthetic data](docs/m2-verification.md) | 12 curated patients for correctness and 100 Synthea patients for scale experiments | Complete |
| M3 · First population query | Patient roster, HbA1c record gaps and supporting evidence | Next |
| M4 · Interactive exploration | Visual query builder, population charts and simulated recalls and outbreaks | Planned |
| M5 · Release evaluation | End-to-end verification, CI and measured performance | Planned |

## Run locally

With Docker Compose and Buildx available, run this from the repository root.

```sh
docker compose up --build --wait
```

Open [FHIRWatch](http://127.0.0.1:3000/) and look for **12 patients** on **curated.v1**. The [local runbook](docs/local-development.md) covers installation, the larger dataset and recovery.

[Project brief](docs/kickoff/requirements.md) · [Architecture](docs/kickoff/architecture.md) · [Query semantics](docs/kickoff/query-contract.md) · [Delivery plan](docs/kickoff/implementation-plan.md) · [Agent setup](docs/metaswarm-setup.md)
