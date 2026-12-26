# Compare possible memories locally

The optional reader helps with questions like “What did I use to keep the tent dry?”
when several earlier stories mention a tent. Atlas finds permitted sources first.
The reader scores at most three first-person passages or six earlier assistant
opinion titles. It returns one number per option. Atlas can withhold an uncertain
match or cite a supported association. The agent writes the reply.

This example runs on **Linux with the local Bun server**. It is disabled by default.
It is separate from embeddings, writing memories, JEV, and the language model that
answers the user. It cannot create an opinion, infer a personal fact, expand a
grant or replace ingestion credentials.

## Install the example

Use a trusted checkout and a dedicated OS account. Commands assume Bash at the
repository root. The network steps are dependency installation and the explicit
download of six base files (about 744 MB). Keep the base directory exclusive to
this example. The PyTorch installation needs additional disk space.

```sh
umask 077
r=examples/local-reader
cache="$HOME/.cache/atlas-reader"
mkdir -p "$cache"
uv venv --python 3.13 "$cache/venv"
py="$cache/venv/bin/python"
uv pip install --python "$py" -r "$r/requirements.txt"
bun --no-env-file "$r/download.ts" "$cache/base"
```

The download checks sizes and SHA-256 against [base.json](base.json). Serving
and training use local files, safetensors and a fixed Transformers model class.
Use a CUDA-capable PyTorch installation for GPU acceleration. On a CPU,
choose `--device cpu` for both the trainer and server. Set a thread limit
appropriate to the VM. Leave CPU time for the Atlas process. For example,
on a machine with four physical cores, try these settings in the shell
that starts the reader.

```sh
export OMP_NUM_THREADS=3 MKL_NUM_THREADS=3 OPENBLAS_NUM_THREADS=1
export OMP_WAIT_POLICY=PASSIVE TOKENIZERS_PARALLELISM=false
```

Use `lscpu -e=cpu,core,socket` on Linux to check which logical CPUs share
a core. CPU training can take hours. Measure lookup latency under the
intended load before enabling the service.

## Build a private adapter

Use an empty output path. You can omit this step if you already have a trusted
adapter from this recipe. Keep the weights in a private directory outside Git.

```sh
set -o pipefail
weights="$cache/atlas-reader.safetensors"
bun --no-env-file "$r/training/build.ts"
bun --no-env-file "$r/training/build.ts" --emit |
  "$py" -I -B "$r/train.py" --base "$cache/base" --output "$weights" --device cuda
```

The build emits only synthetic questions and alternatives from this folder.
It has no database input. The trainer checks the complete byte stream against
SHA-256 `74296abe4b6c7c1a36debf6d3a9f9195d27bfe83eef0e83489f0f1b19e25dafe`.
It reserves groups before training and adjusts 296,450 parameters over three
epochs. These are rank-eight updates to the attention query and value projections
and the question-answering head. The loss considers an answer span, a no-answer
option and the difference between supported and unrelated sources.

Two local training runs produced identical values for all 50 tensors. The
adapter for this run occupies about 1.2 MB. Hardware, kernels, and metadata
ordering can affect scores or the output file digest. On this run the correct
candidate ranked first on 804 of 887 reserved questions before training and
875 afterward. Those questions were used to choose the recipe. The score
does not test withholding, retrieval from a large database, or answers written
by a host. See the [agent evaluation](../../docs/companion-evaluation.md).

## Run and measure

The CPU worker precomputes the model’s relative position projections after
merging the adapter. The extra 36 MiB of buffers hold only model data.
The centered window starts at two rows per token in the longest pair,
with a minimum of 32 rows. On the first call for each batch shape and
thread count, the worker checks CPU rounding using frozen model data.
If the products differ, it tries wider windows up to the full table.
It caches only the selected size for each shape and thread count.

This optional offline check compares logits and rounded margins against
the original model using synthetic inputs at all six batch sizes. It
covers padded widths of 15, 16, 17 and 57 tokens, every allowed distance
window and the 240-token limit.

```sh
"$py" -I -B "$r/check_cpu.py" --base "$cache/base" --weights "$weights"
```

Choose an absolute socket path at most 103 bytes long, outside symlinked
directories. The parent must be private and owned by your user. Run this
under the same OS account as the Atlas service. Use a fresh path for each
independent service.

