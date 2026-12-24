# English reply guidance

The [reader](../../src/companion-semantic.ts) suggests a way to respond to an
ordinary companion turn. It can stay silent. It reads the current message,
does no I/O and retains neither text nor features. A suggestion cannot create
a memory, add an observation about someone, grant permission, change an opinion
or claim that a storage operation happened.

The word model runs locally by default when companion cues are enabled.
`THE_ATLAS_COMPANION_LOCAL_STYLE=false` disables it as a standalone fallback.
With `THE_ATLAS_COMPANION_SEMANTIC_STYLE=true` the server can also combine
the word model with an existing query vector. Only the exact
`Xenova/all-MiniLM-L6-v2-q8` encoder qualifies. An absent, different or late
encoder leaves the standalone setting in effect. Set both flags to `false`
to use rules alone. A recognized direct cue, explicit host preference,
contextual expansion, sensitive lookup or verified opening takes precedence.

## Reproduce the measurements

Start the [pinned local encoder](../../examples/local-embeddings/README.md)
at its default port on a trusted machine. From the Atlas root with Bun 1.4.4 run

```sh
bun --no-env-file scripts/companion-style-model/train.ts --check
bun --no-env-file scripts/companion-style-model/measure.ts
bun test tests/companion-semantic.test.ts tests/companion-style-transfer.test.ts
THE_ATLAS_COMPANION_LOCAL_STYLE=false bun --no-env-file scripts/companion-dialogue-challenge.ts
bun --no-env-file scripts/companion-dialogue-challenge.ts
THE_ATLAS_EMBED_URL=http://127.0.0.1:8789/embed \
THE_ATLAS_EMBEDDING_MODEL=Xenova/all-MiniLM-L6-v2-q8 \
THE_ATLAS_EMBEDDING_DISABLED=false THE_ATLAS_COMPANION_SEMANTIC_STYLE=true \
  bun --no-env-file scripts/companion-dialogue-challenge.ts --hybrid
```

The first command reconstructs both models in memory. A mismatch with the
[checked-in output](../../src/companion-style-weights.ts) fails the command.
The first two commands send only checksum-verified synthetic rows to
`http://127.0.0.1:8789/embed` and reject redirects. The offline tests and
first two challenge runs need no encoder. The last challenge sends its
synthetic queries to the configured encoder. The
[manifest](../../examples/local-embeddings/model.ts) pins the six assets
at revision `751bff37182d3f1213fa05d7196b954e230abad9`. CPU kernels and batch
composition can affect quantization. Inspect differences before accepting a
new fit. For a deliberate refit, `train.ts --emit` prints TypeScript. Redirect
it to a separate file for review because the trainer imports the existing file.

## Data and fitting procedure

Each public training row has an authored label, a tab and an invented English
message. A literal `\n` encodes a line break. Each hash covers the whole file
with LF endings. The [trainer](train.ts) pins the inputs and row order.
There are 9,019 distinct training examples including 2,454 task controls.

| File | Training rows | Task rows |
|---|---:|---:|
| `synthetic.tsv` | 1,258 | 400 |
| `register.tsv` | 1,045 | 330 |
| `scenes.tsv` | 1,579 | 490 |
| `notes.tsv` | 687 | 170 |
| `hospitality.tsv` | 714 | 179 |
| `bolster.tsv` | 898 | 200 |
| `horizon.tsv` | 849 | 200 |
| `shifts.tsv` | 855 | 200 |
| `passing.tsv` | 1,134 | 285 |

The word model uses 4,369 tokens seen in at least two examples and 8,437
adjacent token pairs seen in at least three. Pairs include a marker for the
start of the turn. Each distinct feature counts once per turn. Weight each
by `(1 + ln((9019 + 1)/(document_frequency + 1)))^1.62` and multiply the
pair weights by 0.65. Divide by the larger of the resulting vector norm
and `sqrt(3200)`, so one familiar word has limited influence on an unfamiliar
sentence. Add 40 binary form indicators scaled by 0.045 and an intercept
of 0.25, giving 12,847 inputs. The optional second
model takes 384 unit-vector coordinates, the same 40 indicators scaled by
0.25 and an intercept of 0.25. Embed in file order in batches of 12.

Both are multinomial logistic regressions with 20 labels. A deterministic
shuffle starts at seed 227. The step size at epoch `e` out of `E` is
`step / (1 + 4(e/E)^2)`. At each epoch multiply weights by
`exp(-step_size × penalty)` before the per-example softmax updates.

| Inputs | Epochs | Initial step | Penalty |
|---|---:|---:|---:|
| Words, pairs and form | 48 | 0.65 | 0.007 |
| Embeddings and form | 18 | 0.45 | 0.15 |

For the word model, average the coefficients from the last 12 epochs.
For each label store the maximum absolute coefficient divided by 127 as a
scale rounded to nine decimal places. Divide each coefficient by the unrounded
scale, round with `Math.round` and store the signed bytes as base64.
The reproduced TypeScript SHA-256 on the test CPU was
`9a65279d841faca5c93a9c8a1770d6ff8b6b4edbb2d0fef587d7cdb7642ab763`.

## Decision and limits

Both paths exclude automatic notices, quotations, incomplete speaker
attribution and inputs over 480 UTF-16 code units. The embedded query must
match the turn exactly. Coordinates must be finite and the squared norm must
be within 0.001 of one. Compare the best social logit against both the task
logit and the next social logit. These are empirical margins.

