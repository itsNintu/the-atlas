# Recover, upgrade or remove an Atlas connector

These procedures are for an authorized operator. Use the [connector guide](connectors.md) for the host-specific `FILE`, `STATE` and `DIR` paths. Run commands in a trusted checkout on Bun 1.4.4. Keep diagnostics private. Perform rehearsals on synthetic data in an isolated home.

## Read the doctor

```sh
bun run install:client status "$HOST"
bun run connect status "$FILE" "$STATE"
bun run connect doctor "$FILE" "$STATE"
```

The first command verifies the selected local release and, for linked hosts, its discovery link. Local status opens the private outbox and runs due maintenance. Doctor adds discovery, proof checks and scoped job lookups. It makes no recall, event upload or provider probe. A denial can block the local client. A missing file yields `enrollment_required`. A malformed or unsafe file is an error. Times in local diagnostics are Unix milliseconds. Use a legacy `hermes` or `claude-code` suffix on `doctor` only to inspect an old bearer with a **separate** state directory.

| Observation | What it establishes and how to respond |
| --- | --- |
| `connected`, `grants`, `capture` | Compare the expected origin, client, agent, workspace, policy and active actions. A connection alone proves no capture. |
| `local.signal` | `unseen` means no qualifying local activity. `quiet` means over a day without a relevant signal. Compare expected host activity and recent timestamps. A stopped client and an idle client can look alike. Check plugin loading, callbacks, signed input and the selected state path. |
| `local.activity` | Separate timestamped counts for captures, ignores, unpaired inputs, duplicate callbacks, delivery, accepted jobs, recall, emission and injection. Check `last_at` for **each stage**. An abstention is a successful request. A host receipt cannot prove model use. |
| `manual_recall`, `manual_graph`, `manual_status`, `manual_tool_error` | The local MCP relay counts authorized calls and errors under `local.activity`. Manual use can succeed while the automatic observer remains `unseen` or `quiet`. Tool discovery and denied local calls do not count. |
| `local.outbox`, `spool`, `oldest_ms`, `next_at` | Confirm the backlog is moving. `old_queue` flags retained work older than one hour. `delivered` counts receipts including deletes. `accepted` counts receipts with jobs. `stale` suppresses obsolete work. `withheld` never resumes automatically. |
| `latest`, `last_job`, `remote.current_jobs` | Compare source-specific local receipts with visible current heads. Check `current`, `status`, `attempts`, `error` and `learned`. Totals change with grants. A skipped item is a decision. A succeeded job can learn zero facts. A zero active count says nothing about client health or earlier terminal failures. |
| `alerts`, `providers` | Review worker configuration, JEV, native credentials and embedding policy. A held provider waits until the shared probe window. `available` describes recorded state, without a new live call. Do not switch providers or retry all historical failures. |
| `quarantined`, `quarantine`, `problems` | The first two describe malformed source records. `problems` contains local delivery sequence numbers and safe error categories. Keep these two number spaces separate. |
| `clock_skew`, `clock_adjusted` | Correct system time, check lease and expiry state, issue new turn approvals and verify with fresh activity. Do not shift source times or regenerate IDs. |

Doctor does not return message text, a memory packet, secrets, native session or project names. It does return opaque IDs and counts. `why` is deliberately sensitive and should run only in a private terminal.

## Recover delivery

