# Local measurements

## Companion on a Linux VM on 2026-12-25

The [CPU study](companion-evaluation.md#a-linux-vm-with-cpu-inference)
used eight virtual CPUs on a shared Linux machine with Bun 1.4.4.
On 1,705 synthetic questions, median lookup time was 22.77 ms for
word search and 109.13 ms with the optional CPU reader. The reader
raised exact positive answers from 570 to 791 of 1,168. Both modes
answered only 82 of 209 multi-source questions completely.

The [support checks](companion-evaluation.md#withdrawal-and-follow-up-controls)
at `31010a4` matched 156/156 reads. The project benchmark matched
336/336. The two-speaker comparison matched 160/160, and the mixed
incident and opinion benchmark matched 357/360 with no substitutions.
The preference benchmark checked 40 histories with 6,030 sources,
360 ordinary checks and 120 protected reads. There were no stale,
missing or misattributed selections or protected disclosures in that run.
These benchmarks used authored evidence decisions.

## Companion alpha on the local machine on 2026-12-24

The [service benchmark](../scripts/companion-service-bench.ts) ran on Linux
with Bun 1.4.4, SQLite 3.53.4 in WAL mode and a local Btrfs volume. It used
10,093 memories, including 10,000 distractors and 84 days of simulated
relationship history. Thirteen questions covered facts, past state,
preferences, different speakers, care, mortality and boundaries. The worker
and optional model services were off. The client timed local MCP calls.

| Warm requests in flight | Calls | Median ms | p95 ms | p99 ms |
|---|---:|---:|---:|---:|
| 1 | 390 | 15.09 | 27.64 | 34.41 |
| 4 | 390 | 45.55 | 79.81 | 89.95 |

Startup took 217 ms to reach health readiness. The first fact took another
103 ms. After a forced restart, all 13 answers matched the original context.
The run verified 808 MCP packets and 39 REST packets in total. Reproduce on a
local disk by choosing a disk-backed temporary directory.

```sh
TMPDIR="$HOME/.cache" bun --no-env-file scripts/companion-service-bench.ts 10000 30 4
```

A separate [17-story test](companion-evaluation.md#what-the-whole-lookup-costs)
used in-process MCP and small databases. On the final check the default search
returned exactly the requested sources on 555 of 1,168 positive questions. The
optional local reader reached 780, and withheld all sources on 441 of 455
negative questions. Across all 1,705 questions, the reader completed 907
comparisons within the 120 ms limit. These runs used synthetic conversations
and explicit evidence decisions. They exclude production extraction, external
network travel and the host's time to compose a reply.

The same checkout passed type checking, 2,066 Bun tests across 380 files,
eight end-to-end checks, the Python provisioning test, the browser test with
system Chromium and a Cloudflare dry run. No production deployment was made.

## Bootstrap measurements from November 2026

Measured 2026-11-06T22:02:53.176Z on Bun 1.4.4, SQLite 3.53.4, Linux/WSL2, 16 logical CPUs (AMD Ryzen 7 3700X 8-Core Processor).

Generated deterministic assertions, real HTTP + on-disk SQLite WAL synchronous FULL, one server + one serial worker. Payload bodies contain padding; 1-4 explicit facts/source. Each query searches one authorized space. RSS sampled /proc at 10ms. Warm retrieval follows complete ingestion. No model, vector or quality/cost/parity claim. These are local measurements, not load guarantees.

| Workload | Sources / spaces / facts | Payload bytes | Concurrency | Receipts/s | Completed jobs/s | Retrieval p50 / p95 ms | Peak server RSS MiB |
|---|---:|---:|---:|---:|---:|---:|---:|
| small | 120 / 3 / 300 | 61,440 | 4 | 92.19 | 88.04 | 9.492 / 18.983 | 60.18 |
| varied_multi_space | 600 / 12 / 1500 | 7,475,200 | 24 | 128.99 | 98.26 | 85.714 / 97.189 | 75.38 |
| larger_hot_space | 1200 / 4 / 3000 | 5,529,600 | 32 | 134.84 | 93.51 | 657.243 / 836.969 | 89.09 |

These are one-run warm, generated HTTP workloads on one development host, not published capacity guarantees. Request latency includes queueing under the stated concurrency; single-request service time was not separately measured. Job rate covers the whole ingest-to-completion interval, not just the worker kernel. Payload padding varies request/storage sizes; facts are supplied, not extracted from that padding.

### What the bootstrap evidence supports

- Actual counts reconcile across all requested sources, facts/supports and completed jobs. Separate tests establish authorization/time/deletion behavior; throughput alone does not.
- SQLite WAL is useful for the small, dependency-light local bootstrap, but scan-based concurrent retrieval is already a bottleneck. The largest case has a p95 of 836.969 ms and a p99 of 1167.15 ms. No enterprise/low-latency/high-concurrency data-plane claim is warranted.
- The next justified experiment is indexed candidate selection and batched provenance reads, with single-request/concurrent profiling. These measurements do not prove a Rust rewrite or a PostgreSQL/cloud migration necessary or sufficient.

### Engine and long-reader evidence

The inherited Bun 1.2.21 engine was actually SQLite 3.50.4. SQLite documents a rare WAL-reset corruption race in that range (https://sqlite.org/wal.html#walreset). Before release, a project-local Bun 1.4.4 official binary was checksum-verified and read back as SQLite 3.53.4; other projects and the host runtime were not changed. This table is the rerun on that patched engine, not the superseded earlier baseline. Restart tests do not prove an engine free of known corruption bugs.

reports/storage.json contains actual engine/PRAGMA and long-reader measurements: WAL, synchronous=2/FULL, secure_delete=1, busy_timeout=5000. With another read transaction open, API forget completed logical repair in 5.157 ms and a nonblocking checkpoint reported busy; after the reader closed it truncated successfully and integrity_check returned ok. Previously opened snapshots, provider copies and backups are not remotely erased. This is logical erasure, not forensic deletion.

### Reproduce the bootstrap run

`bun run bench` uses real HTTP and temporary on-disk SQLite files, 1–4 explicit facts per source, selected authorized spaces, source/job count checks, budget checks and /proc RSS sampling. It deletes private fixtures and writes reports/benchmark.json. `bun scripts/storage-probe.ts` exercises engine settings and long-reader checkpoint behavior. Linux RSS sampling is not portable to other OSes. No quality, model-cost, vector-index, cold-cache, large-graph, multi-node, sustained mixed read/write, retention or backup-load coverage is implied. These are not Zep/Graphiti parity measurements.

Raw results: [benchmark](../reports/benchmark.json), [storage](../reports/storage.json), [disk E2E](../reports/e2e.json), [provider](../reports/provider.json), [UI](../reports/ui.json). Screenshots contain only disclosed synthetic test data. Re-run on a target deployment rather than treating host measurements as portable guarantees.
