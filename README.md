# FHIRWatch

[![CI](https://github.com/jlm429/FHIRWatch/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/jlm429/FHIRWatch/actions/workflows/ci.yml)

**Explore patient populations. Trace each finding back to the evidence.**

FHIRWatch helps healthcare teams find patients who may need follow-up and understand the evidence behind each match. It runs locally against a simulated hospital with **250 synthetic patients**, using the same HL7 FHIR R4 REST interface a hospital system would expose.

> “Show me diabetic patients between 50 and 70 who haven't had an A1c test in nine months.”

In the demo, 23 people meet the age and diabetes criteria. **12 have no qualifying result on file**, 3 have unclear evidence and 8 have a recorded result. A missing result alone cannot tell us whether the test was performed.

Ask the optional local Gemma model, build and save filters visually, or investigate a simulated recall or outbreak. Each path uses the same TypeScript query engine. The dashboard shows the criteria, flags any recognized omissions and lets you inspect individual evidence. No real patient data, cloud account or external AI key is required.

<p align="center">
  <a href="docs/images/fhirwatch-m5.png"><img src="docs/images/fhirwatch-m5.png" width="600" alt="FHIRWatch showing the age, diabetes and HbA1c filters interpreted from a question and the resulting population counts"></a>
</p>

## How we build with agents

FHIRWatch is also a case study in **human-directed, agentic software engineering**. The project owner sets priorities, approves milestones and authorizes publication. Codex agents work in separate contexts to implement changes and challenge each other's assumptions. The running application requires no AI model or API key.

| Tool | Role in the development lifecycle |
| --- | --- |
| [Metaswarm](https://github.com/dsifry/metaswarm) | Coordinates requirements, design review, planning and implementation. Six perspectives reviewed the design, then three independent reviewers checked the plan. |
| [Superpowers](https://github.com/obra/superpowers) | Guides test-driven development. Reproduce the failure, make the smallest change that passes, then verify the result independently. |
| [BEADS](https://github.com/gastownhall/beads) | Tracks work, dependencies, blockers and review outcomes across sessions. The local database stays out of Git. Verification reports preserve the results for readers. |

### What independent review caught

An early Gemma search could quietly drop a second requirement. Reviewers reproduced the failure with lab and vaccination questions. We added tests that check the **exact filters and omissions**. The dashboard shows what it searched and flags corrections or omissions in amber. On a [24-question replay](docs/m5-verification.md#independent-evaluation), improving the TypeScript checks raised exact matches from 11 to 23. Gemma still guesses on ambiguous questions, so the app asks users for missing details.

A separate agent reviews backend security before publication. These [review gates](docs/metaswarm-setup.md#review-and-enforcement-smoke-test) rely on agent compliance. [GitHub Actions](.github/workflows/ci.yml) runs lint, formatting, type checks, tests with coverage and a production build on pull requests and pushes to `main`.

## Engineering for the long term

| Quality attribute | What the prototype demonstrates |
| --- | --- |
| Interoperability and maintainability | The TypeScript and Next.js app talks to HAPI FHIR through its REST API. Only the hospital service accesses PostgreSQL. |
| Reliability and auditability | Interrupted loads resume. A changed record or extra patient prevents the dashboard from reporting a verified dataset. Frozen [expected counts](tools/fixtures/demo-oracle.json) check the six demo searches. |
| Privacy and security | Only the dashboard is exposed on localhost. The browser receives a verified summary and scoped evidence for each synthetic patient. Hospital and database services stay private. |
| Testability and accessibility | All four coverage measures exceed the [80% threshold](.coverage-thresholds.json). Browser checks exercised keyboard navigation, mobile layouts and recovery from failure. |
| Portability and scalability | Three profiles ran on Apple Silicon with Docker Compose. The 100-patient profile exercised pagination and offline startup. Production scale and high availability remain open questions. |

## Milestones

See the [changelog](CHANGELOG.md) for changes by milestone.

| Stage | Outcome | Status |
| --- | --- | --- |
| [M1 · Foundation](docs/m1-verification.md) | Local hospital, connection dashboard and engineering checks | Complete |
| [M2 · Synthetic data](docs/m2-verification.md) | 12 curated patients for correctness and 100 Synthea patients for scale experiments | Complete |
| [M3 · First population query](docs/m3-verification.md) | Patient roster, HbA1c record gaps and supporting evidence | Complete |
| [M4 · Interactive exploration](docs/m4-verification.md) | Visual query builder, population charts and simulated recalls and outbreaks | Complete |
| [M5 · Guided exploration](docs/m5-verification.md) | 250 patients, saved searches and optional local Gemma with automatic results | Complete |
| [M6 · Production readiness](docs/m6-production-readiness.md) | Evaluate whether a limited pilot is justified | Deferred |

## What’s next

**M5 is the stopping point for this local prototype.** M6 would test reliability, scalability and auditability under pressure. Can FHIRWatch recover from a hospital outage without reporting a false care gap? How much traffic can it handle? Can an operator trace a result and safely roll back a release?

[Explore the M6 scope, resource estimates and steps toward production](docs/m6-production-readiness.md).

## Run locally

With Docker Compose and Buildx available, run this from the repository root.

```sh
FHIRWATCH_PROFILE=demo docker compose up --build --wait
```

Open [FHIRWatch](http://127.0.0.1:3000/) and choose **Diabetes across groups → Compare groups**. Select a bar to explore the patients behind it. Use **Build your own → Save search** to keep a query in this browser.

The standard stack runs without AI. With [local Gemma enabled](docs/local-development.md#optional-local-gemma), **Ask Gemma** opens first. Try the example above and verify the search summary against your question. See the [runbook](docs/local-development.md) for other datasets, reproducible evaluations and recovery.

[Project brief](docs/kickoff/requirements.md) · [Architecture](docs/kickoff/architecture.md) · [Query semantics](docs/kickoff/query-contract.md) · [Delivery plan](docs/kickoff/implementation-plan.md) · [Agent setup](docs/metaswarm-setup.md)
