# The Atlas

**One hosted memory for your apps and agents.** Record a message, see what Atlas
learned from it, and follow a claim back to its sources. Corrections and
withdrawals apply across the connected workspace.

[Open Atlas](https://atlas.creator.gg/connect) · [Explore your graph](https://atlas.creator.gg/brain) · [Connect ChatGPT or Claude](docs/hosted.md)

## Start with a notebook

1. Sign in with Creator Labs. Enable a notebook and choose who can read the memories it creates.
2. Save a message in your own words. Check the processing status and inspect the graph.
3. In ChatGPT or Claude, add the custom MCP server below using OAuth.
   Select an agent and the spaces that app may read. Ask the app to look up a fact and cite it.

```text
https://atlas.creator.gg/mcp
```

The apps can search and fetch current claims. They cannot import chats or write
through these tools. Review or disconnect an app in [Connections](https://atlas.creator.gg/connect#apps-title).
Access depends on the app’s plan and workspace policy. [Setup and troubleshooting](docs/hosted.md).

The [Cloudflare deployment](docs/cloudflare.md) runs ingestion, retrieval and background
processing against one SQLite-backed Durable Object. Atlas uses direct JEV admission and a
dedicated OpenAI API project for Luna. The hosted workspace needs no local memory server.
Bun, SQLite test stores and development fixtures are for contributors. The source is
Apache-2.0 and the core is a bounded alpha. See [capabilities](docs/capabilities.md)
and [the rename notes](docs/rename.md).

## Connect your agents

Start with [the connector guide](docs/connectors.md). Each host has its own credential, a private
outbox and explicit grants in the same Atlas workspace. Only an authorized owner message can
contribute shared knowledge through a connector. Review sources in `/brain`, then correct or
withdraw them in a private terminal. You can pause capture and recall for a session or project.

```sh
bun install --frozen-lockfile
bun run test:connect
bun run connect help
```

The first test uses an empty home and a temporary loopback service. It activates no live plugins.
To take only the adapters to another machine, use the [offline client kit](docs/client-kit.md).
Run `bun run pack:clients /private/path/atlas-connect.tar.gz` from a reviewed Git checkout.
The command exports the current commit and reports the SHA-256. It refuses to overwrite a file.
See the [host matrix](docs/connectors.md#choose-a-host), [protocol](docs/connect-protocol.md),
[verification results](docs/connector-evidence.md), [release notes](CHANGELOG.md) and
[rollback guide](docs/connector-recovery.md).

## What the service remembers

[Companion hosts](docs/companion.md) can request source-linked facts, conversational
cues and opinions. The [evaluation notes](docs/companion-evaluation.md) cover where
recall still misses. The [developer guide](docs/quickstart.md) describes the isolated
source and project API examples.

- One hosted writer keeps revisions and leased jobs durable across restarts.
  Acknowledging a message and learning a fact are separate steps.
- Explicit assertions become temporal subject–predicate–object facts. Every returned fact has
  authorized source/revision support. Exact-label graph expansion is bounded to one to three hops.
- Current and historical valid/recorded-time queries use half-open intervals. A correction supersedes
  evidence; forgetting erases source payloads/assertions across revisions and repairs support links.
- Context packing includes fact handles and obeys a Unicode-code-point character budget. Oversize
  facts are omitted, not silently truncated into misleading statements.
- A real OpenAI-compatible extraction/embedding adapter is available for opt-in `natural_language`
  sources and hybrid retrieval. It is **not required** for explicit assertions.

Explicit assertions come from structured caller input. Natural language goes through a
separate provider path. [Provider and connector checks](docs/connector-evidence.md)
distinguish isolated fixtures from live service checks.

## Verify

```sh
bun run check
bun test
bun run build:cloudflare
bun run test:connect-worker
bun run test:connect   # clean local setup and revocation
python3 -B tests/hermes-plugin.test.py
bun run test:e2e       # real server + CLI + disk + SIGKILL/restart recovery
bunx playwright install chromium
bun run test:hosted-ui # hosted connection controls with synthetic account responses
bun run test:ui        # real browser, actual APIs, desktop + mobile
bun run bench         # disclosed local generated workloads, not a scale guarantee
```

[Contract](docs/contract.md) · [Operations](docs/operations.md) ·
[Capabilities and limitations](docs/capabilities.md) · [Measurements](docs/measurements.md) ·
[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

## What runs automatically

Paired Hermes gateway messages use native lifecycle hooks. Paradev's bundled `pdev-acp` extension
requires an owner-authorized send from the composer or a one-use local approval. The installed app
lacks that callback. [Claude Code](plugins/atlas-memory/README.md) supports authorized hook capture
and an optional Messages launcher for transient evidence. The Codex package requires the host's
own hook review. A [trusted Responses gateway](plugins/paradev/README.md) can place evidence on
an approved Codex turn. Stock Codex hooks alone support capture. The portable client and
standard-input adapter let another trusted host use the same protocol. MCP provides explicit tools.

## Scope and tradeoffs

The hosted service has one SQLite writer. It has no managed failover or production SLA.
Retrieval uses bounded candidates and can miss related claims. Atlas supports custom app
connections and explicit host capture. There is no general chat-history sync or public
marketplace listing. See the [decision note](docs/decisions.md) for storage tradeoffs.
