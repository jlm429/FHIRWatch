# Architecture and decision record

The owner authorized the [M1 foundation](../m1-verification.md), [M2 synthetic source](../m2-verification.md), [M3 query](../m3-verification.md) and [M4 exploration](../m4-verification.md). The remaining design describes the target prototype under A1–A5 in the [brief](requirements.md).

## Boundaries and topology

```text
Browser on localhost
  | one origin, UI and run API
  v
Next.js container (Node runtime)
  Builder / preset / event adapter       future provider adapter
                |                               |
                +----------- draft -------------+
                               |
                   strict schema + policy
                               |
                 planner -> R4 reader -> indexes
                               |            |
                               |       cohort evaluator
                               |            |
                               |       evidence + groups -> UI
                               v
     private HAPI R4 <--- one-shot seed container
              |
     private PostgreSQL -> named volume
```

The app owns the contract, evaluator and presentation. Use a pure TypeScript domain package with no web, ORM or FHIR transport imports. A server-only adapter maps the permitted R4 fields to facts and keeps source pointers. A run service owns budgets, provenance and cancellation. The UI never supplies executable search strings. The loader alone issues FHIR writes during bootstrap. The hospital database is reachable only from HAPI on a separate Compose network. The application has no database credential. A method restriction in the application reader limits ordinary requests to GET. Network isolation alone cannot stop writes by a compromised app on the HAPI network.

Propose GET /api/catalog for versioned presets, allowed sets and source bounds, GET /api/ready for readiness, and POST /api/runs for validated synchronous execution. Return a bounded response with a summary, compact evidence and trace. Cap the response at 4 MiB and fail explicitly on overflow. Keep the last successful run in tab memory, use client-side result paging, and clear on reload. For progress stream typed events over the POST response. Only a terminal success event releases the results. Discard late events from older runs. Use client disconnect and a server deadline to release work. Return busy with retry guidance on concurrent submission. A failed stream invalidates the current run.

Frame each event as one UTF-8 JSON line (application/x-ndjson). Share fixtures for three shapes. The example success payload is abbreviated. Require the complete evidence fields from the query contract in real runs.

```jsonl
{"runId":"r1","type":"progress","stage":"search","pages":2}
{"runId":"r1","type":"success","result":{"eligible":6,"matched":2,"unknown":2}}
{"runId":"r2","type":"failure","stage":"search","code":"INCOMPLETE","retryable":true,"trace":[{"resource":"Observation","pages":1}]}
```

Require one terminal event. Treat EOF without one as incomplete and retain prior progress for diagnosis. Return HTTP 400 for invalid input and 429 for a busy instance before starting a stream. Under A1, accept sequential requests from the trusted operator with a single active run and bounded work. Revisit rate limits before permitting shared access.

## Decisions for review

