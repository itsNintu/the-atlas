# Local operation and recovery

## Runtime

Bun 1.4.4 is the verified, recommended baseline on Linux/macOS (Linux is the tested release environment). Windows Bun is not yet a
verified serving target. The runtime uses the pinned tokenizer dependency. `bun install --production
--frozen-lockfile` and `bun start` run source directly. Development tools/tests need a normal install.
Default listener is loopback `127.0.0.1:8787`. Keep it there unless you configure a trusted TLS reverse
proxy. No CORS is enabled. The static UI has a restrictive self-only CSP and uses textContent for
untrusted content. Browser tokens stay in tab memory; XSS and compromised OS access remain threats.

Use `THE_ATLAS_DB`, `THE_ATLAS_HOST` and `THE_ATLAS_PORT` for the local store and listener.
`THE_ATLAS_LOG_REQUESTS=true` logs request ID, method, status and duration without bodies or headers.
`THE_ATLAS_WORKER` defaults to true. Set it to false to disable job processing. This switch
and `THE_ATLAS_EMBEDDING_DISABLED` accept true/false or 1/0, ignoring case and surrounding spaces.
Any other explicit worker value, including an empty one, stops scheduling on both Bun and
Cloudflare and sets `invalid_worker_setting` in status.
Provider variables are in .env.example. CLI adds THE_ATLAS_URL and THE_ATLAS_CREDENTIAL_FILE.
Legacy `THREADATLAS_` variables and existing data/credentials remain usable; see [rename notes](rename.md).
Never share a real .env, database, credential file, or source export in an issue.

### Atlas-native Luna and JEV

For client setup see [connectors](connectors.md) and [operator recovery](connector-recovery.md).
Run `bun run connect doctor FILE STATE` per installed client. The process health endpoint
does not establish a running observer, a successful upload, learning or placement.
Incomplete native service configuration leaves event jobs queued and raises a doctor alert.
Configure direct HTTP embeddings or an explicit `THE_ATLAS_EMBEDDING_DISABLED=true` when no
approved embedding route is available. No command transport runs service memory jobs.
When using direct OpenAI embeddings, Atlas uses the native OpenAI base by default.
`THE_ATLAS_PROVIDER_BASE_URL` selects an explicit embedding base. Only a matching base
receives the OpenAI project header. The direct response must identify the requested
embedding model. A separate `THE_ATLAS_EMBED_URL` uses the Atlas HTTP embedding protocol.

