# FHIRWatch dashboard flows

## M5 · Population Explorer

Open **Ask Gemma** first when enabled on curated or demo. Otherwise start with the roster. The sidebar lists **Ask Gemma** when available, **Saved searches**, **Build your own** and **Simulate an event**. Synthea supports only the roster.

Selecting a saved search or simulation opens a preview with the population, editable filters and exact dates relative to the dataset snapshot. Run explicitly to apply the filters. Editing them clears previous results. In the builder, **Save search** stores a named query for this dataset in this browser. Under **Manage**, hide defaults, restore them or remove custom searches.

Use navy headings, teal actions, blue comparisons and amber uncertainty with text and icons. Preserve keyboard focus, readable contrast and data equivalents.

| Question | What the preview explains | Action |
| --- | --- | --- |
| Who has diabetes and no recent HbA1c result on file? | Active confirmed diabetes, qualifying result and lookback. Explain that a missing result does not establish that a test was skipped. | Find record gaps |
| How common is recorded diabetes across groups? | Confirmed active records divided by people in each age or administrative gender group. Show unknown groups too. | Compare groups |
| Who over 65 has recorded diabetes? | Age 66 and above on the snapshot date, with active confirmed diabetes. | Find patients |
| Who over 65 has a Product A order? | Age threshold, order status and available history. | Find patients with orders |
| Who might need review after a product recall? | Open the simulated notice and product order criteria below. | Find patients with orders |
| Who has no completed Vaccine A dose on file? | Open the simulated outbreak and chosen age range below. | Check vaccination records |

### Simulated recall RX-014 · 1 January 2026

**What happened?** In this fictional exercise a manufacturer reports a packaging mix-up affecting Product A, lot L-27. The notice is illustrative. The underlying records contain no lot information.

**Who will we check?** Search everyone for active or completed Product A orders written from 2 January 2025 through 1 January 2026 inclusive, UTC. The 12-month lookback is an editable screening choice. Update the dates when it changes. Match the exact product code directly or through a linked Medication. Exclude non-orders, drafts, cancellations and entries made in error. Count each person once.

**What can we establish?** The records show orders. They cannot confirm dispensing, use or receipt of the affected lot. Keep that limit visible beside the action and result. On the [M4 reference dataset](../m4-verification.md), 4 of 12 people have a matching order, 1 has unclear evidence and 7 have no qualifying order. Offer **Review 4 matches**, **Inspect 1 unclear case** and **Why is this person listed?** Show the supporting date, status and product. Never reuse these sample counts on a different run.

### Simulated outbreak · 1 January 2026

A fictional regional alert prompts a review of Vaccine A records. The exercise selects ages 0 through 44 as an editable example. Search all available history for a completed dose. Explain that the demo has no region or exposure filter. Separate an explicit dose marked not given, missing documentation and unclear evidence. No conclusion about immunity follows. Neither scenario sends notifications.

### Ask Gemma

**Search with Gemma** authorizes one read-only search. For example, ask for people aged 50 through 70 with diabetes and no recorded HbA1c result in nine months. If age, period or grouping is ambiguous, ask for clarification and wait for **Continue search**. Keep earlier answers visible.

Once the query passes validation, run it automatically. Show the full question, applied filters and dates, expandable query JSON and the results summary. Initially show matching patients. A blue reminder asks the user to check the interpretation. Use an amber text alert for a recovered refusal, adjusted filters or omitted criteria. If the app can separate an unsupported extra requirement, show it under **Not applied**. Otherwise decline unsupported requests. Never substitute orders for receipt of lot L-27.

Use **Edit question** to revise the wording or **Edit filters** to adjust the query manually. Keep the manual draft available on timeout or cancellation.

## M4 reference flow

Draft interaction specification for R1–R8. One page and one shared results panel. Illustrative completed gap query on the curated seed, with neutral counts before completion.

```text
FHIRWatch     SYNTHETIC DATA    Hospital ready    Dataset v1    As of 01 Jan 2026
┌───────────────────────────┬──────────────────────────────────────────────────┐
│ Explore  |  Simulate      │ HbA1c record gap                   Run details   │
│ Preset: Diabetes lab gap  │ 2 matches / 6 eligible    2 unclear  2 recorded │
│ Population                │                                                  │
│   Active diabetes         │ Record status                       View as data │
│ Criteria: ALL             │ No qualifying record     ██████  2               │
│   HbA1c · no record       │ Evidence unclear         ██████  2               │
│   Last 12 months          │ Recorded                 ██████  2               │
│ + Add rule   + Add group  │                                                  │
│ Group: None               │ Patients    [Matches] [Unclear] [All eligible]   │
│ Preview criteria          │ ID    Reason                      Evidence       │
│ Show query JSON           │ P02   No matching record          Inspect        │
│ Reset           Run       │ P04   Only older result           Inspect        │
└───────────────────────────┴──────────────────────────────────────────────────┘
```

1. **Launch.** GET readiness, then GET catalog. Show “Checking hospital” then “Loading presets” with the editor disabled. On first ready catalog only, POST an automatic everyone/everyone run with no grouping and the seed date. Display “Loading roster”, stage, pages and Cancel. Success shows all patients. An unavailable service or invalid catalog shows the failed stage, reason and Retry for that stage. Failed or cancelled initial run leaves Run available for a new roster request. No timer reruns it.
2. **Explore.** Choose a preset or add labelled population and criterion rows. Show AND/OR nesting, editable values, remove buttons and a sentence preview. Reset restores everyone. Edits clear active drilldowns, label previous results stale and require Run. Show field errors before submission. Run replaces the previous summary with progress.
3. **Compare.** Select a group bar or equivalent table button. Show group name, numerator, denominator and unknown count. A removable filter chip narrows rows without changing query totals. Inspect opens the drawer, Escape closes it. Run details exposes normalized criteria and the request trail. The unknown eligibility count has its own link outside the denominator.
4. **Simulate.** Choose recall or outbreak, enter the permitted product or vaccine set and scenario parameters, preview the translated rules, then Run. Show event origin and edits. “Open in Explore” copies the rules and keeps provenance. No event is transmitted to the hospital.
5. **Recover.** With eligible patients and zero matches show “0 of N match”, any uncertain count and Edit criteria. With zero eligible show “No eligible patients”, unknown eligibility and Edit population. On transport failure show “Search incomplete”, last completed stage, partial trace and Retry. No numeric cohort is displayed for a failed run. Cancel returns to the draft. Retry always starts a fresh run with the displayed validated inputs.

At narrow widths order the controls, summary, data and evidence vertically. Provide accessible names for every control including per-row removal, chart filters, sorting, paging and evidence. Retain focus through progress, announce completion once, and let keyboard users jump from the editor to results.