1. Preserve the original host record. Confirm current consent and identity before any delivery. `bun run connect flush "$FILE" "$STATE"` attempts a bounded batch. It respects leases, per-session order, server retry windows and blocked state. It can send **real pending data**. Use it only against the approved endpoint. Inspect status afterward. No timer is required to run the CLI.
2. Timeouts, malformed receipts, lost responses, 429 and transient service errors retain the exact request. Delay starts at one second, doubles with jitter and observes bounded Retry-After guidance. Retry windows are shared by uploaders using this outbox. After 12 attempts a row enters quarantine. Only a verified durable receipt acknowledges acceptance. An intentional skip, terminal rejection and stale revision have separate outcomes. Inspect the authoritative source before any new revision.
3. For `auth_lost` or `grant_denied` stop delivery. Confirm the intended file, binding, grants and proof. Do not sign old events under a different identity. If an administrator deliberately restores access with `bun run connect grants "$ADMIN" "$URL" "$PRINCIPAL_ID" "$SCOPE" read,write,delete`, use only the intended subset of actions. This command **replaces** that scope's actions. Compare the new epoch in doctor. Run `bun run connect reauthorize "$FILE" "$STATE"` only after review. An epoch advance withholds old bodies permanently, including unsent withdrawals. Reissue verified deletion intents explicitly. Revoked credentials remain revoked.
4. For a reviewed integrity-valid delivery in `blocked` or `quarantined` state, `bun run connect retry "$FILE" "$STATE" "$SEQUENCE"` releases only that row. Check `released:1` and flush when due. Corrupt, expired, withheld, rejected or stale bodies cannot be released this way. For malformed source records, correct the native record through the host and deliver the verified current revision of the same identity. This clears its local quarantine marker on capture. Do not fabricate replacement text or edit SQLite by hand.
5. If erasure remains unconfirmed after expiry, outage, grant cutover or backpressure, retain the same state directory. Resolve authorization and run `bun run connect erase-session "$FILE" "$STATE" "$SESSION"` again for that exact approved session. It renews ID-only deletion intents, fences late writes, and works in batches. Check all pending and unconfirmed counts, then verify the relevant source is absent from a fresh authorized graph and request. The local fence alone does not prove remote erasure.

The outbox uses a separate `connect-v1.sqlite` with WAL and FULL synchronous mode. It holds up to 8,192 pending bodies or 32 MiB, reserving another 256 rows and 1 MiB for deletes. Backpressure needs host-side custody. Source fingerprints, erasure fences, reply parent IDs and local activity totals survive body expiry. A delayed reply can still be checked against its original evidence after a placement expires. No packet text is cached.

Acknowledged, stale, rejected and intentionally skipped bodies are cleared immediately. Unsent payloads default to a 30-day local lifetime. The last explicit `retention_days` setting supplied by the host persists across opens, including CLI commands. Set it to a number from 1 to 90 and verify it in local status. To restore the default, explicitly set 30 and reopen the host. Every claim checks expiry. Maintenance also runs when blocked, on open and during status and flush work. A stopped process cannot enforce a wall-clock purge. Hermes schedules work at the next retry or retention deadline while loaded. Other hosts require a callback or operator maintenance. Local receipt history is capped at 1,024 and source quarantine markers at 512. These are logical removals. Secure the filesystem, WAL, backups and original host history separately.

If Hermes cannot start the installed bridge, it retries with jitter up to a 15-minute interval while the local store exists. Host callbacks do not interrupt failure backoff. A later successful flush increments `bridge_recovered`, even if the remote authority remains offline. That counter does not prove a successful upload. On an idle, healthy store the thread sleeps until new work or a maintenance deadline.

## Keep an existing agent

Prefer a separate canary binding for initial trials. Private graph continuity for an existing non-admin agent uses **both** its existing machine credential and the workspace administrator. Stop the old adapter with approval. Review old outboxes separately. Do not copy credentials or upload pending work into a new state directory.

```sh
bun run connect upgrade "$ADMIN" "$LEGACY_FILE" "$NEW_FILE" "$URL" "$HOST" "$SHARING"
bun run connect doctor "$NEW_FILE" "$NEW_STATE"
```

Legacy files contain `url`, `token` and either an `agent_id` or both `principal_id` and `credential_id`.
For example, check a Hermes key with `bun run connect doctor "$LEGACY_FILE" "$CHECK_STATE" hermes`.
Use a fresh private directory for `CHECK_STATE`. Discovery must return legacy mode and match every
stored identity, including a workspace ID when present. Compare the returned agent with the
expected profile. A mismatch or partial pair blocks the upgrade. Keep the old file unchanged.

When the legacy file has no agent ID, only diagnostics and upgrade can resolve it. This does
not allow ordinary capture, flush or plugin activation with a missing agent ID. After a lost
upgrade response, `--finish` checks the saved binding and new proof even if the old token was
already revoked.

Select the policy corresponding exactly to the agent's existing scopes. The service requires one active nonbrowser machine key and no queued, running or retrying work for that principal. It preserves the exact grants and original source history. The agent prepares fresh token and proof digests at `POST /v1/memory/connector/prepare`. Within ten minutes the administrator approves the same `agent_id`, `principal_id`, `credential_id`, `token_hash` and `connector` object at `POST /v1/memory/connector/upgrade`. Grant or reset changes invalidate preparation. Commit revokes the old machine key atomically. Keep both files private during reconciliation. On lost acknowledgement repeat the same command with `--finish`. Never generate another pair to resolve uncertainty.

