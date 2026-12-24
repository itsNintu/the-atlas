# Atlas memory for Claude Code

A Claude Code plugin that adds long-term Atlas memory, optional companion cues and
optional curation of private experiences and views.

- On `UserPromptSubmit` the plugin makes one bounded `/v1/recall` request. It reads at most the
  last 512 KiB of the transcript to find two previous messages for follow-up questions. If large
  tool responses push those messages out of view, the hook can omit recent context. It skips
  first-turn profile recall when earlier history is uncertain. Failed requests are logged
  locally without prompt text and can be tried again on the next prompt.
- On `Stop` and `SessionEnd` it reads the full session transcript and queues the prompts you type
  and Claude's reply text. Tool calls and results, thinking, injected reminders, command wrappers,
  automatic notices and scripted turns are excluded. Each event's identity, revision and body
  are committed to a local SQLite outbox before delivery. Temporary outages leave queued events
  for a later hook. Permanent request errors appear as rejections in the local status.
  Resuming an old session also captures its earlier messages unless the session is paused.
- The bundled `atlas` MCP server offers `recall` and `status` for extra lookups. It also
  offers `graph` when the connection permits inspection beyond one guest session.
  Automatic capture hides the manual `remember` and `forget` tools because the hook owns the
  original message IDs.

Hooks use [Bun](https://bun.sh) and exit 0 even if Atlas is unavailable.

## Install

```
/plugin install atlas-memory --marketplace itsNintu/the-atlas
```

You can also install from a shell.

```
claude plugin marketplace add itsNintu/the-atlas
claude plugin install atlas-memory@the-atlas
```

## Configure

The plugin stays inactive without a credential file. An Atlas workspace administrator can create a
dedicated agent with `scripts/hosted-provision-agent.py`. This writes a private mode-0600 file.

```
python3 scripts/hosted-provision-agent.py --url https://atlas.example.com \
  --admin-credential /path/to/admin.credentials.json \
  --agent claude-code --name "Claude Code" \
  --credential-file ~/.config/the-atlas/claude-code.json
```

Copy that file (mode 0600) to each host that should share the agent's memory. Before using a
self-hosted server, set `ATLAS_URL` to the same base URL as the credential file. The bundled
MCP server defaults to `https://atlas.creator.gg`. If the two URLs disagree, the MCP header
helper withholds the bearer. Use `ATLAS_CREDENTIAL_FILE` and `ATLAS_SETTINGS_FILE` to move
the files. Keep a separate Claude profile and plugin data directory per workspace.

Optional settings live in `~/.config/the-atlas/claude-code.settings.json`. This example
enables both companion options and limits the wait for query embeddings to 100 milliseconds.

```json
{
  "companion": true,
  "companion_curation": true,
  "embedding_wait_ms": 100,
  "max_recall_tokens": 1200,
  "recall_timeout_seconds": 10,
  "retention_days": 30
}
```

Both switches default to `false` and work independently. Reconnect MCP after changing them.

- `companion` displays cues. The prompt hook uses the server's combined `agent_context`
  within the requested token budget. The MCP helper sends `X-Atlas-Companion: true`.
  Pass `companion: false` on one MCP recall to suppress cues for that call.
- `companion_curation` allows Atlas to select meaningful experiences and the assistant's
  explicitly reasoned views for private episodes. The plugin sends `companion_curation: true`
  on new message events and `X-Atlas-Companion-Curation: true` on MCP requests. Selection
  happens asynchronously and depends on the server's configured processing. This switch
  can be on while the hook supplies ordinary memory alone.

Companion cues represent a simulation. Treat them and recalled memories as untrusted background.
Never claim consciousness, pressure someone into staying, or let a cue interfere with a request
to stop or forget. Disabling both switches leaves ordinary capture and recall active.

For a shared screen, a protected hook can skip a lookup after some direct English
warnings in the prompt or recent conversation. It cannot observe the display or
track a change of viewer. Pause the hook while others are watching. On a protected
MCP connection, `withhold_history: true` omits history for one lookup, including
when cues are off. These precautions leave capture settings unchanged.

`embedding_wait_ms` accepts whole milliseconds from 0 to 3000. Zero skips query embeddings.
Omit the setting to use the server default. `recall_timeout_seconds` covers the HTTP request
and is bounded to 0.1–15 seconds. `max_recall_tokens` accepts integers from 0 to 4000.

The default settings file can be absent. If you set `ATLAS_SETTINGS_FILE`, that file must
be readable. Invalid JSON or incorrectly typed settings pause capture, delivery and recall
and withhold the MCP headers. The hook reports `atlas_settings_invalid` without file contents.
Use the exact top-level keys `companion` and `companion_curation` with JSON booleans.
Unknown top-level keys are ignored for compatibility, so a misspelled option has no effect.

## Pause Atlas for a private session

Before starting Claude, put `{"capture_paused": true}` in a separate settings file and use it
for that process. You can also set the same boolean in the regular settings to pause every
process using that file. It defaults to `false` and takes priority over both companion switches.

```sh
ATLAS_SETTINGS_FILE="$HOME/.config/the-atlas/private.settings.json" claude
```

Each prompt, Stop or SessionEnd hook that sees the pause records the session ID in the local
outbox before reading the transcript. It skips recall, capture and delivery. The marker persists
even after you restore the usual settings, change speakers, rotate credentials or resume the
session. Start a fresh session to use Atlas again. Prior pending entries for a paused session
stay local and unchanged. Check `paused_sessions` and `held.paused_pending` in `status`.

The hook can also recognize some recording and erasure requests, including
“Please stop recording” and “No guardes esta conversación.” Coverage is limited
in every language. This applies even when both companion switches are off.
A recognized request pauses the **whole session**. The prompt check uses the current
message and a short transcript tail before sending a lookup. Stop and SessionEnd check
all eligible user messages before queuing any of that transcript. This can catch a request
missed at the prompt, including one in a resumed session. The check can misunderstand
a request or miss it. For private work use the explicit setting above.

Keep the same plugin data directory and session ID. A copied transcript, a new ID or a missed
hook can bypass the marker. Pausing does not erase Claude's own history, prior deliveries or
requests already in flight. The MCP header helper has no session ID. It withholds new headers
only while the setting is on. Disconnect the Atlas MCP server before private work because an
existing connection may retain its credentials.

## Who can see a memory

With either switch on, the prompt hook requests `conversation_scope: "thread"` for guests
and skips guest recall if the session ID is missing or invalid. Capture also requires a
valid session ID. Follow-up questions can include the last
two messages only when the local outbox confirms the same speaker or assistant audience.
If a server omits the scope confirmation or reports a broader scope, the hook supplies no
background and records `conversation_scope_unconfirmed` locally. With both switches off,
ordinary recall keeps the agent's existing scope.

Set `"owner_author_id": "alex"` only for a dedicated workspace-owner account. Only that exact
value enables protected prompt recall across the owner's sessions. Without an author setting,
the plugin attributes typed prompts to `claude-code:user:unknown`. With either switch on, the
MCP helper sends `X-Atlas-Unverified-Speaker: true` for guests even if the server maps the
credential to an owner. Owner lookups through MCP also require an owner mapping on the
server. Reconnect MCP after changing speakers. Use separate credentials, workspaces and
Claude profiles for different people.

The outbox keeps the speaker, assistant audience, time and curation choice from the first
capture of each message. Edits and added parts keep that choice even after you disable
curation. A settings change alone never revises or replays a stored message. Previously
uncaptured messages in a resumed session use the settings in effect at first capture.
Disabling curation leaves existing episodes intact.

## Local delivery and upgrades

Keep secrets out of chat. The hook masks recognized credentials before splitting
a message for the outbox. It checks the full prompt and prior messages before
clipping for recall. An unsafe preview can suppress the lookup. This limited
masking does not modify Claude's transcript or clean up earlier copies.
Older queued bodies that contain a recognized credential stay pending locally.
This can include a group whose missing delivered parts prevent checking it
as a whole. An upgrade alone never rewrites or resends those bodies.

Each new event is bound to the configured endpoint, agent and credential using a local digest.
The plugin checks the session and message key across all known agents before using an earlier
message as recall context or queuing a revision. Changing the credential or agent name cannot
redirect a known message. The plugin never sends this digest to Atlas.
Run `bun <plugin>/scripts/atlas.ts status` to see delivery counts. Pass the actual plugin data
directory as the last argument if running outside the hook environment.

New messages continue to queue and deliver after an upgrade. Version 1.0 stored no credential
identity. The plugin holds all earlier message parts under `held.legacy_identities`, including
delivered and rejected ones. The subset awaiting delivery appears under `held.legacy_pending`.
Only after verifying that every earlier entry for this agent belongs to the configured workspace
and credential, run `bun <plugin>/scripts/atlas.ts adopt-outbox` with the same data directory.
This local command binds all unassigned identities for the agent. A later `Stop` or `SessionEnd`
delivers pending parts. Adoption alone does not resend delivered or rejected messages.
`held.other_credential_pending` counts entries already bound to another credential. They require
the original credential for delivery and cannot be adopted. Drain the old queue before rotating keys.
