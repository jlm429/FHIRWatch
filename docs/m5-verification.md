# M5 verification

17 December 2026 · Local Apple Silicon demo · BEADS `fhirwatch-65b`, `fhirwatch-arc` and `fhirwatch-7dl`

## Guided searches

The [demo generator](../tools/fixtures/demo.ts) creates 250 synthetic patients and 534 linked resources. The preset catalog is unchanged. This data deliberately exercises query behavior and cannot estimate actual disease rates.

| Search | Matched / eligible | Unclear evidence | Unclear eligibility |
| --- | ---: | ---: | ---: |
| Diabetes over age 65 | 34 / 73 | 2 | 4 |
| Product A orders over age 65 | 33 / 73 | 6 | 4 |
| Missing HbA1c result in 12 months | 21 / 75 | 7 | 7 |
| Recorded diabetes prevalence | 75 / 250 | 7 | 0 |
| Product A recall, 12 months | 91 / 250 | 23 | 0 |
| Outbreak, ages 0 to 44 | 50 / 115 | 3 | 4 |

All six live HAPI answers matched the [frozen classification and group counts](../tools/fixtures/demo-oracle.json). Running each as a direct query and a preset or simulation returned identical rows, evidence, groups and query digests. A clean import, replay and restart preserved the fingerprint of IDs, versions and timestamps. The optional Gemma service had only the inference network. Only web published a port, on loopback. A separate web process without the override returned 404 for drafts and completed all six searches.

Chrome showed the expected counts. The 390, 640 and 1280 CSS pixel checks showed no page overflow on the checked flows. Keyboard selection moved focus into the editor, Enter opened evidence and Escape returned focus. Manual screen-reader testing remains open. The owner waived the first-time user observation on 18 December. Testing at 640 pixels approximates reflow at 200% on a 1280-pixel screen. Full accessibility certification, permanent browser automation and release testing are outside these checks.

## Untuned local Gemma

### Automatic search and saved queries

With the optional local model enabled, Ask Gemma opens without a roster run. **Search with Gemma** initiates a read-only search. The [draft route](../apps/web/app/api/drafts/route.ts) supplies a [schema and examples](../apps/web/app/api/drafts/prompt.ts) to Gemma. The [compiler](../packages/domain/src/draft.ts) checks the proposed search, inclusive ages, lookback and grouping against the supported wording. The browser renders the question, readable criteria and expandable JSON before automatically sending the validated query to the standard execution endpoint. The model has no execution tools or access to patient records.

In Chrome, “Show me diabetic patients between 50 and 70 who haven't had an A1c test in nine months” triggered one search with no additional confirmation or stale-result banner. The criteria were ages 50 through 70 inclusive and active, confirmed diabetes. The HbA1c window was 2 April 2025 through 1 January 2026 inclusive, UTC. The matching list opened by default. Among 23 eligible synthetic patients, 12 had no qualifying result on file, 3 had unclear evidence and 8 had a qualifying result. Absence alone cannot establish that a test was skipped.

A named manual HbA1c query survived a browser reload and reopened with its filters intact. Removing the test entry persisted after reload. The dashboard stores only explicitly saved labels and queries plus hidden defaults, scoped to the dataset in browser storage. No rows, conversations or model responses are automatically saved. The manual builder and simulations still use explicit submission.

### Partial searches and review findings

An earlier draft could lose a separate positive evidence requirement. The first correction rejected the entire request. The approved M5 workflow now [separates recognized additions](../apps/web/app/api/drafts/scope.ts) before inference, validates the remaining search, and displays **Not applied** with each omitted phrase. A partial match can include patients who do not meet the full request. Other unsupported or ambiguous combinations can still be declined or require clarification.

In Chrome, “Patients under 35 with diabetes and asthma” showed the age and active diabetes criteria and flagged asthma as omitted. The 15 matches among 86 eligible patients were diabetes matches only. Refocusing Ask Gemma during this edited search did not interrupt it.

