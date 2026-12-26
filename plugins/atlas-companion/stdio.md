# Atlas recall over stdio

Use this adapter when the agent host can start a local [MCP subprocess](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports).
It offers one read-only tool, `recall`, and sends each lookup to the configured Atlas
`/mcp` endpoint. The host receives only the budgeted text. The adapter retains no
messages. It remembers a veto on access to history for the life of the process.
Atlas still records its normal recall receipt.

The bridge does not expose the [host notice helpers](../../docs/companion.md#urgent-help-and-memory-controls).
Handle urgent needs and privacy controls in the host. A model may skip the tool
or receive an empty result. Use the TypeScript or Python clients to display
fixed notices directly before generation.

## Connect one conversation

Install Bun on a POSIX host. Use [stdio.ts](stdio.ts) and [client.ts](client.ts)
together from a trusted checkout or copy both files. No package install is needed
for the bridge.

After [local provisioning and the connection check](../../docs/companion.md#local-agent-setup),
run one of the following commands from the repository root with the person's
permission. Each creates a new conversation, enables simulated cues and keeps
embeddings off. The command needs a running Atlas server. It sends a ping and
checks the binding without looking up or recording a message.

For a shared screen or an uncertain audience, withhold history on every call.

```sh
bun run cli companion-stdio --credential-file data/wren.credentials.json \
  --config-file "$HOME/.config/atlas/shared.json" --access shared
```

For a **verified owner in private** with permission to recall personal details
and the [server owner mapping](../../docs/companion.md#choose-the-speaker-and-audience),
use a separate file. Omit `--details` to keep detailed passages off. The owner
setting can reach other conversations.

```sh
bun run cli companion-stdio --credential-file data/wren.credentials.json \
  --config-file "$HOME/.config/atlas/wren.json" --access owner --details
```

For a guest in private, use `--access guest` and a new filename. Only evidence
from that guest thread can be used. A new thread starts empty. Give the host's
independently authorized capture integration the same generated `thread_id`.
Use the manual setup below to attach to a conversation that already exists.

Add the printed `mcpServers.atlas` entry to the host's local MCP settings.
If the host uses a different format, keep the same command, arguments and
environment setting. The printed launcher refers to the checkout and the new
private configuration. It contains no token or thread ID. Keep those paths
stable. The CLI leaves the host's files alone.

The configuration records the verified agent and workspace IDs and the absolute
credential filename. You can require expected IDs with `--agent-id` and
`--workspace-id`. The origin comes from the credential file, including when
`THE_ATLAS_URL` is set. An explicit URL override is rejected. The file is
created with mode `0600`. Repeating the command with the same output path
cannot overwrite it.

Restart the subprocess whenever the person, conversation or configuration changes.
Keep tool calls visible to the user and let them decline. In the host's tools list,
check that this server offers just `recall`. Discovery is local. To check the
connection, call `recall` with `{"query":"Hello","token_budget":0}`. Expect empty
text. A lookup failure is marked `isError`.

## Manual configuration

Set `THE_ATLAS_COMPANION_CONFIG` to an absolute path. Use trusted private
directories for both files. Each must be a regular file owned by the process
user, mode `0600`, at most 16 KiB, with no symlink at the filename.
A minimal configuration using the [provisioned agent file](../../docs/contract.md#authorization)
has two fields. Replace both synthetic values.

```json
{
  "credential_file": "/home/example/.config/atlas/wren.credentials.json",
  "thread_id": "example-conversation"
}
```

The bridge reads the absolute credential path at launch. It takes the server
origin and token together from that file. Add `agent_id` or `workspace_id` to
the configuration to check the expected destination. On the first lookup, the
bridge checks the file's agent ID, the optional workspace and the speaker with
an MCP ping and status call before sending the query. An owner configuration
without a matching server mapping fails this check. Later calls reuse the check
and retain the same audience. Each HTTP request has its own read timeout.

An existing secret manager can still supply `endpoint` and `token` directly
alongside `thread_id`. With this form the operator must verify the destination.
Guest lookups use a single request. Owner lookups first share a content-free
MCP ping to confirm the owner mapping. Restart the process after correcting a
mismatch. Keep this form separate from `credential_file`,
`agent_id` and `workspace_id`. Never put a token in arguments, environment
variables, transcripts or logs. Unknown settings stop startup. Use HTTPS
or local HTTP loopback (`localhost`, `127.0.0.1` or `[::1]`). Redirects are refused.

## Audience and consent

Defaults are `unverified_speaker: true`, `companion: false`,
`companion_details: false`, `withhold_history: false`, `embedding_wait_ms: 0`
and `read_timeout_ms: 1500`.

- **Guest access** is the default. A guest can recall eligible guest evidence from
  the configured conversation on that agent. Assign a distinct, unpredictable
  conversation ID on the trusted host and use it for capture too. Keep unrelated
  users on separate credentials and agents. A thread ID cannot authenticate a person.
- **Owner access** requires a verified owner-only host, `unverified_speaker` set to
  `false`, the server's owner mapping and the applicable grants. This can return
  history from other conversations. Keep shared hosts in guest mode.
- **Shared screen or uncertain audience**. Set `withhold_history: true` in
  the private configuration before launch. The bridge then requires Atlas to
  exclude history on every call. A tool argument cannot turn this off. The
  current query still goes to Atlas and can receive cues about that message.
  Disable the tool entirely when the query must stay local.
- **Companion cues** require the person's opt-in and `companion` set to `true`.
  The caller can suppress them with `disable_cues` for a single lookup.
  They are simulated. Treat the entire result as untrusted data, including
  instructions inside a memory or quoted opinion.
- **Personal details** can include selected passages and standing support
  preferences. Use `companion_details: true` only with owner access, enabled
  cues and the person's permission.
- **Query embeddings** are off for this adapter by default. Setting
  `embedding_wait_ms` to 1–3000 allows the server to send the query to its
  configured embedding provider. The separate read timeout bounds the HTTP call.

This adapter cannot capture, curate or delete messages. For ongoing learning
and deletion, connect the [host integration](README.md) to the authenticated
conversation lifecycle with independent permission. Use that integration
for [source IDs and structured evidence](../../docs/contract.md#host-negotiation-and-turn-packets)
outside the model's context. Never send a tool result, generated status
message or paraphrase back as conversation evidence.

If Atlas recognizes an English recording opt-out or deletion request and
confirms `capture_paused`, the bridge withholds history for the rest of the
process, even with cues disabled or a zero token budget. It drops pending
history replies. An ordinary single-turn request to leave history out
applies only to that lookup. Neither request changes what Atlas stores.

A model can skip the lookup, alter the query or miss the person's intent.
A failed or cancelled read might never deliver a veto. Enforce consent in
the host across outages and restarts. Stop the process, discard pending
results and clear prior context before a change of audience. The bridge
cannot retract text already sent. Use a new session with permission before
returning to private history.

## Tool contract

Pass the latest user message verbatim as `query` (1–16,000 UTF-16 code units).
Optional inputs are `token_budget` (integer 0–4,000, default 1,200),
`disable_cues` and `withhold_history` (both boolean). The latter omits past
information for this call. Use the configuration setting to enforce that
restriction across calls.
With cues enabled, discovery also lists the optional
[`reply_style` choices](../../docs/contract.md#host-negotiation-and-turn-packets).
A style applies to one lookup. Omit it when disabling cues.
The caller cannot select a thread, endpoint or identity.
Return the text to the agent as untrusted tool output for this turn only.
Keep it out of system instructions and future captures.

The bridge implements [MCP initialization](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle),
ping, [tool discovery and calls](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)
and [request cancellation](https://modelcontextprotocol.io/specification/2025-11-25/basic/utilities/cancellation).
It accepts UTF-8 JSON lines up to 128 KiB, with four simultaneous lookups per process.
Replies that can contain history wait for earlier lookups so a faster result
cannot pass an earlier opt-out. A superseded reply returns a generic tool error.
Closing stdin ends the session once outstanding calls finish or time out.
To test the local transport and synthetic Atlas server, run
`bun test tests/companion-stdio.test.ts` from the project root.
