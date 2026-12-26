# Connect a harness to Atlas

For ChatGPT and Claude web, follow the [hosted connector guide](hosted.md).
Use the same hosted workspace for trusted machine clients. The rest of this guide
covers machine adapters and isolated development checks.

Use one workspace for the owner. Give **each host or device its own agent, credential and private state directory**. Select the same shared scope only where the owner wants memory to cross hosts. A different device with a new agent can see shared facts under its grants. Agent-private facts stay with the original principal. The deployment uses the fixed owner namespace `user:alex` within each workspace. It does not resolve multiple people by name.

[Capabilities by host](#choose-a-host) · [Owner controls](#owner-controls) · [Build an adapter](connect-protocol.md) · [Recovery and removal](connector-recovery.md) · [Verification results](connector-evidence.md)

## Using the client kit

If you have the [client kit](client-kit.md) and a running Atlas service, follow the kit's
offline checks, then go straight to [enrollment](#enroll-a-real-adapter-only-after-approval)
or [upgrade](connector-recovery.md#keep-an-existing-agent). The server tutorial below uses
the full repository.

## Development smoke test

From a trusted source checkout on Linux, use Bun **1.4.4** from `.bun-version`, including child processes. With mise, run `mise install bun@1.4.4` if needed and start a pinned shell with `mise exec bun@1.4.4 -- bash`. Verify the version inside the shell. Avoid project directories with untrusted environment or Bun settings.

```sh
test "$(bun --version)" = "$(cat .bun-version)"
bun install --frozen-lockfile
bun run test:connect
bun run connect help
```

The smoke test creates a temporary home, starts a real local Atlas process with inference disabled, bootstraps a fresh workspace, stages the portable client, checks privacy, duplicate delivery, deletion, grant withdrawal and revocation, then cleans up. Expect `"ok":true`. No account, plugin activation or model key is needed. To see the cross-host checks, use the [test matrix](connector-evidence.md).

### Make a disposable connection by hand

Use a new home and database for the example. Run the following in one pinned shell, in a clean checkout without real service configuration. The sample origin is loopback. Check the listening line and use an unused port. Stop on any startup error.

```sh
umask 077
LAB=$(mktemp -d)
export HOME="$LAB" XDG_CONFIG_HOME="$LAB/.config" THE_ATLAS_DB="$LAB/atlas.sqlite"
export THE_ATLAS_HOST=127.0.0.1 THE_ATLAS_PORT=18787 THE_ATLAS_WORKER=false
URL="http://127.0.0.1:$THE_ATLAS_PORT"
ADMIN="$LAB/admin.json"
bun --no-env-file src/server.ts &
SERVER=$!
```

After the new process reports `listening` on that address, use its local CLI. The administrator file stays on the trusted provisioning machine. Never put either key in a shell argument, host prompt, marketplace file or repository.

```sh
bun --no-env-file src/cli.ts bootstrap --url "$URL" --name Synthetic --credential-file "$ADMIN"
bun run install:client stage portable
DIR="$XDG_CONFIG_HOME/the-atlas/portable"
FILE="$DIR/client.json"
STATE="$DIR/state"
bun run connect enroll "$ADMIN" "$FILE" "$URL" sample portable personal
bun run connect doctor "$FILE" "$STATE"
bun --no-env-file examples/portable.ts "$FILE" "$STATE" <<'JSON'
{"session":"demo","id":"msg-1","text":"My preferred notebook is green.","at":"2026-01-02T09:00:00Z"}
JSON
bun run connect doctor "$FILE" "$STATE"
```

Look for `connected:true`, `capture:"attested"` and the enrolled grants. Local activity starts `unseen`. The sample should give `captured`, one delivery and `context_injected:false`. The job stays queued with a `worker_disabled` alert. Repeat the same input to see `duplicate`. The example builds a request in memory and reports counts without calling a model. Finish the disposable run with `kill "$SERVER"`, `wait "$SERVER"`, then exit that subshell and remove only the disposable directory you created.

For actual digestion use an **independently authorized** service with the [native provider settings](operations.md#atlas-native-luna-and-jev), working JEV, and configured HTTP embeddings or an explicit embeddings opt-out. An accepted source does not guarantee a new fact. Verify the job, its support and a later authorized placement. Keep an unrelated question as a negative control.

### Enroll a real adapter only after approval

Set `URL` to the intended Atlas origin and `ADMIN` to the absolute path of the administrator file. Use an HTTPS origin without credentials, path, query or redirect. Plain HTTP is restricted to loopback. In a trusted checkout set `ROOT="${XDG_CONFIG_HOME:-$HOME/.config}/the-atlas"`. Each host section below gives its file locations. Choose a unique lowercase agent slug. The client ID is the adapter type and must match the host exactly.

- `private` grants only `agent:ID`. An explicit private event can be learned there. To keep a session **out of Atlas entirely**, pause it before sending.
- `personal` adds `user:alex`. Only explicitly shared owner inputs can enter shared memory. The portable example opts into this for the supplied input. Replies and peer speech remain agent-private.
- `personal_and_business` additionally permits `business:alex` for shared owner inputs. Review both audiences before choosing it. These are maximum permissions. Administrators may narrow them.

`enroll` reserves a new mode-0600 credential file exclusively before sending key digests. Preserve the file on an ambiguous response. Repeat the exact command with `--finish` and check `doctor`. Use [upgrade](connector-recovery.md#keep-an-existing-agent) for a previously bound agent. Never point two writers at the same host session. Set `ATLAS_CAPTURE_HOST` to the chosen client ID in the launcher and its children when observers could overlap. Other bundled observers decline the turn. A parent must suppress its own capture when delegating to an inner host.

## Choose a host

| Host | Trusted admission | Before the answer | Local verification |
| --- | --- | --- | --- |
| Hermes gateway | Paired Discord or Telegram sender and chat, native human flag and gateway admission | Transient request middleware for owners | Installed plugin manager, gateway and model loop with synthetic events and HTTP |
| Hermes CLI | One-use approval for the exact input | Same middleware | Installed lifecycle and synthetic input |
| Paradev native `pdev-acp` | One-use approval from an authenticated composer or an attended local operator | Extension `context` on the matched turn and checked tool continuations | Installed ACP process, local model request sink and actual cancellation |
| Paradev `claude-acp` and `codex-acp` | One authenticated dispatch, one inner observer | Inner host with approved gateway | Both installed ACP adapters and agents with test composer and request sinks |
| Other Paradev chat adapters | Separate inner-host integration or explicit tools | No universal app callback found | Catalogue inspection only |
| Claude Code | Attested prompt and top-level transcript cursor | Opt-in Messages launcher, matched requests only | Installed CLI, plugin and synthetic Messages endpoint |
| Codex | Reviewed hooks plus attestation | Trusted Responses gateway required | Local marketplace, interactive hook review, real ACP capture and request placement |
| Portable host | Host-authenticated input callback | Client or stdio packet inserted by the host | Executable example and independent subprocess |
| MCP alone | Owner-authorized read tools | Explicit, model-initiated lookup | Local stdio and HTTP contract tests |

A **ticket** authorizes one precise turn. The trusted caller must already know the authenticated owner, stable host session, project and final text. In an attended workflow, supply the following shape on stdin to `bun run connect attest "$FILE" "$STATE"` just before sending the matching prompt. Replace all synthetic values locally.

```json
{"session":"native-session","project":"/work/demo","turn":"turn-17","text":"Which notebook did I choose?","visibility":"private"}
```

The prompt is matched by a keyed digest. It stays off the command line. The timestamp defaults to now. The ticket expires in two minutes and is consumed once. Use a new turn ID for each submission. On cancellation before dispatch, pipe the same object to `withdraw-ticket`. A ticket alone cannot send a host prompt. Serialize dispatch per session and prevent an unrelated sender from substituting an identical prompt. An unpaired RPC caller, model, project script or background job must never receive access to this command or the state and credential files. See [security](../SECURITY.md).

### Hermes

Use a dedicated **stopped** profile. Preserve any existing installation and journal before cutover. The installer refuses to replace another plugin. The maintained plugin is [original source](../plugins/hermes/) and requires the gateway hooks, persistence reader and `llm_request` middleware exercised in the [version matrix](connector-evidence.md).

```sh
export HERMES_HOME=/absolute/path/to/approved-profile
bun run install:client stage hermes
DIR="$HERMES_HOME/atlas/connector"
FILE="$DIR/client.json"
STATE="$DIR/state"
bun run connect enroll "$ADMIN" "$FILE" "$URL" desk-hermes hermes personal
```

Create `$HERMES_HOME/atlas/config.json` in a private directory as an exclusive mode-0600 file. Use the actual absolute file path, profile slug, origin and approved private-chat IDs. The following values are synthetic.

```json
{
  "profile": "desk-hermes",
  "url": "https://atlas.example.com",
  "credential_file": "/absolute/path/to/approved-profile/atlas/connector/client.json",
  "owners": [{"platform":"discord","sender_id":"100","chat_id":"1"}],
  "peers": [],
  "share_owner": false,
  "capture_reports": false,
  "retention_days": 30,
  "recall_timeout_seconds": 1.5,
  "max_recall_tokens": 700
}
```

Keep the host's own gateway allowlist. Pair a private chat, including the exact platform, sender and chat. Use strings. Never infer ownership from a matching nickname, group member or bot. Legacy `owner_native_ids` is accepted only for a singleton with the corresponding `owner_platform` and singleton `owner_chats`. A peer pairing uses the same tuple, authorizes private peer communication and does not authorize owner recall. `share_owner:true` explicitly opts these owner messages into the granted shared spaces. `capture_reports:true` separately permits exposed assistant reports, while scheduled inputs and silence controls remain excluded. CLI tickets use `project` from this file or `hermes:cli`. Gateway project privacy uses the native repository root, cwd or `hermes:PLATFORM`.

This pairing covers unthreaded DMs only. A thread ID on the original
dispatch, admitted message or stored session prevents capture and
placement. The adapter also checks the message's role, origin and
display metadata before extracting speech. A tool result wrapped in a
text block stays out. A separate visible assistant text block can still
qualify. Discussing a tool or a task in ordinary chat remains eligible.

```sh
bun run connect doctor "$FILE" "$STATE"
bun run install:client link hermes
bun run install:client status hermes
```

Enable `atlas-memory` through the profile's normal plugin controls, preserving other enabled plugins. The test profile uses `plugins.enabled: [atlas-memory]` and `plugins.hook_callback_timeout: 4` in `config.yaml`. Restart the approved profile and verify new communication and the resulting request. The [Hermes plugin interface](https://hermes-agent.nousresearch.com/docs/developer-guide/plugins/) is separate from Atlas inference. The adapter never reads old transcripts for backfill. Only edits and deletes delivered by the host can be observed. The inspected gateway exposes Telegram edits and Discord edits and cached deletes. Use Atlas controls for other withdrawals.

### Paradev native chat

```sh
bun run install:client stage paradev
DIR="$ROOT/paradev"
FILE="$DIR/client.json"
STATE="$DIR/state"
bun run connect enroll "$ADMIN" "$FILE" "$URL" desk-pdev paradev personal
bun run connect doctor "$FILE" "$STATE"
bun run install:client link paradev
bun run install:client status paradev
```

The user link is `~/.paradev/agent/extensions/atlas-memory.ts`. Start a fresh bundled `pdev acp` process after activation. The extension observes RPC input, transient context, exposed assistant text and lifecycle events. It never reads a terminal or an ACP journal. **Linking alone leaves unsigned chats silent.** RPC input does not identify a human.

#### Attended use with the bundled agent

1. In a private terminal on the machine running the agent, run `bun run connect identify "$FILE" "$STATE"`. This starts one local check. Keep the returned 20-digit hexadecimal `reference` in `REFERENCE`. Use only a command you just generated in that terminal.
2. Paste the returned `/atlas-session …` command into the intended owner-only chat as its own message. The tested agent accepted the typed command even though it was absent from the command menu. No chat reply is expected. The app can retain the command. The reference alone cannot grant access or read a session.
3. Within two minutes, run `bun run connect identify "$FILE" "$STATE" "$REFERENCE"`. It shows the native session ID and project once. Check the project and use that ID even if the application has a different chat ID. Never take either value from a model reply. If the app intercepts the command, the agent is remote, the session is paused or the reference expires, stop here and check the host integration.
4. Use the [one-use approval](#choose-a-host) with those exact values and the final text of the next owner message. Send the matching message in that tab. Check `doctor` for capture, confirmation and actual placement. Each later message needs its own approval. Identify again after a fork, handoff, worktree change or restart.

The check was exercised through the chat runtime and the bundled ACP agent. Desktop rendering remains unverified. The device keeps at most 16 encrypted lookups. They expire after two minutes, a privacy change or one lookup. The extension never sends the reference to Atlas or treats it as owner approval.

#### Authenticated composer integration

An embedding host can wire the supplied [composer adapter](../plugins/paradev/composer.ts) at two points.

1. Instantiate `createComposer(DIR, currentOwner)` in the trusted host. `currentOwner()` returns a stable in-memory object only for the signed-in owner. On the authenticated UI's direct send, call `mark(actor, cwd, turnId, text, visibility, tabObject, nativeSessionId)`. Carry that opaque handle only with the in-memory dispatch. Use the final pdev session ID and canonical working directory. Discard it on tab change, resume to a different native ID, fork, handoff or logout.
2. Immediately before the **main** serialized `session/prompt` in the ACP adapter's `runTurn`, await `before(handle, {tab, sessionId, cwd, adapter:"pdev-acp", kind:"turn", observer:"extension", prompt})`. Use a single text part. If cancelled, await `abandon(handle)` even if the request has changed. Keep host dispatch working without memory on failure. Never call `mark` from SDK send, replay, steer, background or delegated paths. Never send the handle over RPC.

The installed app does not supply that authenticated composer handoff. The [Paradev plugin interface](https://docs.paradev.com/plugins/build-a-plugin) and [SDK](https://docs.paradev.com/sdk/reference) alone do not establish sender identity. The marketplace package here is a review skill. When the paired extension has supplied evidence, separately authorized `atlas_review` can check current sources without accepting arbitrary query or credential parameters. A Paradev terminal running another agent uses that agent's section.

For `claude-acp` or `codex-acp` the host selects the matching inner observer and its own installation directory. See the [three adapter examples, upstream requirements and restrictions](../plugins/paradev/README.md). No app patch, hook grant or account-wide activation occurs during staging.

### Claude Code

Follow the [Claude Code setup](../plugins/atlas-memory/README.md) for the staged plugin, explicit `submit` launcher, attended hooks and private gateway requirements. Hook-only capture is possible with a ticket. A normal unsigned `-p`, resumed transcript or empty first-turn history confers no access. The optional relay needs an approved Messages upstream.

### Codex

```sh
bun run install:client stage codex
DIR="$ROOT/codex"
FILE="$DIR/client.json"
STATE="$DIR/state"
bun run connect enroll "$ADMIN" "$FILE" "$URL" desk-codex codex personal
bun run connect doctor "$FILE" "$STATE"
codex plugin marketplace add "$DIR/current/market"
codex plugin add atlas-memory@the-atlas
codex plugin list --marketplace the-atlas --json
```

Use an isolated Codex profile. Review the [plugin](https://developers.openai.com/plugins/build/plugins) and inspect each command under [`/hooks`](https://learn.chatgpt.com/docs/hooks). A marketplace install does not grant hook trust. Only approved top-level turns are eligible. The stop hook uses the exposed final message. Interrupts clear the pending turn. For explicit recall use the tools below. For automatic placement a host must also supply a [trusted HTTP Responses gateway](../plugins/paradev/README.md#codex-requests). The real ACP test used local synthetic input and explicit `UserPromptSubmit` and `Stop` review inside a disposable profile. No live account settings or external models were used.

### Explicit read tools

Where a host can launch a local stdio MCP server, use the staged `$DIR/bun` with arguments `--no-env-file`, `$DIR/current/connect.js`, `mcp`, `$FILE` and `$STATE`. Pass absolute paths, set `ATLAS_MCP_SESSION` to the specific approved native session ID, and use that project's exact cwd. Do not share the server process across sessions. Use this local command with the matching pair, then restart tool discovery if necessary.

```sh
bun run connect allow-tools "$FILE" "$STATE" <<'JSON'
{"session":"native-session","project":"/work/demo"}
JSON
```

Pairing expires after an hour. Pipe the same JSON to `deny-tools` for immediate local withdrawal. Pausing invalidates earlier approvals. Only `recall`, `graph` and `status` are available. Each tool response can become part of host history. Avoid explicit tools in a session that cannot safely retain their results. For a new language or a full lifecycle integration use the [stdio and HTTP contract](connect-protocol.md).

## Owner controls

Use the credential and state of the corresponding host. These examples assume a **trusted** shell and checkout. The standalone equivalent of `bun run connect` is `"$DIR/bun" --no-env-file "$DIR/current/connect.js"` in the trusted installation directory.

```sh
bun run connect status "$FILE" "$STATE"
bun run connect doctor "$FILE" "$STATE"
bun run connect pause "$FILE" "$STATE" project /work/demo
bun run connect status "$FILE" "$STATE" project /work/demo
bun run connect resume "$FILE" "$STATE" project /work/demo
bun run connect pause "$FILE" "$STATE" session native-session
bun run connect resume "$FILE" "$STATE" session native-session
bun run connect pause "$FILE" "$STATE"
bun run connect resume "$FILE" "$STATE"
```

Use the exact native project value, including case and path. Pause before a sensitive turn. It disables capture and recall locally and withholds unsent matching upserts. While any project is paused, `project_required:true` means the client also withholds unlabelled upserts and skips unlabelled recall. Other identified projects remain available. A resume permits new turns only. Pause cannot recall in-flight requests or erase prior uploads.

For permanent withdrawal of sources known to this state directory use `bun run connect erase-session "$FILE" "$STATE" native-session`. This permanently fences the session and schedules deletions, including while paused. Check `pending_deletions`, `pending_erasures` and both `unconfirmed_` counts until resolved. See [recovery](connector-recovery.md).

Inspect an edge in the existing read-only `/brain` view or obtain its memory ID from an authorized result. Use the following in a private terminal. `why` includes real fact and source details. Do not paste that output into logs.

```sh
bun run connect why "$FILE" "$STATE" "$MEMORY_ID"
```

Review the claim, speaker, source revisions, changes, affected records and scope. Set `SCOPE` and `PROOF` to the exact reviewed `scope` and `proof_sha256`. To declare a correction, supply the owner's actual sentence and the changed object appearing verbatim in it. This records an explicit assertion without a model.

```sh
bun run connect correct "$FILE" "$STATE" "$MEMORY_ID" "$SCOPE" "$PROOF" <<'JSON'
{"change":"correction","statement":"I meant a blue notebook.","object":"blue notebook"}
JSON
```

A correction rejects a mistaken prior value. For a genuine change use `"change":"state_change"` with an optional `effective_at` UTC timestamp after the old start and no later than now. Inspect the returned **new** ID and verify an as-of query. For deletion, inspect the intended ID again. Review the whole `withdrawal` list, including related claims from the same sources. With a fresh scope and proof, run `bun run connect forget "$FILE" "$STATE" "$MEMORY_ID" "$SCOPE" "$PROOF"`. A null preview, conflicting value, mixed scopes or changed digest requires a fresh or narrower source review. Never bypass that check. Withdrawal can also invalidate dependent replies outside the reviewed graph without exposing their contents. It cannot erase a host's own transcript, a previous answer, backups or provider copies.

An administrator can remove a shared grant with `bun run connect grants "$ADMIN" "$URL" "$PRINCIPAL_ID" user:alex none` or revoke a credential with `bun run connect revoke "$ADMIN" "$URL" "$CREDENTIAL_ID"`. Take IDs from enrollment and the scoped doctor. Restoring a grant requires explicit local reauthorization. [Recovery and rollback](connector-recovery.md) covers that boundary.