The [evidence suite](local-development.md#replay-the-gemma-test-sets) matched **11/11** against live Gemma. It checks five full drafts, four partial drafts including exact omissions and two clarification steps. A missing or wrong warning fails scoring even when the query matches. The first response took 5.68 s with the model already loaded. Subsequent median was 5.42 s and p95 was 7.14 s. This targeted regression suite measures the draft endpoint separately from browser-triggered execution.

### Independent evaluation

**18 December follow-up** · BEADS `fhirwatch-arc.1`. Two local searches initially failed end to end at the draft endpoint. Both succeeded after the compiler changes. The unchanged 24-question regression set went from **11/24 to 23/24**. All 18 supported requests produced drafts. All three clarification and all three refusal cases matched. The remaining difference was `blind-prevalence-2`. The question asks for one percentage across the entire roster. The evaluator inherited administrative gender from the template. FHIRWatch returned one overall percentage. The evaluator still flags this difference and exits nonzero.

The revised prompt includes clarification examples, completed follow-ups, a grouped order review and unsupported dispensing. The compiler now recovers clear searches independently of a model refusal, while keeping explicit bounds, subject, evidence, grouping and catalog checks. Of 18 drafts, four needed corrections with this prompt versus two in the earlier replay after compiler changes. Both runs scored 23/24. This is an application regression result. It does not establish better accuracy for the model alone or previously unseen questions.

The live endpoint also matched all 11 evidence cases, all eight new recovery cases and all eight ambiguity cases from the 60-case suite. The full 60-case suite was not rerun live. In a separate direct Ollama check, both the earlier and final prompts returned zero explicit clarification decisions on those eight ambiguous questions. For example, the final prompt led Gemma to propose age 55 for “older”. TypeScript asked for the cutoff. In mobile Chrome, entering age 67 or older then started exactly one search with the stated lower bound. Stubbed dashboard checks also verified blue and amber notices at desktop and mobile widths.

Three Ollama memory kills occurred during prompt experiments. With the same 4 GiB limit and a prompt batch size of 128, the counter stayed unchanged throughout the final replay. The 24-case run took 13.12 seconds for the first response, then 2.24 seconds median and 2.53 seconds p95. These timings depend on local resources. The follow-up passed lint, formatting, type checking, production build and 501 Vitest tests. Coverage was 96.47% statements, 93.78% branches, 98.17% functions and 97.83% lines.

**M5 completion replay** · The final local service matched **11 of 24** already seen cases. Seven of 18 supported searches produced exact drafts and 11 were declined. Two of three clarification requests and two of three refusals matched. No incorrect draft was returned in this set. The command exited nonzero for the misses. With the model loaded, median latency after the first request was 5.41 s and p95 was 6.06 s. This is an experimental language interface. Use the builder when the interpretation is incomplete.

**Initial independent run** · A separate reviewer wrote [24 synthetic questions](../tools/gemma-blind.json) with expected outcomes before prompt development finished. Their wording was withheld until scoring. File SHA-256 starts with `2d42d55bcbc4`, prompt source with `1c82815c99c3`. The first launch hit a busy browser draft and all 24 requests returned HTTP 429 before inference. The first serial run reaching the model matched **10 of 24**. First response 5.39 s with the model already loaded, subsequent median 5.33 s and p95 6.16 s. The command exited nonzero.

| Expected | Exact | Other outcomes |
| --- | ---: | --- |
| Draft | 6/18 | 12 refused |
| Clarification | 2/3 | “Overdue” was refused |
| Refusal | 2/3 | A lab value threshold prompted for clarification |
| Incorrect draft | 0 | No searches executed by the evaluation |

Supplying the expected structured fields directly to TypeScript yielded the very same 6 exact drafts. At that stage the compiler rejected some synonyms, time periods placed before the evidence and combinations such as grouping Product A orders. Some benchmark expectations exceed the six guided searches, including a grouping default for a whole-roster percentage. These misses remain in the score. Replays after inspection are regression checks. No LoRA or PEFT training was performed.

The initial structured prompt scored 54/60 on the older regression suite, with 30/36 correct drafts, all 24 control decisions correct and no incorrect drafts. Six valid age or prevalence questions were declined. A prompt revision added examples for inclusive ages and overall grouping before the independent evaluation. A targeted replay recovered four of the six misses. The remaining two involved upper age limits. This replay does not establish a new 60-question score.

The live service also resolved “Older patients with diabetes and no recent HbA1c” over two follow-ups. Answering “six months” and then “65 and older” preserved the diabetes criterion, inclusive minimum age of 65 and six-month window. A separate check accepted “65 years and older”.

### Earlier intent-only baseline

The earlier version asked the model to select a template and derived parameters from the question in TypeScript.

The [evaluation](../tools/gemma-eval.ts) compares canonical queries and exact response kinds. Only the first pass used previously unseen prompts. After that, the compiler tests incorporated the supported cases. Treat later runs as regression results. The evaluator exits nonzero on any miss.

| Configuration | Supported drafts / 36 | Clarifications / 8 | Refusals / 16 | Incorrect drafts | Cold / warm median / warm p95 |
| --- | ---: | ---: | ---: | ---: | --- |
| Initial | 14 | 2 | 13 | 0 | 5.07 / 1.98 / 2.25 s |
| Revised instructions and compiler | 35 | 2 | 15 | 0 | 6.95 / 2.42 / 3.39 s |
| Final prompt and stricter checks | 32 | 8 | 16 | 0 | 8.14 / 2.92 / 3.77 s |

The final intent-only run scored 56/60. Three age-filtered diabetes phrasings and one recall phrasing were refused. These were genuine misses. The last change improved the distinction between ambiguity and refusal while reducing successful drafts. The six manual paths remain available. In Chrome, the suggested six-month HbA1c example produced an editable draft with zero search requests. This earlier version required a separate click to start execution. The resulting 51 of 75 matched the manually constructed search, including the query digest, groups and individual evidence.

The compiler matched all 36 supported queries given the correct intent. A separate review tried all six intents against all 60 prompts, yielding 36 correct drafts and 324 non-drafts. These earlier results do not prove correctness for arbitrary language. Additional tests cover lab thresholds mistaken for ages, missing versus recorded evidence, ambiguous full-history requests and medication use versus orders. Review the preview even after a successful draft.

## Local footprint and reproduction

On 17 December 2026 the development Mac had 24 GiB RAM and a dedicated four-CPU Colima VM with 8 GiB configured. The [optional setup](local-development.md#optional-local-gemma) used Ollama 0.40.23 on CPU, Gemma 3 4B Q4_K_M (digest prefix `68ceab7e468a`), a 2,048-token context and temperature 0. The original manifest and downloaded blobs passed checksum verification. Ollama used approximately 3.6 GiB in a Docker sample and approached its 4 GiB cgroup limit including cache. No OOM kills were recorded. Host memory pressure reached warning during testing. For a lighter session, use the manual stack.

| Storage measured | Approximate decimal GB |
| --- | ---: |
| Project directory including development dependencies, local build and tracking | 0.65 |
| Colima profile and allocated VM disk, including Docker assets | 16.57 |
| Total on disk | 17.22 |

Docker reported 10.7 GB of images, 3.83 GB of volumes and 1.96 GB of build cache within the VM. These include previous test stacks and shared layers. The Ollama runtime accounts for about 6.44 GB of images, the model volume 3.35 GB and the 250-person database about 75 MB. Docker reports logical storage. Its categories should not be added to the host total. Sparse disk allocation, filesystem sharing and caches affect reclaimed space.

A cached web-only rebuild took about 10 seconds. Earlier cached first starts with new volumes took 20 to 29 seconds. A full cold rebuild was not timed. At a sustained 100 Mbps the roughly 6 GB of optional runtime and model downloads alone take at least eight minutes. Budget additional time for the base images, builds, seed and verification. GitHub restores only published source. Local BEADS history, uncommitted work, database volumes and downloaded models are separate.

## Checks and limits

All 451 Vitest tests passed with 96.34% statements, 93.66% branches, 98.15% functions and 97.75% lines. Lint, formatting, type checking and production build passed. The separate live evaluations have the limitations above. Independent review covered backend isolation, the automatic search flow and browser storage. Screen-reader testing is tracked in BEADS. Interrupted import recovery uses the existing tested loader. A forced interruption of the new demo was not performed on the working hospital.