Upgrade does not reprocess history. Legacy credentials remain compatible with the legacy API. Old client configuration on a new adapter requires explicit owner pairing, restricts writes to private capture on a compatible service and withholds automatic evidence without v1 confirmation. An old Claude `outbox.sqlite` is only detected by name. Review it while stopped. Do not run both observers.

## Review a stopped Hermes v1 journal

Obtain permission before stopping any writer, backing up real state or reviewing history. Rehearse on the supplied synthetic tests first.

```sh
python3 -B tests/hermes-plugin.test.py
python3 -B plugins/hermes/review.py --stopped-copy "$REVIEW/native-copy.sqlite" \
  --outbox-copy "$REVIEW/legacy-copy.sqlite" --retention-days 30
```

Use a consistent offline SQLite backup with committed WAL pages included. Keep a verified protected original and make separate, standalone mode-0600 copies in a mode-0700 directory outside the checkout. Never use a live database or point the command at a directory containing active sidecars. The reviewer refuses common live names, links and sidecars. A renamed file cannot prove that writers were stopped.

Use copies from the same profile and cutoff. `candidate_heads` counts the remaining local communication candidates **before** resolving mismatches, consent or outstanding platform changes. Compare `matching_current_heads` with `changed_heads`, `missing_heads` and `unverified_heads`. A reused UID, known platform edit or platform deletion, or a closed session is reported separately. Malformed edits block the previous candidate when the journal identifies it. If `quarantined_without_identity` is nonzero, review those rows first. They may change any of the counts. Zero-valued categories may be absent.

The read-only process classifies pending snapshots locally and emits aggregate counters and up to 32 quarantine sequence numbers. Ordinary JSON remains literal text. Only native sentinel-encoded parts are projected. Compare total snapshots with unique current identities. Separate tools, empty calls, wrappers, controls, malformed rows, earlier revisions, archived sessions and deletes. Reconcile native heads, platform overrides, pending edits, tombstones, receipt IDs, retention debt and privacy before deciding anything. A matching row establishes neither the sender nor consent. Review ambiguous rows locally. No mark, export, replay, history deletion or automatic retry is performed. Any selected recovery or cleanup is a separate authorized operation. Keep the old observer and any journal triggers disabled through their supported maintenance procedure before enabling the replacement. The new connector starts with fresh turns.

## Roll back or uninstall

- Record `bun run install:client status "$HOST"` and the previous revision. `stage` verifies a content-addressed release and selects it on first install. For an upgrade, stage the new source, stop that adapter normally, verify the revision and run `bun run install:client use "$HOST" "$REVISION"`. Check status, then restart. For compatible client rollback select the recorded older revision the same way. Verify the same host layout and pinned Bun. Extra files and missing entries fail verification. The installer allows owner-controlled Python bytecode caches for shipped Hermes modules. They are outside the source checksum. Checksums detect local corruption and do not authenticate a distributor.
- Rehearse server migrations on an isolated restored backup before cutover. Keep the old service off newer writable data. An older service may ignore capture proof, privacy, dependency and deletion controls. A service rollback needs a stopped, consistent backup plus reconciliation of later writes, revocations and withdrawals. Never restore a stale key or forgotten evidence. See [operations](operations.md) and [Worker recovery](cloudflare.md).
- To disconnect, pause and reconcile any requested deletions before revoking access. Disable the host plugin normally. For `paradev` or `hermes` use `bun run install:client unlink "$HOST"`. This removes only the owned link. Set the correct `HERMES_HOME` first. For Claude Code stop using the launcher and `--plugin-dir`. Remove any separately installed copy through the host. For Codex remove `atlas-memory@the-atlas` with `codex plugin remove`, then `codex plugin marketplace remove the-atlas` if nothing else uses it. Stop portable subprocesses and remove any explicit MCP entries.
- Revoke the intended credential and verify denial. Preserve the local state privately until legal retention, outstanding withdrawals and rollback have been resolved. Then remove only that installation's files and private settings through the owner's approved data-removal process. Unlinking leaves the remote graph intact. Avoid rolling back to an observer that previously stalled or admitted unsupported records.