| Path | Score | Minimum over task | Minimum over runner-up |
|---|---|---:|---:|
| Local | Word logit | 1.75 | 1.35 |
| Combined | 40% word + 60% embedding logit | 1.45 | 0.9 |
| Either path for the four subjects below | Same score as that path | 0.5 | 0.5 |

Additional language checks suppress uncertain readings or narrow a response
to listening. Task means abstain. Boundary, goodbye, anger, opinion and
finitude map to `respect_boundary`, `let_go`, `steady`, `independent_view` and
`reflect`. A reflection on human mortality, the assistant ending, a possible
last conversation or ordinary change has a separate `reflection_subject`.
The four labels are `mortality`, `companion`, `farewell` and `change`.
An actual goodbye still takes precedence. A tentative subject can select
guidance on this turn. It cannot establish a feeling in the history.
Other social labels keep their names.

Sampling every eleventh training row in each file gives 824 timing probes.
One run found 392 local and 376 combined suggestions and rejected 12,214
modified inputs, including malformed vectors, wrong models, quoted turns,
pasted roles and tool output. On 122 disjoint `quiet-controls.tsv` examples,
the rules left 113 in task mode. Neither scorer added a social suggestion
to those 113 when tested directly. Timing covers the projection on existing
inputs, excluding embedding, retrieval, transport and reply generation.

| 82,400 warm calls on a busy CPU | p50 | p95 | p99 |
|---|---:|---:|---:|
| Local | 106 µs | 243 µs | 359 µs |
| Combined | 136 µs | 280 µs | 399 µs |

The [dialogue challenge](../companion-dialogue-challenge.ts) checks the
selected response and token budget through the actual recall path. One run
after tuning gave the following counts. These are development results.
67 of the 72 history prompts, two voices prompts and two harbor greetings
overlap with training after normalization. The other seven sets have no
such matches. Other dialogue and transfer suites contributed training
examples. These scores measure response choices on synthetic English.
They do not establish that a person felt understood.

| Set | Rules | Local | Combined |
|---|---:|---:|---:|
| With history, 72 | 72 | 72 | 72 |
| New speaker, 217 | 130 | 175 | 178 |
| Paired, 286 | 144 | 194 | 206 |
| Informal messages, 576 | 245 | 401 | 422 |
| Everyday tasks, 420 | 419 | 419 | 419 |
| Voices, 460 | 166 | 292 | 302 |
| Practical requests, 400 | 400 | 400 | 400 |
| Field, 256 | 90 | 152 | 166 |
| Kindness, 160 | 109 | 129 | 132 |
| Harbor, 330 | 139 | 187 | 190 |

Before inspecting voices and practical requests, we froze the previous and revised
models, including their response rules. Excluding the two overlapping
prompts, the local model improved from 220 to 257 correct choices out of
458, and the combined model from 279 to 294. Rules alone got 161. Each
approach kept 118 of 122 routine prompts in that set and 390 of the 400
practical requests in task mode. We subsequently reviewed misses and
retained those sets as regression checks.

The next comparison added greetings and appreciation to the classifier.
On the first run with the unseen harbor set we excluded the two overlapping
greetings. The local path rose from 40 to 72 intended responses out of 218
social prompts. With embeddings it rose from 45 to 83. The local model
kept 107 of 110 ordinary tasks free of social prompts, down from 108.
The combined path held at 108. After inspection, a change to speaker
attribution restored task mode on the email and dubbing exercises. The
development totals above include the two overlapping greetings.

### Endings, change and mortality

The [reflection evaluation](../companion-reflection-eval.ts) also asks
*which* subject the person means. An actual goodbye and an everyday task
get separate scores. A correct general response to a reflective message
earns credit only if it identifies the intended subject. The figures here
exclude five prompts shared with training after normalization.

| Development set | Questions | Rules | Local | Combined |
|---|---:|---:|---:|---:|
| Outro | 160 | 49 | 133 | 138 |
| Crossing | 298 | 82 | 227 | 241 |
| Shift | 357 | 162 | 256 | 269 |
| Seasons | 420 | 145 | 273 | 289 |
| Just the 96 subject questions in Outro | 96 | 3 | 75 | 80 |
| Just the 179 subject questions in Crossing | 179 | 1 | 126 | 140 |
| Just the 180 subject questions in Shift | 180 | 4 | 86 | 99 |
| Just the 245 subject questions in Seasons | 245 | 4 | 123 | 137 |

The first comparison on Shift used two frozen versions before reviewing
those prompts. Adding 855 training examples and revising the checks
raised local subject recognition from 45 to 57 of 180 and combined from
68 to 74. Across all 357 prompts the local path went from 208 to 221
and combined from 231 to 238. Later changes for practical requests account
for the extra five correct responses in the previous version of each total.

Before opening Seasons we compared 171 word model configurations using
known examples, added 1,134 invented messages and revised the checks on
reflections about change. We kept one prior version and one revised version
fixed for the first comparison on 420 new prompts. These are separate from
the long memory story of the same name. The local score rose from 248 to
273 and combined from 268 to 289. On the 245 subject questions alone,
local recognition rose from 98 to 123 and combined from 117 to 137. Both
models still missed many indirect reflections. These counts precede later
checks for past events and tears of laughter.

Irony, ambiguous referents, multilingual dialogue, and indirect or mixed
requests still produce errors. Hosts can supply a closed response style on
each turn. Only the attributed communication itself can supply evidence.
