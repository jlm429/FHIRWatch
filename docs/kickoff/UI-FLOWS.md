# FHIRWatch dashboard flows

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
