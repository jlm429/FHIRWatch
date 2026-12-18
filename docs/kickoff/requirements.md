# FHIRWatch | Prototype brief

M1 through M4 authorized 16 December 2026 · Kickoff fhirwatch-f8k · M1 fhirwatch-q3q · M2 fhirwatch-pu5 · M3 fhirwatch-co1 · M4 fhirwatch-q2c · M5 approved 17 December 2026 · fhirwatch-65b

FHIRWatch independently revisits the population questions behind the 2016 Georgia Tech EMRA project. A population analyst at a local demonstration should be able to ask a question visually, explain why a synthetic patient appeared, and reproduce the answer from the same inputs. A demonstrator can introduce a simulated event and walk through the same evidence. Neither role makes care decisions.

## A five-minute demonstration

On the default stack, start with the synthetic roster. Pick **Missing HbA1c results**, set the lookback to 12 months and run. Read the count alongside the denominator, then open a patient and inspect the condition, time interval and completed observation search. Contrast that patient with one whose observation lacks a result. Choose **Medication recall**, inspect the translated criteria and run. Rebuild the criteria in the visual builder and compare patient IDs. Disconnect HAPI during a fresh run and show why no gap count is published.

## Release criteria

| ID | What the user can do | Acceptance on the fixed dataset |
| --- | --- | --- |
| R1 | Start a local synthetic hospital and dashboard with one command | On a clean ARM64 Mac with the documented prerequisites, The default Compose stack seeds once and shows the expected roster. Restart preserves IDs and counts. All scenarios work with internet disconnected after build and image acquisition. |
| R2 | Explore a population and build a query | Browse everyone, choose a preset or combine typed rows using AND or OR. Edit age, coded set, date window and grouping. Remove or reset a row. Invalid or contradictory bounds produce an inline explanation and prevent execution. |
| R3 | Find patients over an age with a recorded condition or medication order | At the exact birthday boundary, “over 65” excludes age 65. Duplicate facts count once per patient. Unknown birth dates remain visible as uncertain. |
| R4 | Investigate a missing HbA1c record | Restrict to the diabetes cohort, distinguish qualifying observation, no matching record, and indeterminate evidence. Show the searched interval, source limits and individual evidence. |
| R5 | Compare recorded condition prevalence by age band or administrative gender | Display distinct numerator, denominator and percent per group. Include unknown demographics. A zero denominator shows “No eligible patients”. Selecting a group filters the table and an accessible data view, clearing restores it. |
| R6 | Simulate a product recall or an outbreak | A local event creates editable criteria with visible provenance. Recall shows potentially affected patients with matching orders. Outbreak shows a chosen population without a recorded completed dose for a selected vaccine set. Manual equivalents return identical classifications and evidence. |
| R7 | Inspect execution and repeat it | Inspect normalized criteria, trace of REST searches, page counts, joins, exclusions and resource references. Rerun the same inputs on the same seed to reproduce classifications and counts. Changing filters clears the previous result. |
| R8 | Recover safely | Cancel, retry or correct a failed run. A missing page, cap, server error or invalid response cannot turn into zero matches or a record gap. The user can recover without reloading the dashboard. |

Monitoring in this release means rerunning a preset or responding to a manually triggered event. Continuous polling, subscriptions, scheduling, alert delivery, writes to clinical records, patient contact, risk scores, recommendations, hosted model integrations, unrestricted FHIR exploration, saved accounts and real data are out of scope. The prototype makes claims only about recorded evidence in a bounded synthetic dataset.

## M5 acceptance criteria

| ID | Goal | Demonstration |
| --- | --- | --- |
| R9 | Ask and interpret a question without FHIR knowledge | Offer six guided questions. Preview population, criteria, dates and limits before manual searches. Let users save named builder filters, hide or restore defaults and remove custom searches. For both events show a fictional notice and exactly which parts are searchable. Inspect evidence, change a filter and distinguish empty, uncertain and incomplete results. |
| R10 | Explore a larger, varied synthetic population | Verify all six answers and group counts against independent expectations on a new profile. Preserve the curated reference and roster-only scale profiles. |
| R11 | Search in everyday language | **Search with Gemma** authorizes automatic read-only execution once the query passes validation. Clarify ambiguity. Omit a recognized independent extra requirement only with a visible warning listing what was omitted. Decline unsupported requests otherwise. Show the query, summary and matching patients. Support editing the question or filters and preserve manual search on failure. |

## One dashboard

