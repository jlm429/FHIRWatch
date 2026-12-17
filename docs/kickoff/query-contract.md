# Query contract v1

Proposal under A2 and A4. The execution engine accepts one vocabulary. Builder rows, saved searches, presets, event adapters and validated Gemma drafts use the same data structure. Keep provenance in a separate envelope with input kind, template ID, revision and edit flag. No input chooses a host, URL, resource path, script, database expression or query language.

## Example specification

Find patients with a qualifying diabetes record and no matching HbA1c observation in the preceding 12 calendar months, including the as-of date.

```json
{
  "version": 1,
  "asOf": "2026-01-01",
  "population": {"all": [{"kind": "condition", "set": "diabetes.v1"}]},
  "criteria": {"all": [
    {"kind": "observation", "set": "hba1c.v1", "months": 12, "expect": "noRecord"}
  ]},
  "groupBy": "ageBand"
}
```

| Field | Validation and meaning |
| --- | --- |
| version, asOf | Literal 1 and a valid UTC calendar date equal to the selected seed snapshot date. Reject other versions. |
| population | Explicit `{"everyone":true}` or a nonempty all/any group. Defines the denominator. Permit age and condition leaves. |
| criteria | Same group grammar, including all leaf kinds, or explicit everyone for exploration. Apply within the population. |
| Groups | Exactly one of all or any. Up to two group levels, eight total leaves across both trees. No arbitrary negation. |
| age | Integer min and/or max inclusive, 0 through 130, min ≤ max. Convert “over N” to min N+1. |
| condition, medicationOrder | Required versioned set of the corresponding type. Condition uses snapshot status. An order may specify a lookback. |
| observation, immunization | Required typed set and expect = recorded or noRecord. Optional months from 1 through 120, omitted means all available history through the snapshot. |
| groupBy | One of none, ageBand, administrativeGender. No free-text paths. |