| ADR | Recommendation | Cost and reconsideration trigger |
| --- | --- | --- |
| 01 | TypeScript, Next.js App Router and React with Node route handlers in one long-running container. Keep transport thin. | Fastify would offer a separately deployable API with dedicated lifecycle controls, at the cost of a second service, duplicated deployment setup and another network boundary. Extract when multiple clients, independently scaled long-running jobs or differing release cycles require it. Vite plus Fastify remains viable if the UI becomes a static client. [Next.js backend guidance](https://nextjs.org/docs/app/guides/backend-for-frontend) |
| 02 | Use strict Zod validation and deterministic domain functions. A pnpm workspace separates web, domain and fixture tooling with one lockfile. | One package is simpler for a small toy. Independent tests and reuse between seed tooling and the app justify these three boundaries. Avoid extra build orchestrators. |
| 03 | Use Tailwind and selected shadcn/ui components for controls, tables and drawers. Render the first bar chart with semantic HTML and CSS. | Own accessibility and upgrades of copied components. Add a chart library only when interaction complexity warrants it. |
| 04 | Run HAPI FHIR R4 as the simulated hospital, with a separate HAPI-owned PostgreSQL database. Store presets and fixture manifests as versioned files. | No durable application history beyond a session. Add an app-owned PostgreSQL store with migrations, evaluating Drizzle then, if saved queries, long-term audit or user accounts become requirements. Embedded H2 with reseeding saves memory but complicates repeatable restarts. |
| 05 | Use a closed curated fixture set for correctness and a separately prepared Synthea subset for scale. Precompute the datasets. | Requires provenance and curation. Avoid a generator service and random changes at startup. A FHIR mock is useful for fault tests but cannot prove HAPI compatibility. |
| 06 | Use Vitest for contract, domain and adapter tests, Playwright for browser flows, Docker Compose for runtime, GitHub Actions for repeatable checks after toolchain approval. | Linux hosted CI needs a separate native Mac check. Avoid a cluster, message bus, graph database and search engine until measured limits justify them. |
| 07 | Omit AI and LangGraph.js in the prototype. A future provider implements propose(text, publicCatalog) returning an untrusted draft. | OpenAI, Anthropic or local Ollama adapters would require explicit opt-in, privacy review and provider-specific evaluation. Show a readable preview and require confirmation before the same validator and executor. Never send patient facts, results or trace to a provider. No tools, network targets, SQL or direct FHIR access for the model. Consider a graph runtime only if durable multi-step tool orchestration becomes necessary. |

## Startup and reproducibility

Target command after implementation is `docker compose up --build --wait` from a clean clone using Docker Desktop or equivalent ARM64 Docker Engine with Compose v2 supporting dependency conditions and wait. Validate the actual Compose release, including one-shot exit handling. First build needs public downloads. Bundle all runtime assets including fonts. No host Node, Java, hospital account or provider key should be required. [Compose dependency ordering](https://docs.docker.com/compose/how-tos/startup-order/)

1. Pin platform-capable images and package versions by digest or lockfile. Candidate HAPI tag `hapiproject/hapi:v9.0.0-1` advertises linux/arm64. The upstream starter configuration shows R4 with in-memory H2. Configure R4 and PostgreSQL explicitly and check the running image. Disable unused interfaces, outbound integrations and remote resource resolution. [Registry manifest](https://hub.docker.com/v2/repositories/hapiproject/hapi/tags/v9.0.0-1) · [Starter configuration](https://github.com/hapifhir/hapi-fhir-jpaserver-starter/blob/master/src/main/resources/application.yaml)
2. Start PostgreSQL with a named data volume and a locally generated database secret shared only with HAPI. Wait for database health, then HAPI metadata and a real search. Publish only the web port on 127.0.0.1. Use an internal application network and isolate the database network. Keep the runtime independent of internet egress.
3. Wait for the seed job to finish before marking the web service ready. Show startup stages in Compose output, then the UI at localhost:3000. Provide a timeout, actionable failure output and retry instructions. The UI can show rechecking or unavailable when HAPI restarts. A readiness probe must confirm seed revision and integrity after recovery.
4. Pin generator version, seed, reference date, history bounds, exported types and checksum. Normalize offline to a closed graph with stable nonnumeric logical IDs and explicit references. Include only approved synthetic inputs. Synthea can export transactions using POST, so replaying raw bundles can duplicate data. Require transaction and update-create support. Compare current resources to the known manifest via FHIR REST, normalize server-managed metadata, skip identical resources and write missing entries by transaction PUT. Verify every response entry, counts, codes and references. Retry interrupted batches safely. Reject unexpected data or revisions and offer a separate clean volume without deleting existing data. [Synthea settings](https://github.com/synthetichealth/synthea/blob/master/src/main/resources/synthea.properties) · [R4 exporter](https://github.com/synthetichealth/synthea/blob/master/src/main/java/org/mitre/synthea/export/FhirR4.java) · [FHIR transactions](https://hl7.org/fhir/R4/http.html#transaction)

## Provisional capacity budget

These are planning estimates for the 12-person default and a bounded 100-person Synthea profile under the query caps. [M1 measurements](../m1-verification.md) cover an empty application stack and a separate two-resource probe. Measure seeded profiles separately.

| Resource | Initial allowance | How to check |
| --- | --- | --- |
| Host and Docker | Prefer a 16 GiB Mac with 4 CPUs and 8 GiB available to Docker. HAPI 2–4 GiB, PostgreSQL 0.5–1 GiB, web 0.5–1 GiB plus transient build or loader headroom. | Inspect container peaks during seed, build and repeated runs. Bound JVM heap below container memory. |
| Disk | Reserve 15–25 GiB free for images, build caches and volumes. Expect under 2 GiB of database data for this subset. | Measure clean and warmed disk deltas separately, including indexes. |
| Time | Budget 5–15 minutes for first pull/build/seed on broadband, 1–3 minutes for a warm restart. Aim for warm p95 ≤5 seconds for a 100-person run. | Record Mac model, Docker limits, versions, dataset and elapsed times. After warmup run each preset 20 times, report p50/p95, errors and peak memory. Count timeouts as failures. |

## Quality and trust boundaries

| Attribute | Prototype acceptance | Later hardening |
| --- | --- | --- |
| Reliability, availability | Fail closed on incomplete retrieval, health checks, restart and seed replay, cancellation and bounded retries. | Backups and restore drills, SLOs, redundancy and validated failover. |
| Scalability, performance | Bounded scans and one active run. Measure cold/warm latency, memory and resource counts. | Verified search pushdown, snapshots or bulk ingestion, quotas and workers after measurement. |
| Security, privacy | Synthetic-only allowlist, no uploads, loopback bind, validate Host and Origin, same-origin JSON requests, narrow CSP, no arbitrary URLs, no public HAPI port. Reject unexpected content, cap requests, escape clinical text, no raw payload logging or telemetry. | Identity, SMART authorization, consent, tenant isolation, encryption and governance review before any real data. |
| Observability, auditability | Ephemeral trace with run ID, hashes, versions, counts, reasons, timings and error stage. Keep logs to operational metadata. | Durable protected audit history, retention rules, alerting and redaction tests. |
| Maintainability, extensibility, testability | Typed boundaries, adapter contract tests, versioned specs and fixtures, independent golden results. | Compatibility matrix and formal schema migration policy. |
| Interoperability, portability | Probe R4 search, references and units against HAPI. Use standard container images and configurable internal endpoints. | Vendor profiles, terminology services, managed secrets and storage. Keep web instances stateless before scaling. |
| Usability, accessibility | Keyboard and narrow-screen evidence journeys plus text equivalents and empty/error recovery. | Formal accessibility audit and representative-user studies. |

Threats to test include malicious paging destinations, hostile display text, localhost requests from another origin, malformed nested queries, unexpected seed data, result amplification and partial-source false gaps. Local host compromise and a malicious database administrator are outside the trusted demo boundary. Treat any future network deployment as a new security review.
