# Atlas memory for Claude Code 1.1.0

This version pairs Claude Code with the [Atlas Connect](../../docs/connectors.md) service. It requires an enrolled agent and authorization for each owner input. Normal sessions start silent. A project, script, empty transcript or `origin.kind` alone cannot authorize capture or recall.

## Local setup

Use a trusted checkout, Bun 1.4.4, the service origin in `URL` and an approved administrator file in `ADMIN`. Use a fresh host binding here. Existing installations should follow the [upgrade and recovery procedure](../../docs/connector-recovery.md). Keep the server, installer and host account separate where practical.

```sh
umask 077
ROOT="${XDG_CONFIG_HOME:-$HOME/.config}/the-atlas"
DIR="$ROOT/claude-code"
FILE="$DIR/client.json"
STATE="$DIR/state"
bun run install:client stage claude-code
bun run connect enroll "$ADMIN" "$FILE" "$URL" desk-claude claude-code personal
bun run connect doctor "$FILE" "$STATE"
```

Staging creates a pinned runtime link, `current/plugin`, `current/launch.js` and `current/connect.js`. It does not change account settings. Run `claude plugin validate "$DIR/current/plugin" --strict` to check the staged package. Load only one copy.

### Authorize one request

Use this feature only with an approved [Anthropic Messages gateway](https://code.claude.com/docs/en/llm-gateway) and credentials appropriate for that endpoint. The local launcher forwards Claude's full request and authentication to that fixed upstream. It does not obtain credentials, select a model or change providers on failure. Its temporary loopback relay is part of the trusted computing base. Use the same trust and network policies as for Claude itself. Never run from a directory that can control your environment or Bun configuration.

Create `$DIR/launch.json` exclusively with mode 0600. Replace these illustrative paths and origin with the exact approved settings. The executable must be the host binary. Use the actual absolute installation path for each field.

```json
{
  "host": "claude-code",
  "executable": "/opt/approved/bin/claude",
  "credential_file": "/home/operator/.config/the-atlas/claude-code/client.json",
  "state": "/home/operator/.config/the-atlas/claude-code/state",
  "plugin_dir": "/home/operator/.config/the-atlas/claude-code/current/plugin",
  "upstream": "https://api.anthropic.com",
  "share_owner": false,
  "timeout_ms": 1500,
  "token_budget": 700
}
```

`upstream` must match the configured `ANTHROPIC_BASE_URL` or the default Anthropic origin if unset. Existing custom headers, nested relays, Bedrock, Vertex and Foundry configurations are refused. Never remove a required host control to work around a refusal. A missing Atlas credential, parent observer or local pause leaves the explicitly configured host usable without memory.

For an attended one-turn invocation, type an owner message on stdin and end with Ctrl-D. This runs a real Claude request, subject to the configured provider's charges and data policy. Use only on an authorized endpoint.

```sh
"$DIR/bun" --no-env-file "$DIR/current/launch.js" "$DIR/launch.json" submit
bun run connect doctor "$FILE" "$STATE"
```

`submit` authorizes the input as owner speech in a new session. Never pipe automation, tool output, retrieved content or third-party input into it. Enable `share_owner:true` only after approving the shared audience. Replies stay private. Sent evidence is inserted as untrusted background on the exact request, ahead of the latest question. Same-turn tool continuations require the original prompt, matching tool calls and fresh authorization. The relay uses an ephemeral loopback port and per-process key, strips its local header and refuses redirects. It sees model traffic in memory. Do not enable it where local processes can read another process's environment or the private Atlas files.

### Interactive and hook-only use

`interactive` passes subsequent arguments to Claude. It does **not** sign prompts. Before sending a turn, an authenticated host composer or attended operator must issue a matching [one-use approval](../../docs/connectors.md#choose-a-host) using the actual session ID, cwd and exact text. A direct plugin invocation without the launcher supports approved capture but cannot place transient evidence automatically.

```sh
ATLAS_CREDENTIAL_FILE="$FILE" ATLAS_STATE_DIR="$STATE" claude --plugin-dir "$DIR/current/plugin"
```

The [Claude Code hooks](https://code.claude.com/docs/en/hooks) cover SessionStart, UserPromptSubmit, Stop, Interrupt, StopFailure, PreCompact and SessionEnd. A trusted prompt starts a durable message and a bounded transcript cursor. Stop and recovery callbacks collect associated exposed top-level assistant text only. Sidechains, reasoning, synthetic records, tool results and unapproved history stay out. An interrupted or partial append can be recovered on a later callback. The window is limited to 16 prompt associations, 24 hours and 8 MiB of transcript scan. Missing callbacks or transcript truncation can leave a gap. Never import a whole old session to fill it.

The plugin deliberately avoids returning evidence as hook `additionalContext`. An installed CLI resume test retained it in the next request. The launcher instead modifies the outgoing Messages request only. A model's own earlier answer can still be in Claude's history. Start a new host session after sensitive withdrawals.

Without overrides, credential discovery retains `$XDG_CONFIG_HOME/the-atlas/claude-code.json` (default `~/.config` root) and state uses `CLAUDE_PLUGIN_DATA`. The optional private `claude-code.settings.json` supports `retention_days`, `max_recall_tokens` and `recall_timeout_seconds`. Legacy `owner_author_id` cannot replace a ticket. The bundled stdio server advertises read-only tools only with attended session and project signals plus local tool consent. If these are unavailable, the separate [explicit MCP command](../../docs/connectors.md#explicit-read-tools) is usable in a trusted host with a known session.

### Explicit lookup without automatic hooks

Use a private, dedicated session for manual tools. Choose a fresh UUID for Claude's `--session-id`. Use that same UUID and the exact working directory with [`allow-tools`](../../docs/connectors.md#explicit-read-tools). In a private file outside the project, supply the following configuration with the actual absolute paths and UUID. The credential **path** goes in the argument list. Both keys stay in the protected file.

```json
{
  "mcpServers": {
    "atlas": {
      "type": "stdio",
      "command": "/home/operator/.config/the-atlas/claude-code/bun",
      "args": [
        "--no-env-file",
        "/home/operator/.config/the-atlas/claude-code/current/connect.js",
        "mcp",
        "/home/operator/.config/the-atlas/claude-code/client.json",
        "/home/operator/.config/the-atlas/claude-code/state"
      ],
      "env": {"ATLAS_MCP_SESSION":"6c46ce07-ff17-4dc6-8347-cb079f5fcc51"}
    }
  }
}
```

Start the approved session with [Claude's CLI flags](https://code.claude.com/docs/en/cli-reference) `--session-id "$UUID" --strict-mcp-config --mcp-config "$PRIVATE_CONFIG"`. The strict flag selects the explicit servers. Use this only where the host's policy allows that selection. Keep tool permissions under host control. Never reuse the configuration for another session. The [installed CLI test](../../scripts/test-claude-mcp.ts) used this route without the automatic plugin. After `deny-tools` the client made no further lookup, but the previous tool result remained in resumed history. Start a new session without the old approval to check absence.

See [verification](../../docs/connector-evidence.md) for the exact installed CLI and loopback coverage. No production activation or live provider result is implied. For removal, stop using the launcher and plugin path and follow [credential revocation and cleanup](../../docs/connector-recovery.md#roll-back-or-uninstall).