See the [wireframe and interaction flows](UI-FLOWS.md). After readiness and catalog checks, open **Ask Gemma** when enabled on a supported dataset. Otherwise start with the roster.

Use a persistent **Synthetic data** banner, source health, dataset revision and as-of date. The desktop layout has a compact criteria column and a results area. **Saved searches**, the advanced builder and both simulations use previews and explicit search actions. Keep named filters and hidden defaults in the local browser for the current dataset. Never automatically save prompts or patient records. Show the readable predicate first and expandable structured JSON second. Keep advanced trace details collapsed initially.

Place the cohort summary above a horizontal bar chart and sortable, paged patient table. Show counts alongside labels and the active denominator. Each row opens an evidence drawer with a plain-language explanation, date, status, matched coding and a scoped resource excerpt. The Run details tab shows the search trace even on failure. Use “No matching record in this dataset” for absence, “Evidence unclear” for ambiguity, and “Search incomplete” for a failed run. Never label a patient untreated, immune, exposed or disease-free based on these queries.

Support initial, seeding, ready, changed, running, empty, failed, cancelled and completed states. Show the current stage plus page count, never invented progress percentages. Disable duplicate submission. Announce updates in a live region, move focus to invalid fields, return focus after drawer dismissal, and keep Cancel reachable. On narrow screens stack the editor and results, use a full-width evidence panel and present rows as labelled cards. Provide keyboard controls, visible focus, text equivalents, sufficient contrast and patterns beyond color. Test at 390 and 1280 CSS pixels, 200% zoom and keyboard only. Target WCAG 2.2 AA for these journeys. [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

## Decision ledger

### Confirmed by the brief

- C1. “Use synthetic patient data exclusively.” The hospital boundary is FHIR REST.
- C2. “The application must remain fully functional without an LLM.” Manual and simulated questions work without a model. Execution stays deterministic.
- C3. “Retain the existing Metaswarm 80% coverage policy and prioritize meaningful tests and deterministic verification.”
- C4. Local Apple Silicon Compose, a unified UI and owner review before implementation are required.

### M5 constraints from the owner

- Keep Gemma small, “10 gb max for gemma size”.
- Consider LoRA/PEFT only if it could improve query building.

### Approved M5 scope

The owner approved the 250-person synthetic demo, guided questions and opt-in Gemma 3 4B baseline through local Ollama. Evaluate without fine-tuning first.

### Assumptions (unconfirmed)

All choices below are proposals for owner review. The architecture and milestones inherit these IDs.

- A1. One trusted local user, one read-only synthetic source, one active run per application instance. No exposed network service or application sign-in.
- A2. Focus on all six example questions with a constrained builder, manual monitoring and two event types. Session-only run history is sufficient.
- A3. Use a Next.js modular monolith, private HAPI and HAPI-owned PostgreSQL. Delay separate application persistence and Fastify.
- A4. Begin with a 12-patient curated reference set and a separate 100-patient scale profile. Freeze dates and terminology for each revision. Use the proposed query rules as demonstration definitions.
- A5. Resource budgets and response targets in the architecture are provisional until measured. The candidate libraries and milestone estimates are also proposals.

- A6. The revised wording, colors and fictional notices have no first-time user feedback. The owner waived that walkthrough on 18 December 2026.
- A7. The 60-question evaluation is a prototype benchmark. Its accuracy on other wording and hardware remains unknown.

### PR security review (proposed for confirmation)

The request is for “a baseline check of sec for now” covering all PRs before integration. From M1, have an independent Metaswarm `security-auditor-agent` review the proposed diff and relevant tests after implementation and local checks, before pushing changes that could start CI. For PRs already open, review the latest revision before integration. Recheck any subsequent changes.

Focus on backend risks introduced by the diff. Check input validation and query limits, allowed FHIR destinations including pagination, private service boundaries, and sensitive data in errors or logs. For unrelated changes, a brief explanation of why there is no backend impact is enough.

Record the reviewed revision, outcome and any findings in BEADS. Fix and recheck credible critical or major blockers before proceeding. Track minor findings as follow-ups. This is a local workflow rule. GitHub does not automatically enforce it.

Before production deployment, expand the same checklist to cover identity, authorization, data protection and operational risks. Add automated scans and required CI checks as appropriate. A prototype pass does not establish production readiness.

[Architecture and decisions](architecture.md) · [Query semantics](query-contract.md) · [Delivery and verification](implementation-plan.md)