Use strict Zod objects on the server and client, a 16 KiB input limit, bounded nesting before recursion and rejection of unknown fields. Return field paths and error codes before any FHIR read. Sort and deduplicate equivalent predicates for SHA-256 hashing of canonical JSON. Record the dataset digest, terminology digest and engine version separately in the run identity. Exclude input provenance from semantic identity. Repeatability applies to the same immutable snapshot, excluding timings and run IDs. [Zod](https://zod.dev/)

## Evidence rules

Each patient has a population state and a criterion state. For positive predicates, a qualifying fact proves a match. With no qualifying fact, a potentially relevant ambiguous record produces unknown. Otherwise the search found no qualifying record. For noRecord, only a completed search with neither qualifying nor ambiguous evidence matches. An explicit negative event is labelled separately, with its date and reason. It is never generalized to a patient-wide finding. An incomplete search fails the run before classification.

- **Patient** is the roster key. Include every unique synthetic Patient ID in the seed. Compute completed years on the snapshot date, treating a leap-day birthday as March 1 in a non-leap year. Missing or partial birth dates yield unknown. Use bands 0–17, 18–44, 45–64, 65+ and unknown. Display Patient.gender as administrative gender with missing distinct from recorded unknown. [Patient](https://hl7.org/fhir/R4/patient.html)
- **Condition** uses subject, code, clinicalStatus active and verificationStatus confirmed at snapshot. Ignore entered-in-error and resolved records for this active cohort. Keep refuted evidence visible as a refutation of that record. Missing or provisional status for a matching code yields uncertainty. No historical reconstruction from current status. [Condition](https://hl7.org/fhir/R4/condition.html)
- **Observation** uses subject, code and effectiveDateTime. Require final, amended or corrected with a result. For the demo HbA1c set require a numeric valueQuantity with a recognized UCUM unit. Matching dataAbsentReason, pending results, unsupported time representations or unclear units yield unknown when potentially in scope. Exclude cancelled and entered-in-error. The initial set covers LOINC 4548-4 only. Other assays and panel components require explicit mapping before adding datasets. [Observation](https://hl7.org/fhir/R4/observation.html) · [LOINC 4548-4](https://loinc.org/4548-4/)
- **MedicationRequest** uses subject, intent order, status active or completed and authoredOn for the selected window. Match medicationCodeableConcept or resolve a local medicationReference to Medication.code. Exclude draft, cancelled and entered-in-error. Flag other matching statuses as uncertain. A recall event selects product codes and months. Results indicate orders for the product. Dispensing, ingestion and lot-level exposure require other evidence. [MedicationRequest](https://hl7.org/fhir/R4/medicationrequest.html)
- **Immunization** uses patient, vaccineCode, occurrenceDateTime and completed status. An outbreak event supplies an age range and vaccine set. With no completed dose and an explicit not-done record, include the patient in the no-completed-dose cohort with the distinct label “Dose documented as not given”. Preserve both events if a completed dose exists. Ignore entered-in-error. Completion alone says nothing about immunity. [Immunization](https://hl7.org/fhir/R4/immunization.html)

For time windows take the day after asOf at 00:00 UTC as the exclusive upper bound. Subtract calendar months with end-of-month clamping for the inclusive lower bound. The example interval is [2025-01-02, 2026-01-02). Normalize instants with offsets to UTC. Accept full dates as UTC days. Mark uncertain dates that could overlap the interval unknown. If the seed's declared history cannot cover a requested interval, explain that limit and suppress absence claims for that interval.

Use exact system plus code membership, any coding within a concept, with locally versioned and reviewed lists. Start with SNOMED CT for conditions, LOINC and UCUM for labs, RxNorm for medication and CVX for vaccines. Check release provenance and redistribution permissions before packaging. Use clearly named synthetic systems in fixtures where required. Never infer equivalence from display text. A potentially relevant unsupported coding or missing coding yields unknown unless other evidence proves a match. [R4 datatypes](https://hl7.org/fhir/R4/datatypes.html)

Combine states using three-valued logic. AND fails on any false and otherwise propagates unknown. OR succeeds on any true and otherwise propagates unknown. Keep all contributing evidence. Only definite population members enter the denominator. Report uncertain eligibility separately. For each group, show definite matches / all eligible plus unknown criterion count. A condition prevalence preset uses everyone as population and active condition as criteria. Report **recorded prevalence**. Never sum per-record counts or silently drop a missing group.

## Execution and limits

1. Preflight the configured source with GET /metadata. Require R4 4.0.1, JSON and type search for each requested resource. Probe actual behavior with the selected fixture, including server pagination. Lock runs to the verified dataset revision. [CapabilityStatement](https://hl7.org/fhir/R4/capabilitystatement.html)
2. Compile required types into one bounded scan per type. For example GET /Patient?_count=100, /Condition?_count=100 and /Observation?_count=100 relative to the pinned FHIR base. This deliberately simple reference implementation avoids N+1 reads, unreliable reverse chains and unsafe absence shortcuts. Future search pushdown must agree with this oracle, including unknowns.
3. Accept searchset Bundles, classify outcome entries and reject unexpected or malformed content. Follow the server's opaque next link to exhaustion, even on short pages. Restrict resolved links to the configured scheme, authority and FHIR base path, reject credentials, encoded traversal, redirects and cycles. Never infer completion from Bundle.total. Deduplicate by type and ID. Fail on conflicting versions. [R4 search](https://hl7.org/fhir/R4/search.html) · [Bundle](https://hl7.org/fhir/R4/bundle.html)
4. Before classification, compare the deduplicated ID set and normalized resource digests for every scanned type against the verified manifest. A missing next link on a valid-looking page must still fail when records are missing. Build in-memory indexes by patient and medication. Resolve only relative or same-base absolute references to allowed types. Reject dangling, external, identifier-only or contained references during seed verification. Fail the run on broken joins or snapshot mismatch. The prototype does not promise consistent scans on a changing source. [References](https://hl7.org/fhir/R4/references.html)
5. Evaluate, group and sort deterministically by stable patient ID. Return run identity, counts, matched and uncertain rows, per-leaf reasons, resource IDs and versions, safe display excerpts, interval, searched types and page ledger. Absence evidence is the completed search and checked scope. Keep excluded cases inspectable. Show sanitized query shapes in traces and redact opaque cursor values.
6. Bound the run to 300 pages, 20,000 resources, 64 MiB decoded data, 30 seconds and two in-flight requests. Abort streams at limits. Allow two bounded retries for transient read failures within the deadline, honoring Retry-After when feasible. Cancel through an abort signal. On error return stage and corrective action without a publishable cohort. Test all limits and adjust only with measured evidence.

## Proposed golden cases

For a 12-person seed, reserve P01–P06 for confirmed active diabetes. P01 has a qualifying lab at the lower boundary, P02 has none, P03 has a matching absent result, P04 has only an older result, P05 has two qualifying results and P06 has only a preliminary result. Expect gaps P02 and P04, uncertain P03 and P06, recorded P01 and P05. Record prevalence is 6/12. Freeze complete demographic, order and vaccine oracles independently before engine work. Include an exact birthday, partial date, refutation, duplicate facts, both medication representations, explicit not-done and completed dose in the remaining cases. Exercise broken links and truncated searches separately as failure fixtures.
