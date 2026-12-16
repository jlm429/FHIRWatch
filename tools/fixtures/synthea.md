# Synthea scale profile v1

Only the frozen [JSON array](synthea.json) is needed at runtime. Use this snapshot to measure loading, paging and joins. It has no clinical presets. Truncation and recoding make clinical comparisons and absence claims invalid, including inside the retained interval.

The source is [Synthea v3.4.0](https://github.com/synthetichealth/synthea/releases/tag/v3.4.0), with the bundled Massachusetts inputs, 100 living synthetic people, population seed 20260101 and clinician seed 20260102. The reference date and `asOf` are 2026-01-01. The simulation ends at midnight UTC on 2026-01-02. The R4 exporter requests three years of history to cover the narrower window below. It emits Patient, Condition and additional Encounter records.

[Normalization](synthea.ts) sorts patients by source UUID, replaces IDs with S001 through S100, and retains birth date and administrative gender. It verifies each Condition subject and keeps at most two records per person with the latest onset dates in `[2024-01-02, 2026-01-02)` UTC. Same-day records count separately. Only the UTC day, generated ID, local Patient reference and generic synthetic code `scale` survive. The resulting 176 Conditions link to 95 people and span multiple 100-record pages. No source codes, labels, encounters, names, addresses, identifiers, narrative or server metadata are copied.

## Reproduce from the repository root

Use the project Node version and ARM64 Docker context. Download and verify the JAR before running it offline in a disposable container. Keep exports in a private temporary directory. Only the normalized array is eligible to load. Never replay Synthea transactions against the hospital.

```sh
(
set -eu
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
curl -fsSL -o "$work/synthea.jar" \
  https://github.com/synthetichealth/synthea/releases/download/v3.4.0/synthea-with-dependencies.jar
echo "38678aab1e667d26671163824aad60ee5e30fa366f3d59d5ea5765ebb5702432  $work/synthea.jar" | shasum -a 256 -c -
docker --context colima-fhirwatch run --rm -i --platform linux/arm64 \
  --network none --cap-drop ALL --security-opt no-new-privileges \
  --cpus 1 --memory 2g --pids-limit 128 --read-only --tmpfs /tmp:size=512m \
  --user "$(id -u):$(id -g)" --log-driver none -w /tmp \
  eclipse-temurin:17-jre@sha256:7b3f930567d8ba7b2abb76dda6a57a4ee8d626e561358e59913dd10a86284acf \
  sh -ec 'cat > synthea.jar
  java -Xmx1300m -Duser.timezone=UTC -jar synthea.jar \
  -s 20260101 -cs 20260102 -p 100 -r 20260101 -e 20260102 \
  --generate.thread_pool_size=1 --generate.only_alive_patients=true \
  --generate.log_patients.detail=none --exporter.baseDirectory=out \
  --exporter.years_of_history=3 --exporter.use_uuid_filenames=true \
  --exporter.hospital.fhir.export=false --exporter.practitioner.fhir.export=false \
  --exporter.fhir.included_resources=Patient,Condition \
  Massachusetts >/dev/null 2>/dev/null
  sep="["
  for file in out/fhir/*.json; do
    printf "%s" "$sep"
    cat "$file"
    sep=","
  done
  echo "]"' < "$work/synthea.jar" > "$work/bundles.json"
echo "051ddcbe42df8364b93bc353993bef1c334461aef52ab19b6c6d8c35ca15a4cd  $work/bundles.json" | shasum -a 256 -c -
node tools/fixtures/synthea.ts "$work/bundles.json" "$work/synthea.json"
echo "5461876b564ad56e512328f71f6fdf717de158876801804cbd35bd15efabaffc  $work/synthea.json" | shasum -a 256 -c -
cmp "$work/synthea.json" tools/fixtures/synthea.json
)
```