On a Linux VM with its own supported subscription sign-in, select that
route explicitly. JEV requires a separate credential. The Bun service can
use the same private JEV file as the [offline check](companion.md#test-a-subscription-on-a-cloud-machine).
Use an absolute path to a regular, singly linked file owned by the service
user, mode 0600 and at most 4 KiB. It must contain just one
`THE_ATLAS_JEV_API_KEY` assignment. The reader accepts optional quotes and
an optional `export` prefix. Atlas reads the file as data. Keep it outside
the checkout and never source it in a shell.

Run from the installed checkout as the service user. Set `OAUTH_HOME` to
the absolute sign-in directory on this machine. Export the intended
`THE_ATLAS_DB`, listener and owner mapping separately. These commands skip
automatic loading of project environment files and use word search only.

```sh
JEV_FILE="$HOME/.config/the-atlas/jev.env"
export THE_ATLAS_JEV_API_KEY_FILE="$JEV_FILE"
export THE_ATLAS_WORKER=true
export THE_ATLAS_NATIVE_WORKER=true
export THE_ATLAS_OPENAI_ROUTE=subscription
export THE_ATLAS_CODEX_HOME="${OAUTH_HOME:?Set the local subscription directory}"
export THE_ATLAS_OAUTH_READ_ONLY=true
export THE_ATLAS_EXTRACTION_MODEL=gpt-6-luna
export THE_ATLAS_EMBEDDING_DISABLED=true
bun --no-env-file --no-install src/cli.ts worker-check --expect-subscription
bun run --silent test:companion-native --subscription-check "$OAUTH_HOME" "$JEV_FILE"
```

Run `worker-check` with the environment, working directory and user
that will start the Bun service. It checks the settings of a fresh worker
without starting one. Expect `ok: true`, `openai_route: "subscription"`,
`native_route: "oauth"`, `sign_in: "eligible"`, `jev_key: "file"` and
`embedding: "disabled_explicitly"` for the example. An error exits with
code 1. Read `digestion` and `next` for the cause and settings to check.
`--expect-subscription` also requires a pinned route and an absolute
sign-in directory. For the default TypeSafe endpoint the direct JEV
key must have 16 to 2,048 printable ASCII characters without spaces.
A key file has a narrower format. It accepts letters, digits and
`._~+/=-` within the same length range. An ordinary dispatch setting
can be valid and still fail a stricter check. In that case the report
can show `digestion: "configured"` and `ok: false` together. Omit this
flag to check a deliberately configured API worker.

The command reads the selected local credentials without updating them,
opening a database or making requests. In writable mode a sign-in can be
eligible for renewal even though its access token has expired. The check
cannot verify an actual renewal, access, quota, persisted holds or a running
service. `native_route_configured` alone only describes the route settings.
The separate `--subscription-check` inspects just the named files offline
and requires a currently usable token. It can pass even when `worker-check`
reports a conflicting inherited JEV setting. Without the final JEV
path the isolated check uses the worker's credential selection, including
the file setting and legacy aliases. A custom JEV endpoint disqualifies
this use of the worker's key. An explicit file for a trial should contain
a key authorized for the fixed TypeSafe endpoint.

After verifying the route
with the [isolated provider checks](companion.md#test-a-subscription-on-a-cloud-machine),
start the server with the same settings. **An enabled worker can process
queued messages immediately.** For a supervised service, set the exported
variables in the service manager. Keep the working directory and database
path stable across restarts.

```sh
bun --no-env-file --no-install src/server.ts
```

Alternatively, have the service manager supply `THE_ATLAS_JEV_API_KEY`
privately and omit the file setting and the final path on the check.
Choose one source. Setting both variables, even to empty values, leaves
JEV unconfigured. This also applies across the `THREADATLAS_` aliases.
The worker also refuses a JEV key that matches an OpenAI API credential
in its environment, including a legacy setting masked by a newer one.
An unreadable, invalid or removed file leaves new memory jobs queued until
corrected. Atlas rechecks the file before dispatch. Stop the service before
rotating credentials. Cloudflare uses a secret binding for the direct key.

After startup, run the [agent check](companion.md#check-the-connection)
with `--expect-subscription-worker`.
For this setup look for `openai_route: "subscription"`, `native_route: "oauth"`,
`digestion: "configured"` and no provider holds. An exit code of zero
on that check can coexist with queued work. It checks the running
worker's reported dispatch settings. The absolute-path and trial key
checks run separately in `worker-check --expect-subscription`.
If the server reports `jev_required`,
check both the service user's file access and any conflicting variables.

The subscription setting prevents API billing via inherited OpenAI credentials,
including automatic compatible embeddings. For an approved separate HTTP
embedding service, remove `THE_ATLAS_EMBEDDING_DISABLED` and configure
`THE_ATLAS_EMBED_URL`. A subscription supplies no embedding endpoint.
Cloudflare Workers cannot use the Linux sign-in directory.

For direct OpenAI Responses leave `THE_ATLAS_OPENAI_ROUTE` unset, supply
`THE_ATLAS_PROVIDER_API_KEY` or `OPENAI_API_KEY` privately and set
`THE_ATLAS_OPENAI_PROJECT_ID` to the dedicated project. The default base is
`https://api.openai.com/v1`. With the route unset, an API key takes priority
over a sign-in. An explicitly empty Atlas key masks an inherited key.
A blank or unknown route value stops service digestion. Neither transport
falls back to the other after failure. Restart the worker to switch routes.
The native activation and OAuth mode settings require lower-case `true`
or `false`. A worker that has selected a native transport reports
`native_restart_required` if the effective transport, subscription directory
or sign-in mode changes. Check the configuration before restarting.
Do not change credentials, project or endpoints with jobs in flight.

Use status, `companion-check` and Connect doctor to distinguish a missing
credential, unusable sign-in, invalid URL, missing embedding choice and a
temporary capacity hold. `provider_url_invalid` identifies a setting without
printing its value. Use HTTPS or loopback HTTP without URL credentials or a
fragment. API base URLs cannot include a query. Blank or malformed bearer
settings leave work queued. Configuration checks cannot confirm provider
availability. Keep credentials, project configuration and raw responses
out of logs. A `provider_setting_invalid` result names the active setting
in `invalid_provider_setting`. Check for a blank model or effort, control
characters, an invalid embedding switch, a project ID containing spaces or
a nonpositive or fractional `THE_ATLAS_INFERENCE_TIMEOUT_MS`. The native
timeout defaults to 180,000 ms. The subscription route ignores the API
project ID. A disabled embedding route ignores the embedding model.
Remove legacy command settings. Atlas calls the native HTTP
providers directly. Defaults include `THE_ATLAS_CODEX_REASONING_EFFORT=low`,
`THE_ATLAS_JEV_MODEL=jev-1.14.0` and `THE_ATLAS_JEV_CONCURRENCY=4`.

New capture adapters must send only user, assistant and inter-agent
communication. Exclude tool results, task events and execution feeds.
Capture adapters must also suppress automatic Kanban wakes/statuses, delivery receipts, internal
notifications and background-process completion notices rather than relabelling them as user or
inter-agent conversation. Atlas independently rejects their exact native provenance/structural
forms before source/job creation and capture-skips pre-existing notice jobs without provider calls.
Genuine task requirements and agent reasoning are not filtered by broad content substrings.
Notification-only owner demotion uses the documented authenticated/idempotent admission-review
procedure, with reason `automatic_notification_owner_exclusion`; no migration or provider probe is
needed for that deterministic review.

In either OAuth mode the worker pins the subscription account when it
first reads a valid sign-in. It checks again before claiming work and before
native dispatch. A missing or expired sign-in, account change or a rejected
access token can block processing. Renew the **same account** through the
supported local sign-in. A fresh token for that account can resume queued
jobs without replay. If this happens during a claim, Atlas keeps the job,
its position in the thread and its retry budget. The read-only setting
prevents Atlas from refreshing or modifying the sign-in. It does not select
the transport. A read-only worker requires more than 60 seconds of validity.
It stops using a token rejected with HTTP 401 or 403. See the
[isolated diagnostic](companion.md#test-a-subscription-on-a-cloud-machine).

If `native_route_changed` or `memory_configuration_changed` appears on a
job, restore the intended settings and check the reported route. A new
capacity hold detected before a queued native request can produce
`native_circuit_open`. The worker defers these jobs and restores the
attempt. Wait for recovery or the scheduled provider probe. The worker
continues from the same job, so resending the conversation is unnecessary.

**Stop Atlas before replacing a writable sign-in or its configuration.**
The Linux worker checks ownership and permissions of both the directory
and the regular, singly linked credential file. A concurrent external
writer can still race an atomic rename. Use the supported sign-in flow
on the same machine. Do not transfer another profile's credential cache.
Keep writable state on a local filesystem that supports directory sync.
Windows does not have the same permissions or sync checks.

If a refresh was interrupted, Atlas retains an uncertainty marker and
can still use a valid access token. A model rejection or expiry may then
require reconnection. This can happen even after a crash just before sending
the request. Never clear the marker, restore an earlier token or retry the
exchange manually. The worker checks lock ownership and can recover a dead
writer's lock. See [native transport](contract.md#native-luna-transport-and-bounded-jev-admissionrouting).

`THE_ATLAS_JEV_URL` defaults to the supported TypeSafe System One endpoint and may be loopback only for
tests. Each request is one typed decision. Before activation, run one real admission, one graph-
area and one independent relationship request, checking exact response names/types and bounded
latency, then run one direct structured Luna request. With the standard endpoint and model,
the [JEV routing diagnostic](companion.md#test-a-subscription-on-a-cloud-machine)
exercises those three JEV requests. A model mismatch invalidates the response. An
unavailable decision cannot filter evidence or clear a recovery hold.
Keep JEV and Luna credentials out of logs, receipts, task cards and screenshots.
See [the contract](contract.md#native-luna-transport-and-bounded-jev-admissionrouting)
for admission, demotion, reconsideration and current-conversation checks.

Use a private local directory, local filesystem (not network-shared SQLite), and a dedicated OS user
for deployment. Workspace administrators are trusted to create shared grants but are not granted
knowledge access automatically. Local OS/database access bypasses application permissions by design.
Tokens are random high-entropy values hashed with SHA-256, not user passwords needing a password KDF.

## SQLite engine and checkpoint behavior

The release was reverified with Bun 1.4.4 and its SQLite 3.53.4. SQLite documents a rare WAL-reset
corruption race in 3.7.0 through 3.51.2, fixed in 3.51.3+ and backports 3.50.7/3.44.6:
https://sqlite.org/wal.html#walreset . Persistent WAL storage reports the actual engine version and
an actionable upgrade recommendation for a version predating the published fix; this is diagnostic,
not an added startup admission gate. In-memory fixtures do not need a persistent-WAL warning. Use the supported current Bun runtime;
there is no need to replace another project's runtime or introduce an extra database service.

Long-lived external SQLite readers can retain old MVCC snapshots and prevent WAL truncation. API
forget repairs/redacts logical state immediately and attempts a nonblocking checkpoint; the writer's
normal 5000 ms busy timeout is restored afterward. An existing reader may retain the old snapshot
until it closes, just as an earlier API consumer may have retained a copy. The storage test exercises
this on a real file and checks integrity afterward. Do not promise immediate forensic erasure.

## Diagnose / recover

`bun run cli doctor` reports the configured provider, authorized queue counts and storage mode.
`jobs` and `GET /v1/jobs/ID` distinguish queued/running/retry/succeeded/failed/cancelled and safe errors.
An ingestion receipt means data+job were committed, not that extraction completed. Stop with SIGTERM
for graceful shutdown; a SIGKILL leaves durable leases for recovery within the 60-second lease window.
Do not run multiple schedulers on a network filesystem. Multiple local processes share SQLite's
single-writer limit; distributed scheduling/HA is not a claim.

Provider unavailable: set a compatible authorized provider key, restart, run the synthetic probe, and
retry the failed job through the API. Auth/network/invalid-output errors are distinct. Do not replace
model output with fabricated facts to make a job green. Superseded/forgotten revisions cannot be retried.

## Companion store upgrades

Store startup installs the [episode approval tables](contract.md#episode-approvals-and-changes)
and the index on deciding jobs, including on an initialized hosted store.
It creates `memory_curated_speaker_v2` before dropping the earlier
`memory_curated_speaker` index. Building the new index reads existing event
rows. Check time and disk usage on a protected copy before a large upgrade.
These changes do not enqueue old messages, replay history or assign new
approvals to older supports.

For a single-node upgrade, take a [stopped backup](#backup--restore-tested-offline-workflow)
and keep the matching software revision. Avoid running older workers
against a store that has received new decisions. They do not enforce
the new approval records. For recovery, stop writes and verify the
backup with its original software in an isolated directory. Reconcile
later changes, especially erasures, before restoring access. A rollback
to a snapshot alone would lose those changes. Never re-ingest a chat log
to rebuild approvals.

## Backup / restore (tested offline workflow)

1. Stop every The Atlas process using the database. This is important: copying only the live .sqlite
   file while WAL is active is not a safe backup.
2. Keep a protected copy of the database **and** its -wal/-shm siblings if present, or checkpoint using
   SQLite while no server is running. Treat all of them as sensitive, as well as credential files.
3. Copy the complete stopped data directory to a protected destination. Start the service again.
4. Restore to a **new private directory** while the server is stopped. Set THE_ATLAS_DB and the CLI
   credential path to the restored location. Start, run doctor and verify a known source-linked query.
5. For integrity inspection, use Bun's sqlite API or SQLite `PRAGMA integrity_check` on the stopped copy.

Backup restores can resurrect data forgotten since that backup. Operators must expire/erase backups
according to their own policy and propagate a deletion ledger if they later build retained backups.
This release does not pretend to erase provider logs, SSD remanence, remote snapshots or old copies.
API forget immediately redacts application payload/assertion columns, deletes support/orphan fact
rows, uses SQLite secure_delete and attempts a truncating WAL checkpoint. It is logical lifecycle
erasure, not a certification of forensic deletion. Metadata/tombstones/audit/idempotency receipts
(without source contents) remain. Other independently supported sources remain deliberately intact.

## Derived-brain clean-slate reset

For an explicit owner-authorized full reset, use stopped custody and the local privileged command:

```sh
bun run cli reset-derived-brain \
  --db /absolute/existing/the-atlas.sqlite \
  --confirm RESET_DERIVED_BRAIN
```

1. Stop every Atlas process and quiesce capture producers. Take the complete stopped SQLite and
   configuration/credential backup described above before opening the reset command.
2. Fence producer-local pre-reset journals, unacknowledged outbox rows, platform/feedback queues and
   in-memory recall caches without deleting native transcripts or producer configuration. Atlas's
   database command cannot perform that external producer step.
3. Run the command against the explicit existing path. It never creates a missing database. Its
   immediate transaction physically removes all legacy facts/supports and all native derived memory
   scopes, including demotions, graph entities/relations/history, embeddings, FTS/LSH, cursors,
   recall/feedback projections and scheduler focus state. It resets the FTS external-content index
   through SQLite's supported rebuild command.
4. Original `sources`/`revisions`/`memory_events`, heads/roots, account/configuration/grant/binding
   state, idempotency/audit, terminal jobs, non-content curation metrics and reprocess/reconsider
   receipts remain. Existing nonterminal jobs become cancelled with `derived_brain_reset`; no old
   job is retried or replayed. Provider holds remain as availability protection, but stale probe
   leases clear.
5. Inspect the returned exact before/after counts and quick check. `derived_brain_reset_receipts`
   stores the same non-content reset receipt. The operation fails closed on an unclassified table,
   rolls back on deletion/foreign-key failure, and verifies every derived table is empty.
6. Restore the exact normal service environment and start Atlas with its ordinary workers enabled.
   Do not leave a maintenance-disabled worker configuration behind.

Reset generations fence all pre-reset jobs/events from scheduler claims, retry, reprocess, admission
review, reconciliation repair, JEV/Luna prior/recent context, recall freshness and graph processing
counts. A new source revision or new native event belongs to the new generation and processes under
the normal contract; an exact old idempotent/event replay remains a historical duplicate/receipt.
This is physical deletion of active derived rows, not a demotion or a promise to erase retained
backups, provider logs, SSD remnants or already returned consumer copies.

## Upgrade / release

Schema version is PRAGMA user_version=1. Opening a newer schema fails rather than silently downgrading.
Back up before upgrading. No arbitrary compatibility promises or private service dependencies are
hidden in the initial release. Build future migrations with old-database fixtures and restore tests.
Source artifacts are produced by git archive from the release commit; SHA256SUMS verifies download
integrity, not code trust. Use the published prerelease rather than assuming an alpha is production-ready.
