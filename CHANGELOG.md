# Changelog

This project records changes by milestone. Dates refer to local prototype verification.

## M5 follow-up · Search shorthand and HbA1c history · 2026-12-18

- Ask Gemma understands shorthand such as “pts >40 w/ diabetes”. It flags separate extra criteria under **Not applied** and preserves qualifiers that change the meaning of the search.
- Missing HbA1c searches apply diabetes and time filters only when requested, including periods abbreviated as `mo` or `yr`. Without a time window the dashboard highlights the full available date range.

## M5 follow-up · Gemma and continuous integration · 2026-12-18

- Ask Gemma recognizes more age ranges, time windows and grouped searches. When Gemma declines a request that FHIRWatch can still validate, the dashboard runs the search and explains how it interpreted the question.
- Blue reminders and amber alerts distinguish routine checks from recovered searches, corrected filters and omissions. Added eight [replayable cases](docs/local-development.md#replay-the-gemma-test-sets).
- Revised Gemma examples for ambiguous questions and reduced the inference batch size to fit the existing memory budget.
- GitHub Actions checks formatting, lint, types, coverage and build on pull requests and pushes to `main`. [M6 production readiness](docs/m6-production-readiness.md) remains deferred.

## M5 · Guided population search · 2026-12-17

### Added

- A reproducible 250-person synthetic demo with expected outcomes for six guided searches. The 12-person reference and 100-person Synthea profiles remain available.
- Named, browser-local searches. Save a query from **Build your own**, reopen it, remove it or restore hidden defaults. Saved searches are specific to the dataset.
- Optional local Gemma 3 4B search through Ollama. Inspect the interpreted filters, dates and structured query. Edit the question or switch to the visual builder.
- Three [replayable evaluation sets](docs/local-development.md#replay-the-gemma-test-sets) with 95 synthetic cases covering supported searches, ambiguous wording, partial queries, clarifications and unsupported requests.

### Changed

- **Ask Gemma** opens first when enabled. Submitting a question starts one validated read-only search and lists matching patients. Manual searches and simulated events retain a separate run action.
- The dashboard clears obsolete results when filters change. Recognized extra conditions the search cannot apply appear under **Not applied**. A partial match may satisfy only part of the original question.
- Recall and outbreak simulations explain the fictional event, screening criteria and limits of the available evidence.
- Updated the README, screenshot, project instructions, architecture and runbook. Permanent browser automation, CI and load testing move to M6.

### Verification and limitations

All 451 automated tests passed. The targeted evidence suite matched 11 of 11 expected outcomes. The broader replay matched 11 of 24, including seven of 18 expected drafts. Some valid requests are still declined. Review the filters before interpreting results. See the [M5 verification record](docs/m5-verification.md).

## M4 · Interactive exploration · 2026-12-16

Added the visual query builder, population charts, patient-level evidence and simulated medication recalls and outbreaks. [Verification](docs/m4-verification.md)

## M3 · Population queries · 2026-12-16

Added the patient roster and a reproducible search for missing HbA1c results with evidence and uncertainty handling. [Verification](docs/m3-verification.md)

## M1 and M2 · Local foundation and synthetic records · 2026-12-16

Established the TypeScript workspace, Docker Compose hospital, synthetic fixture loader and dataset integrity checks. [M1 verification](docs/m1-verification.md) · [M2 verification](docs/m2-verification.md)
