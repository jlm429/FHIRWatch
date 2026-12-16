# Local runbook

Run the [FHIRWatch prototype](../README.md) with synthetic data only. From the repository root, select an active Docker context. The application does not require the development agents.

## Start locally

Use Docker with Compose and Buildx. Allow four CPUs and 8 GiB of memory for Docker and keep port 3000 free. The first build downloads images and packages. Run the following from the repository root.

```sh
docker compose up --build --wait
```

Open [FHIRWatch](http://127.0.0.1:3000/). Expect **12 patients**, **curated.v1** and **2026-01-01**. The seed job exits successfully before the web service starts. **Check again** rechecks the live hospital against the snapshot. The last five checks stay on the page until reload. The [catalog](http://127.0.0.1:3000/api/catalog) publishes the six preset queries and synthetic dataset bounds without disclosing patient records.

### Try the first population query

The dashboard loads the roster automatically once. Choose **Diabetes · HbA1c record gap**, leave **Lookback** at 12 months and press **Run**. Of six eligible patients, two have no qualifying record, two have unclear evidence and two have a recorded result. Use **Inspect** to see why. Press Escape to return focus. **Run details** shows the executed query, verified resource counts, pages, join rule and run identity.

Changing the lookback marks the previous result stale. Run again to apply changes. The curated history supports 1 through 24 whole months. **Reset** restores the roster draft and **Run** retrieves it. If the search fails, check the services and select **Retry**. A retry starts a new scan. Refreshing the page clears the previous run.

### Explore groups and simulate events

- In **Explore**, select **Recorded diabetes prevalence** and press **Run**. Select a bar or use **View as data** to filter patients. Clear the filter to restore the full list. The numerator and denominator in the summary stay fixed.
- Use **Reset** in Explore to start a new draft. Add rules for the population and the criteria separately. **All** means AND and **Any** means OR. Use **Add group** to combine them. The editor accepts up to eight rules across both sections and two levels of groups. Check the preview before pressing **Run**.
- In **Simulate**, choose **Medication recall** or **Disease outbreak**. Adjust the lookback or age bounds. Press **Run** to search or **Open in Explore** to inspect and edit the translated rules. No alert is sent. Compare the query hash and evidence with the corresponding preset.
- The scale profile supports the paged roster only. All six scenarios require the curated profile. See [M4 verification](m4-verification.md) for the expected counts.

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

The default `curated` profile covers six known cases with fixed expected results. Its 42 resources include 12 patients. The separate `synthea` scale profile contains 100 patients and 176 linked conditions. It has no clinical presets. Both are packaged locally, so startup requires no data download or host Java. See [profile generation](../tools/fixtures/synthea.md) and [M2 evidence](m2-verification.md).

To run a second stack at [port 3102](http://127.0.0.1:3102/) without affecting the default hospital, use the following command. It starts a second JVM and database.

```sh
FHIRWATCH_PROFILE=synthea FHIRWATCH_PORT=3102 docker compose -p fhirwatch_scale up --build --wait
```

Stop that stack while keeping its volumes.

```sh
FHIRWATCH_PROFILE=synthea FHIRWATCH_PORT=3102 docker compose -p fhirwatch_scale down
```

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

See the [M4 verification record](m4-verification.md), [M3 verification record](m3-verification.md), [M2 verification record](m2-verification.md), [M1 verification record](m1-verification.md), [kickoff brief](kickoff/requirements.md), [architecture](kickoff/architecture.md), [milestones](kickoff/implementation-plan.md) and [Metaswarm setup](metaswarm-setup.md).
