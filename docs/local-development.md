# Local runbook

Run the [FHIRWatch prototype](../README.md) with synthetic data only. From the repository root, select an active Docker context. The application does not require the development agents.

## Start locally

Use Docker with Compose and Buildx. Allow four CPUs and 8 GiB of memory for Docker and keep port 3000 free. The first build downloads images and packages. Run the following from the repository root.

```sh
docker compose up --build --wait
```

Open [FHIRWatch](http://127.0.0.1:3000/). Expect **12 patients**, **curated.v1** and **2026-01-01**. The seed job exits successfully before the web service starts. **Check again** rechecks the live hospital against the snapshot. The last five checks stay on the page until reload. The [catalog](http://127.0.0.1:3000/api/catalog) publishes the six preset queries and synthetic dataset bounds without disclosing patient records.

### Try the first population query

The default stack opens the roster. Choose **Missing HbA1c results**, leave **Lookback** at 12 months and press **Find record gaps**. Of six eligible patients, two have no qualifying record, two have unclear evidence and two have a recorded result. Use **Inspect** to see why. Press Escape to return focus. **Run details** shows the executed query, verified resource counts, pages, join rule and run identity.

Changing the lookback clears the previous result. Run again to apply changes. The curated history supports 1 through 24 whole months. **Reset** restores the roster draft and **Refresh roster** retrieves it. If the search fails, check the services and select **Retry**. A retry starts a new scan. Refreshing the page clears the previous run.

### Explore groups and simulate events

- Choose **Diabetes across groups**, then **Compare groups**. Select a bar or use **View as data** to filter. Clearing the filter restores the table. The summary denominator stays fixed.
- Choose **Build your own** or **Edit all filters** for nested rules. **All** means AND and **Any** means OR. Combine up to eight rules across two levels. Review the preview before selecting **Find patients**.
- In the builder, select **Save search**, enter a unique name without patient details and choose **Save**. Reopen it under **Saved searches** to preview and run it. Use **Manage** to hide a default or remove a custom search. **Restore defaults** brings back hidden defaults only. The browser keeps names, filters and hidden defaults for this dataset. It does not automatically save prompts or patient records.
- Under **Simulate an event**, choose **Medication recall** or **Disease outbreak**. Read the notice, change the lookback or ages and check the dates and criteria. **Open in Explore** copies the simulation for editing. No alert is sent. A matching order cannot prove receipt of a particular lot.
- The six questions work on curated and demo. Synthea supports the paged roster only.

### Apple Silicon setup

On the Mac used for development, the Docker context is isolated from the default context. In each new shell select it before using the commands here. Start the VM only if stopped.

```sh
colima start fhirwatch --activate=false
export DOCKER_CONTEXT=colima-fhirwatch
```

For a fresh Apple Silicon Mac without Docker, one option is the following Homebrew setup. Skip plugin links already provided by another installation.

```sh
brew install colima docker docker-compose docker-buildx
mkdir -p "$HOME/.docker/cli-plugins"
ln -s "$(brew --prefix)/bin/docker-compose" "$HOME/.docker/cli-plugins/docker-compose"
ln -s "$(brew --prefix)/bin/docker-buildx" "$HOME/.docker/cli-plugins/docker-buildx"
colima start fhirwatch --cpus 4 --memory 8 --disk 40 --vm-type vz --activate=false
export DOCKER_CONTEXT=colima-fhirwatch
docker compose up --build --wait
```

### Operation and recovery

- Use `docker compose ps -a` and `curl -i http://127.0.0.1:3000/api/ready`. A valid local check returns HTTP 200 when ready or 503 when unavailable. During startup allow time for database initialization and HAPI. After a failure, correct the cause, rerun the startup command and select **Retry**.
- Only the web port is published, on loopback. The web service reaches HAPI on a private network. Only HAPI can reach PostgreSQL over the database network. There is no FHIRWatch application database. Never connect this demo to real patient data or expose it publicly.
- `docker compose down` stops the stack and preserves its volumes. Keep `hospital-data` and `hospital-key` together. If one is missing, restore the matched pair or choose a new Compose project for a fresh synthetic instance. Never print the generated database key. To release the VM's memory, run `colima stop fhirwatch` if using this profile.

## Synthetic profiles

The default `curated` profile covers six known cases with fixed expected results. Its 42 resources include 12 patients. The separate `synthea` scale profile contains 100 patients and 176 linked conditions. It has no clinical presets. The `demo` profile builds 250 synthetic patients with 784 resources in memory. All three profiles are packaged locally, so startup requires no data download or host Java. See [profile generation](../tools/fixtures/synthea.md) and [M2 evidence](m2-verification.md).

For the larger demo on port 3000, select the profile for every Compose command in this shell. Stop the previous stack before switching. The volumes are distinct. To return to the default, stop the demo, unset `FHIRWATCH_PROFILE` and start again.

```sh
export FHIRWATCH_PROFILE=demo
docker compose up --build --wait
```

To run a second stack at [port 3102](http://127.0.0.1:3102/) without affecting the default hospital, use the following command. It starts a second JVM and database.

```sh
FHIRWATCH_PROFILE=synthea FHIRWATCH_PORT=3102 docker compose -p fhirwatch_scale up --build --wait
```

Stop that stack while keeping its volumes.

```sh
FHIRWATCH_PROFILE=synthea FHIRWATCH_PORT=3102 docker compose -p fhirwatch_scale down
```

## Optional local Gemma

The standard stack needs no model. To try Gemma search, use the demo or curated profile. Keep prompts synthetic and avoid personal information. Review the [model terms and listing](https://ollama.com/library/gemma3:4b-it-q4_K_M) before downloading. Allow extra space for the runtime image and weights. Check the registry manifest with Node 24+ before pulling. Abort if the pinned digest differs or total model bytes exceed 10 GB. Run these commands from the repo root in a shell with Docker access.

```sh
(
set -eu
node --input-type=module -e '
  import { createHash } from "node:crypto";
  const response = await fetch("https://registry.ollama.ai/v2/library/gemma3/manifests/4b-it-q4_K_M");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!response.ok || createHash("sha256").update(bytes).digest("hex") !== "68ceab7e468a31c988b44d5a4984a0e21f58c4f7158c6ce29c1804babac38df7") process.exit(1);
  const m = JSON.parse(bytes);
  const total = [m.config,...m.layers].reduce((n, l) => n + l.size, 0);
  if (!Number.isSafeInteger(total) || total > 10000000000) process.exit(1);
  console.log(total, "bytes");
'
image=$(docker compose -f compose.yaml -f compose.gemma.yaml config --images ollama)
docker run --rm --entrypoint /bin/sh -v fhirwatch_gemma3_4b:/root/.ollama/models "$image" -ec '
  ollama serve >/dev/null 2>&1 &
  for i in 1 2 3 4 5; do ollama list >/dev/null 2>&1 && break; sleep 1; done
  ollama pull gemma3:4b-it-q4_K_M
  echo "68ceab7e468a31c988b44d5a4984a0e21f58c4f7158c6ce29c1804babac38df7  /root/.ollama/models/blobs/sha256-68ceab7e468a31c988b44d5a4984a0e21f58c4f7158c6ce29c1804babac38df7" | sha256sum -c -
  ollama list
'
)
```

The download uses a temporary container with registry access. Inference uses an internal network and no published port. Use the same two files for subsequent commands.

```sh
export FHIRWATCH_PROFILE=demo
docker compose -f compose.yaml -f compose.gemma.yaml config --format json | node tools/check-gemma.ts
docker compose -f compose.yaml -f compose.gemma.yaml up --build --wait
```

**Ask Gemma** opens first. Try the example and select **Search with Gemma**. This authorizes a read-only search that runs automatically after validation. Check the full question, filter summary and dates for diabetes, ages 50 through 70 and nine months without a recorded HbA1c result. Expand **Query JSON** to verify the exact filters. The patient list initially shows matches.

- Use **Edit question** to try “Older people with diabetes”. Answer “65 and older” and select **Continue search**.
- “Patients over 40 w diabetes” and “pts >40 w/ diabetes” both search ages 41 and up with active, confirmed diabetes. `w/o` means without.
- “Patients over 40 who haven't had an A1c test” checks everyone aged 41 and up for a missing HbA1c result across all available history. Add “in six months” to narrow the window or “with diabetes” to narrow the population. A missing result cannot establish whether a test was performed.
- Try “Diabetic patients with lab results but no HbA1c in nine months” for a partial search. Check that **Not applied** lists “lab results”. The search can include people without any lab results.
- Try “Find people in their 50s with active diabetes” and verify ages 50 through 59. A blue reminder accompanies a normal search. An amber alert explains a disagreement, a search recovered from a model refusal, or an omission. The colors convey observed differences. They carry no probability estimate. Check the summary in both cases.
- Use **Edit filters** to adjust the search and run manually. If Gemma declines a question, try a saved search or the builder.

To return to manual operation, run `docker compose -f compose.yaml -f compose.gemma.yaml down` then `docker compose up --wait`. The dedicated model volume persists. To reclaim just the model files later, with the optional service down and no other users of the volume, remove only `fhirwatch_gemma3_4b` through Docker volume management. This requires another download before re-enabling Gemma. Preserve all hospital volumes.

### Replay the Gemma test sets

Use the demo profile with Gemma enabled and install the development dependencies. Run one command at a time from the repository root. Leave Ask Gemma idle during each run because the endpoint accepts one draft at a time.

| Command | Cases | Checks |
| --- | ---: | --- |
| `node tools/gemma-eval.ts --evidence` | 11 | Combined age and HbA1c example, vaccine and lab wording, partial queries and omission warnings, two-step clarification |
| `node tools/gemma-eval.ts` | 60 | Six guided question families and ambiguity, unsupported and adversarial controls |
| `node tools/gemma-eval.ts --recovery` | 12 | Age wording, grouped orders, missing results, a follow-up, two controls, shorthand and full-history searches |
| `node tools/gemma-eval.ts --blind` | 24 | Independently authored paraphrases and controls, held out for the initial score |

The [evaluator](../tools/gemma-eval.ts) contains synthetic questions and hand-defined expectations. The [independent set](../tools/gemma-blind.json) has its own file. All four sets now serve as regression tests. Use fresh, unseen questions to measure generalization and keep evaluation cases out of training data.

The evaluator posts only to the loopback draft endpoint. It compares the whole canonical query, template and exact omissions for drafts and the response kind for refusals and clarifications. Each clarification turn is a separate request. It prints case IDs, outcomes, review flags (`adjusted` or `fallback` when present), differing field paths and timings, and exits nonzero for any miss. It never runs a patient search. For a cold first sample, unload the model first with `docker compose -f compose.yaml -f compose.gemma.yaml exec ollama ollama stop gemma3:4b-it-q4_K_M`. Otherwise the first latency can be warm. See [measured limitations](m5-verification.md).

## Verify hospital persistence

Use one writer at a time. On a running stack, compare fingerprints of the stored IDs, versions and last-updated timestamps across a restart. An empty replacement volume could be reseeded with the same IDs and version 1, so checking readiness alone would miss the replacement. The command prints only a hash.

```sh
(
set -eu
fhirwatch_fingerprint() {
  docker compose run --rm --no-deps -T seed node --input-type=module -e '
    import { createHash } from "node:crypto";
    import { search, types, key } from "./tools/fixtures/snapshot.ts";
    import { budget } from "./tools/fixtures/transport.ts";
    const limits = budget(), rows = [];
    for (const type of types) {
      for (const r of await search(type, limits)) {
        rows.push([key(r), r.meta.versionId, r.meta.lastUpdated]);
      }
    }
    console.log(createHash("sha256").update(JSON.stringify(rows.sort())).digest("hex"));
  '
}
before=$(fhirwatch_fingerprint)
docker compose down
docker compose up -d --no-build --pull never --wait
after=$(fhirwatch_fingerprint)
test -n "$before" && test "$before" = "$after" || exit 1
printf 'Unchanged fingerprint %s\n' "$after"
)
```

The loader fills in missing records after an interrupted load. It rejects extra or changed data in the six supported resource types. On failure, inspect `docker compose ps -a` and `docker compose logs seed`, confirm the intended profile and rerun startup once HAPI is available. Preserve both volumes if contents disagree. To start clean without deleting data, use a new project name and free port, for example `FHIRWATCH_PORT=3103 docker compose -p fhirwatch_fresh up --build --wait`.

Volume names include the Compose project and profile. After an M1 upgrade, Compose may warn that it left the previous `hospital-data` and `hospital-key` volumes untouched. This is expected. The legacy `probe create` command adds two extra records and invalidates a seeded snapshot. Use that probe only against an isolated test hospital.

## Develop and verify

The runtime needs no host Java or Node installation. For development use Node.js 24.15+ within 24.x or Node.js 26.x and pnpm 10.34.10. Install pnpm if missing with `npm install --global --ignore-scripts pnpm@10.34.10`.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test:coverage
pnpm build
```

Vitest includes unimported source and loads all four 80% thresholds from [the repository policy](../.coverage-thresholds.json). Use `pnpm dev` on a free port 3000 for UI development. A host-only server cannot resolve the private Compose hostname, so use Compose for the connected experience. No credentials, external model, cloud account or host database are required.

| Area | Responsibility |
| --- | --- |
| `apps/web` | Next.js dashboard, readiness, catalog and streaming query API |
| `packages/domain` | TypeScript and Zod validation, deterministic evaluation and evidence |
| `infra` and `compose.yaml` | Private HAPI and PostgreSQL, limited database role, persistent storage |
| `tools/fixtures` | Frozen resources, catalog, oracle, digest checks, verified read-only scans and one-shot FHIR loader |
| `tools/probe.ts` | Opt-in transaction and persistence verification |

See the [M5 verification record](m5-verification.md), [M4 verification record](m4-verification.md), [M3 verification record](m3-verification.md), [M2 verification record](m2-verification.md), [M1 verification record](m1-verification.md), [kickoff brief](kickoff/requirements.md), [architecture](kickoff/architecture.md), [milestones](kickoff/implementation-plan.md) and [Metaswarm setup](metaswarm-setup.md).
