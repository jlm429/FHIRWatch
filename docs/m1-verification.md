# M1 verification

16 December 2026 · BEADS `fhirwatch-q3q` · [Reproduction steps](local-development.md)

M1 covers the connectivity and engineering portion of R1. The hospital uses synthetic records only. Population loading, a roster, saved queries, AI and application persistence are outside this milestone.

## Evidence

| Check | Observed result |
| --- | --- |
| Native startup | Apple Silicon, Colima 0.10.3, Docker Engine 29.5.2, Compose 5.8.1, 4 CPUs, 8 GiB VM, 40 GiB sparse data disk. Node 24.24.0, HAPI v9.0.0-1 and PostgreSQL 17 ran on Linux ARM64. |
| Web | Production build passed. Chrome showed the connected state at 1280, 768, 390 and 320 px without horizontal overflow. Keyboard activation, retry and a simulated outage passed. |
| FHIR | The private server advertised R4 4.0.1. The dashboard verified Patient search. A separate test stack created a Patient and Condition in one transaction containing two PUTs and found the Condition by subject. Verification passed after recreating containers while retaining volumes. Replaying create passed. |
| Recovery | Stopping HAPI produced HTTP 503 with a false readiness flag. Restarting restored HTTP 200 and true readiness. A foreign Origin returned 403. |
| Isolation | Only 127.0.0.1 port 3000 was published. Web could not resolve the database hostname. The first internal-only network setup prevented host access despite healthy containers. A web-only front network fixed it. HAPI access logging now emits fixed messages. |
| Development | Node 26.0.0, pnpm 10.34.10, frozen installation, ESLint, Prettier, strict type checking and production build passed. Vitest passed 44 tests. Lines 98.23%, branches 94.93%, functions 100%, statements 96.80%. |
| Negative control | In a disposable domain copy, nine tests passed while an unimported module reduced lines to 72.72%, branches to 75%, functions to 66.66% and statements to 69.23%. The 80% gate failed. Removing the control restored 100% on that subset. |
| Review | Independent implementation reviews passed. Two minor findings led to regression checks for five-entry history eviction and partial transaction failure. A separate baseline security review found no blockers for local synthetic use. Recheck changes before publication. |

## Resource observations

On this Mac, startup on new volumes with cached images and build layers took 20.4 seconds. Recreating the probe stack with existing data took 19.9 seconds. The initial public image pull took 17.2 seconds separately. These timings exclude installing the VM and tooling.

A sample of the running empty stack showed 88 MiB for web, 1,017 MiB for HAPI and 54 MiB for PostgreSQL, about 1.13 GiB total. Docker reported about 2.1% CPU combined at that instant. These point samples exclude the host, browser and VM overhead. Build peaks and seeded performance remain unmeasured.

The VM's root and data directories occupied about 3.8 GiB combined. Docker reported 2.64 GB of images, 795 MB of build cache and 122 MB of volumes including both projects. These figures overlap the VM measurement. Host dependencies and the local Next.js build occupied about 580 MiB, excluding package caches.

## Scope limits

The application assumes one trusted local operator. No network deployment or real data is authorized. The baseline reviewer is a workflow check. GitHub enforcement, CI and pre-push hooks are absent. SwarmWatch used live host metrics and sanitized BEADS snapshots, with no native Codex session reader. M2 is the next proposed milestone for deterministic seeding.