```sh
sock="$cache/reader.sock"
"$py" -I -B "$r/serve.py" --base "$cache/base" --weights "$weights" \
  --socket "$sock" --device cuda
```

In a second shell, after warmup, run a synthetic comparison before enabling
any real memories. These commands use isolated stores and explicit decisions.
The socket is only contacted when its path is specified.

```sh
r=examples/local-reader
sock="$HOME/.cache/atlas-reader/reader.sock"
bun --no-env-file "$r/measure.ts" off stories passages trios
bun --no-env-file "$r/measure.ts" "$sock" stories passages trios
bun --no-env-file "$r/measure.ts" "$sock" stories --withdrawals
bun --no-env-file "$r/measure.ts" "$sock" proposals
bun --no-env-file "$r/measure.ts" "$sock" alternatives
```

Compare the same command with `off` in place of the path. `--wait-ms=50` is
the default. If CPU comparisons exceed that budget, repeat the synthetic
measurement with `--wait-ms=500` before choosing a deadline.
For `stories`, `before_turn` times the complete TypeScript client call for
each story question, including the first call. It includes the in-process
MCP round trip and optional reader or embedding waits. It excludes capture,
withdrawal probes, network transit to a deployed Atlas service and reply
generation. Per-size reader timings cover the comparison alone and include
the extra calls for withdrawal probes. The report gives separate comparison
and unavailable counts for original questions and probes when both run.
It exits unsuccessfully if no original question received a comparison
or any attempted comparison was unavailable. Keep the report, check
`reader.complete` and resolve timeouts before comparing results. A missing
score or one outside the accepted range also counts as unavailable.
Check the `reader` entry in each `per_story` row to identify affected
stories. Each row separates the original questions from withdrawal probes.
A story can have zero attempts when no comparison was appropriate.
Keep reruns separate from the original measurement.

Add `--hybrid` to a story run to test the combination with a configured
[embedding service](../local-embeddings/README.md#connect-atlas). That option
sends synthetic indexing and lookup text to the explicit endpoint. A
missing vector, unexpected model or change of vector length stops the run.
`embeddings.available` includes cache hits. `embeddings.not_requested`
counts deliberate skips. Without the flag there are no embedding requests,
even with the environment variables set.

## Enable for one agent

Only do this if the operator and the person using the agent agree to process
the current question and candidate memories in this local process. Even options
that lose can include private material. Every process running as this OS user
is part of the trust boundary. Use separate services and OS accounts for
different trust domains.

```sh
export THE_ATLAS_READER_SOCKET="$sock"
export THE_ATLAS_READER_AGENTS='ws_replace_with_workspace_id/wren'
export THE_ATLAS_READER_WAIT_MS=50
bun run start
```

Use a comma-separated list of exact `workspace_id/agent_id` pairs. The
[companion setup](../../docs/companion.md) still applies, including verified
speaker mapping for MCP, explicit grants and detail opt-in. Use no bearer
tokens in these variables. Remove the three settings and restart Atlas to
disable comparisons. Stop the reader with Ctrl-C. It removes its own socket
on orderly shutdown.

On an eligible read, Atlas rechecks authorization and the current source
set before the socket write, after the comparison and at delivery. A second
projection can use a decision only on the same ordered choices. A changed
read can fail closed. The transport sends bounded JSON with just `kind`,
`query` and `texts`. It accepts an array of finite margins. A margin measures
how strongly the model preferred its best short span to no answer. It is
not a calibrated probability.

A busy, missing, malformed or late comparison preserves ordinary recall.
The operator can choose 1–500 ms. Slow comparisons may finish locally even
after Atlas stops waiting. The example serializes inference and rejects
a tokenized pair longer than 240 tokens. The client allows at most two
concurrent comparisons. `retrieval.reader_status` is `scored` or `unavailable`
only when attempted, alongside `reader_ms`. The service does not log requests.
Inspect the end-to-end results as well as those timings. Related stories can
still be confused, and even a strongly negative score can suppress a good clue.

## Attribution

The base is [deepset’s DeBERTa v3 base SQuAD2 model](https://huggingface.co/deepset/deberta-v3-base-squad2/tree/eea39c60cc305c2e4a9504f5ff117294bebb42db),
published by deepset under [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/).
Atlas applies the low-rank and head changes described above to the pinned
revision. The base and learned weights are separate from the Apache-2.0 source
code. Retain this attribution, the source and license links, and the description
of modifications when sharing derived weights. No endorsement is implied.
