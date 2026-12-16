# FHIRWatch

**Explore patient populations. Trace each finding back to the evidence.**

FHIRWatch aims to help healthcare teams identify groups of patients who may need follow-up and understand why each person appears on a list.

Consider a team looking for patients with diabetes who have no recorded HbA1c result in the past year. A pending lab result, a missing record and a failed search call for different responses. The design keeps those cases separate so a team can see what the data supports.

**M4 · Local prototype · Synthetic data only**

Build a population query, compare groups in a chart, or simulate a medication recall or disease outbreak. Each path runs through the same engine against a local HL7 FHIR R4 hospital. Inspect the evidence for any finding. If a search is incomplete, the dashboard withholds the counts and offers a retry.

<p align="center">
  <a href="docs/images/fhirwatch-m4.png"><img src="docs/images/fhirwatch-m4.png" width="600" alt="The visual builder and an interactive chart showing recorded diabetes prevalence by administrative gender across 12 synthetic patients"></a>
</p>

## How we build with agents

FHIRWatch is also a case study in **human-directed, agentic software engineering**. The project owner sets priorities, approves milestones and authorizes publication. Codex agents work in separate contexts to implement changes and challenge each other's assumptions. The running application requires no AI model or API key.

| Tool | Role in the development lifecycle |
| --- | --- |
| [Metaswarm](https://github.com/dsifry/metaswarm) | Coordinates requirements, design review, planning and implementation. Six perspectives reviewed the design, then three independent reviewers checked the plan. |
| [Superpowers](https://github.com/obra/superpowers) | Guides test-driven development. Reproduce the failure, make the smallest change that passes, then verify the result independently. |
| [BEADS](https://github.com/gastownhall/beads) | Tracks work, dependencies, blockers and review outcomes across sessions. The local database stays out of Git. Verification reports preserve the results for readers. |

### A review that changed the test

A reviewer asked what would happen if someone typed an incomplete number into the outbreak simulator. In Chrome, typing `4e` silently removed the upper age limit and broadened the search. The team reproduced it, added regression tests and verified in Chrome that the dashboard now blocks the query until the input is corrected or cleared.

Before publication, a separate agent performs a focused backend security review. The [review gates](docs/metaswarm-setup.md#review-and-enforcement-smoke-test) depend on agent compliance. GitHub does not enforce them yet.

## Engineering for the long term

| Quality attribute | What the prototype demonstrates |
| --- | --- |
| Interoperability and maintainability | The TypeScript and Next.js app talks to HAPI FHIR through its REST API. Only the hospital service accesses PostgreSQL. |
| Reliability and auditability | Interrupted loads resume. A changed record or extra patient prevents the dashboard from reporting a verified dataset. [Expected results](tools/fixtures/oracle.json) are frozen before the query engine is built. |
| Privacy and security | Only the dashboard is exposed on localhost. The browser receives a verified summary and scoped evidence for each synthetic patient. Hospital and database services stay private. |
| Testability and accessibility | All four coverage measures exceed the [80% threshold](.coverage-thresholds.json). Browser checks exercised keyboard navigation, mobile layouts and recovery from failure. |
| Portability and scalability | Both profiles ran on Apple Silicon with Docker Compose. The 100-patient profile exercised pagination and offline startup. Production scale and high availability remain open questions. |

## Milestones

| Stage | Outcome | Status |
| --- | --- | --- |
| [M1 · Foundation](docs/m1-verification.md) | Local hospital, connection dashboard and engineering checks | Complete |
| [M2 · Synthetic data](docs/m2-verification.md) | 12 curated patients for correctness and 100 Synthea patients for scale experiments | Complete |
| [M3 · First population query](docs/m3-verification.md) | Patient roster, HbA1c record gaps and supporting evidence | Complete |
| [M4 · Interactive exploration](docs/m4-verification.md) | Visual query builder, population charts and simulated recalls and outbreaks | Complete |
| M5 · Release evaluation | End-to-end verification, CI and measured performance | Planned |

## Run locally

With Docker Compose and Buildx available, run this from the repository root.

```sh
docker compose up --build --wait
```

Open [FHIRWatch](http://127.0.0.1:3000/) and look for **12 patients** on **curated.v1**. Select **Recorded diabetes prevalence**, press **Run** and select a bar to inspect the patients in that group. The [local runbook](docs/local-development.md) covers installation, the larger dataset and recovery.

[Project brief](docs/kickoff/requirements.md) · [Architecture](docs/kickoff/architecture.md) · [Query semantics](docs/kickoff/query-contract.md) · [Delivery plan](docs/kickoff/implementation-plan.md) · [Agent setup](docs/metaswarm-setup.md)
