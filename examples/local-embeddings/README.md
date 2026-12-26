# Run MiniLM alongside Atlas

This optional CPU service supplies embeddings for local Atlas memory writes
and recall. It leaves your extraction provider and its credentials alone.
The [Xenova ONNX model](https://huggingface.co/Xenova/all-MiniLM-L6-v2)
is Apache-2.0. Transformers.js runs its quantized weights with mean pooling
and returns normalized 384-dimensional vectors. As in the
[original model](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2),
each input is truncated at 256 WordPiece tokens. Use short English passages.

## First run

From the repository root with Bun 1.4.4 on a machine you trust, run

```sh
cd examples/local-embeddings
bun install --ignore-scripts --frozen-lockfile
bun run download
bun run start
```

Setup downloads six public files (23.9 MB) from a pinned revision into
the ignored `.private/models` directory. The service checks every size and
SHA-256 again at startup and warms the model before listening. Subsequent
starts use `bun run start` alone. Model loading is offline. If verification
fails, move the affected model directory aside before repeating the download.

## Connect Atlas

In a second terminal at the repository root, set the following variables
for the benchmark or your local Atlas process.

```sh
export THE_ATLAS_EMBEDDING_DISABLED=false
export THE_ATLAS_EMBED_URL=http://127.0.0.1:8789/embed
export THE_ATLAS_EMBEDDING_MODEL=Xenova/all-MiniLM-L6-v2-q8
export THE_ATLAS_RECALL_SEMANTIC_MIN_MILLI=520
bun run bench:hybrid 640 1
```

The benchmark indexes synthetic fixtures and requires the configured
encoder to answer. The 0.52 similarity threshold was tested only with this
model on those fixtures. Changing encoders leaves existing stored vectors
untouched. Semantic comparisons require matching model and dimensions.

## Limits

The service listens on IPv4 loopback. Use `bun run start 8790` to pick
another port and update the URL accordingly. `GET /health` reports readiness.
`POST /embed` accepts the [Atlas inference envelope](../../docs/contract.md)
with up to 24 texts, 20,000 characters each, 131,072 characters total and a
1 MB body. The service returns HTTP 503 when a request would exceed four
concurrent requests or 24 active texts. Atlas bounds its wait independently.

No prompts or vectors are logged or stored by this service. Any local
process can call it. Keep it on a trusted machine without port forwarding
or a public proxy. Atlas still stores vectors in its database and may
send memory content to your separately configured extraction provider.
