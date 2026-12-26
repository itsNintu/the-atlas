# Cloudflare production and recovery

## Service identity

- Public HTTPS endpoint: `https://atlas.creator.gg`
- Cloudflare Worker: `the-atlas`
- Durable Object binding/class: `ATLAS_DURABLE_OBJECT` / `AtlasDurableObject`
- Durable Object name: `atlas-production-v1`
- Knowledge storage uses one SQLite-backed Durable Object. Identity is checked through the Creator broker.
- Scheduling: Cloudflare cron every minute plus Durable Object alarms for pending work
- Account: the existing Atlas-authorized Cloudflare account (`wrangler whoami` identifies it)

The Worker preserves the existing Atlas API and bundled graph/dashboard. The Durable Object is
the single writer. Do not run the WSL writer against the production brain after cutover.

### Hosted connections

Use [the primary hosted workspace](https://atlas.creator.gg/connect). The app login
broker establishes identity. Atlas stores knowledge only in its own Durable Object.
`/mcp` handles OAuth app requests and enrolled machine clients with separate tool sets.
No desktop process, local inference service or second brain participates in the
hosted notebook and app workflow. The Worker uses a direct, dedicated OpenAI API
project and JEV. A ChatGPT subscription is separate from that API project.

After a release verify the actual `/connect` assets, protected-resource and issuer
metadata, unauthenticated challenge, both approved registration callbacks and
redirect to Creator sign-in. Stop before entering a personal account. The
`test:connect-worker` suite verifies the rest in isolated storage with synthetic
identity and provider responses, including a restart with live grants and a
newly learned claim. Never use production messages for a synthetic rehearsal.

From the matching checkout, run `bun run check:hosted` to compare public assets,
challenge and discovery metadata. Run `bun run check:hosted --registration` once
for a release check that also creates two public client registrations and
short-lived sign-in transactions. It stops at the Creator redirect, never uses a
personal account, and reports only check names. These checks target production
and are deliberately separate from the isolated test suite.

Run `bun run check:hosted-browser` with Playwright Chromium installed. An empty
browser checks the public app guides, copy action and graph round trip at three
screen widths. The check relays only anonymous GETs for the expected Atlas
pages, assets and signed-out status. It never follows a sign-in link. It also
checks what the browser actually runs, since an edge service may transform a
document requested with `Accept: text/html` while leaving API downloads alone.

Atlas requests `no-transform` for every HTML document. The edge can still
inject a script and append a nonce to `script-src` in both the header and the
page. Atlas also sets `script-src-elem` in both places. Browsers supporting this
directive enforce it separately. Consent and sign-in recovery require no
JavaScript. A blocked inline script can indicate edge injection.
An unexpected executable script or network request fails the browser check.
Keep analytics and support tags off this origin. If the parent zone uses
Zaraz, Cloudflare supports a [hostname-specific configuration rule](https://developers.cloudflare.com/zaraz/advanced/load-selectively/)
to disable it for `atlas.creator.gg`.

### Atlas Connect v1

The [hosted service](connector-evidence.md#hosted-service-verification) went live on 14 December
2026. Use [the connector guide](connectors.md) for new clients. A Worker deployment does not
enroll a device or replace an existing observer.
Run `bun run build:cloudflare` for a **dry run only**, then `bun run test:connect-worker` to
exercise the actual dry-run bundle in local `workerd`. The test uses synthetic input, its own
SQLite storage, no Internet access and the earlier of the installed and configured compatibility
dates. It routes all alarm-driven provider calls to a single fixed synthetic loopback responder.
The report includes both dates. Use `bun run test:connect-worker --runtime "$WORKERD"` to check
the configured date with an absolute path to a trusted, sufficiently recent local binary.
Fresh writes advance a later idle alarm. Provider holds continue to apply at claim time.
Never use the deployment or migration
commands below as verification against an existing brain. A protected release needs separate
approval, a verified backup and an isolated rehearsal. Keep clients stopped until discovery
returns the expected protocol, principal, proof status, policy and grants.

The existing schema-2 startup path adds the connector, grant-epoch, event-visibility, delivery
and reply tables and lookup indexes even when the Durable Object serving index is already
initialized. A stopped import carries these records with the source rows. Pending two-party
upgrade approvals are local to the issuing authority and must be repeated. Re-embedding skips
unsupported, expired, excluded and unauthorized statements and rechecks live support before
writing the result. Review skipped counts separately. Re-embedding can disclose data to the
configured provider and requires approval.

### Companion owner access

A Worker upgrade leaves protected MCP connections in guest mode by default.
Neither `THE_ATLAS_MCP_OWNER_AGENTS` nor `THREADATLAS_MCP_OWNER_AGENTS` can
restore owner access on Cloudflare, even if retained by `--keep-vars`. Legacy
clients without protected headers keep their existing grant-based reads.
Enrolled agents still use Connect for capture.

For a trusted host that verifies the person and the private audience,
use a dedicated agent for [manual capture](companion.md#check-the-connection).
Configure `THE_ATLAS_HOSTED_MCP_OWNERS` privately as a comma-separated
list of exact `workspace_id/agent_id` pairs. Bare slugs are ignored.
Leave it unset when no host needs owner access. The setting changes
speaker attribution for protected requests. It cannot grant permissions,
enroll clients or opt previous messages into companion processing.
Have the host confirm the destination and speaker after a deployment
or configuration change. Verify guest isolation with the same credential.
See [companion hosts](contract.md#companion-hosts).

Cloudflare cannot use a Linux subscription sign-in. An enabled Worker
requires its own direct API route and JEV configuration to process memory
jobs. Keep subscription credentials on the machine where the user signed in.

## Release

Run from a verified release checkout on the deployment machine using the pinned Bun runtime.

```sh
bun install --frozen-lockfile
bun run check
bun run build:cloudflare
bun x wrangler deploy --keep-vars
```

`wrangler.jsonc` owns nonsecret model, worker and route configuration. Provider and migration
credentials are Cloudflare secrets, never vars or Git-tracked files. The required provider secret
names are `THE_ATLAS_PROVIDER_API_KEY`, `THE_ATLAS_JEV_API_KEY`, and
`THE_ATLAS_OPENAI_PROJECT_ID`. Set them with `wrangler secret put NAME`, using the established
credential-owner flow; do not copy them into shell history or evidence.

Cloudflare rejects `redirect: "error"`. Provider fetches use `redirect: "manual"` together with
the existing response-status validation, so HTTP redirects are still not followed.

A new Worker version does not necessarily evict a live Durable Object immediately.
[Cloudflare defers updates by default](https://developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/).
Compare a changed asset and an authenticated API response with the release after propagation.
An HTTP 200 on `/healthz` alone cannot establish which version is active. When an immediate
restart is necessary, use the protected operations restart below or a supported Durable Object reset.
`DurableObjectState.abort()` discards in-memory state while retaining SQLite storage.

## Provision an additional hosted agent

The following procedure provisions a **legacy bearer**. For host proof and the narrower
audience choices, use `connect enroll`. To preserve a prior binding see
[the two-approval upgrade](connector-recovery.md#keep-an-existing-agent).

Use the ordinary workspace administrator credential, not a migration/operations token or a
stopped local SQLite database. `scripts/hosted-provision-agent.py` uses Python 3's standard library:

```sh
python3 scripts/hosted-provision-agent.py --url https://atlas.creator.gg \
  --admin-credential /protected/admin.credentials.json \
  --agent example-company --name 'Example company' \
  --credential-file /protected/example-company/credential.json
```

The helper exclusively reserves a mode-0600 file (private current-user ACL on Windows) before
generating the token. Only its SHA-256 digest crosses `POST /v1/memory/agents`; stdout is a
nonsecret receipt. Keep the reserved file after an error and retry the **identical command**:
the same token and idempotency key recover a lost response without creating another principal.
Do not delete the file or issue another key on an uncertain result. Install that exact path in
the new profile's native adapter configuration and reload only that adapter if already loaded.
Verify authenticated neutral recall, wrong-agent denial and existing pending outbox delivery.
The helper never changes adapter configuration or copies another agent's memory/space grants.
It does not need a migration fence, provider secrets, a local writer, or a database migration.

## One-time stopped-snapshot migration

1. Stop `the-atlas.service` and verify it is inactive. Keep the original database and environment
   as the rollback copy. Create a clean snapshot with SQLite's online backup API only after the
   writer has stopped, then run `PRAGMA integrity_check` on the snapshot.
2. Set a high-entropy `THE_ATLAS_MIGRATION_TOKEN` as a Worker secret. While this secret exists,
   source and memory workers and alarms are fenced; API reads and migration routes still work.
3. Run the import against the absolute stopped snapshot:

   ```sh
   read -r THE_ATLAS_MIGRATION_TOKEN < /protected/path/migration.token
   export THE_ATLAS_MIGRATION_TOKEN
   export THE_ATLAS_HOSTED_URL=https://atlas.creator.gg
   bun scripts/hosted-migrate.ts /protected/path/atlas.sqlite \
     evidence/hosted-migration/migration-receipt.json
   ```

   Batch identities and SHA-256 digests make retries idempotent. The script imports raw row tables,
   rebuilds FTS and vector projections, re-embeds memories to the configured model, and compares
   every row count and key digest. It separately verifies reset state, current nonterminal work,
   and the affected session. Public receipts contain counts/digests, never credentials or message
   bodies.
4. `--resume-singletons` retries only initialization singletons before embedding/finalization;
   `--finalize-only` retries embedding/finalization without resending ordinary row batches.
5. Only after reconciliation passes, remove the migration token with
   `wrangler secret delete THE_ATLAS_MIGRATION_TOKEN`, restart the Durable Object through the
   last authenticated restart call before deletion if needed, and verify pending work advances.
   Removing the token disables all `/internal/migration/v1/*` routes and releases the worker fence.
6. Switch native adapter endpoints, reload plugins through Hermes's supported control socket,
   drain eligible communication, then disable the local systemd unit. Do not enable permanent
   dual writers.

An explicitly confirmed `/reset` operation exists only for an incomplete hosted migration. It
calls `storage.deleteAll()`; never use it after production cutover. It does not touch the stopped
source snapshot.

## Health and recovery

```sh
curl https://atlas.creator.gg/healthz
curl -o /dev/null -w '%{http_code}\n' https://atlas.creator.gg/brain
bun x wrangler deployments list
```

The human graph at `/brain` uses **Sign in with Creator Labs**, native Platform SSO and an
HttpOnly Atlas session. Existing API consumers and the developer evidence inspector retain their
migrated per-agent credentials; the browser login does not replace or rotate those credentials.
There is no temporary `trycloudflare` URL, public unauthenticated brain, or Windows/WSL forwarding path.
The existing zone Bot Fight Mode remains enabled; the supported native 1.2.6 client identifies
itself as `Hermes-Atlas/1.2.6` instead of generic Python urllib. Do not weaken zone security for
unrelated callers.

A separate `THE_ATLAS_OPERATIONS_TOKEN` protects post-cutover manifest and Durable Object restart
routes. Keep it in the protected owner flow and read it from the protected local file, never from
Git-tracked evidence:

```sh
read -r OPERATIONS < .private/hosted-migration/operations.token
curl -sS https://atlas.creator.gg/internal/operations/v1/manifest \
  -H "Authorization: Bearer $OPERATIONS"
curl -sS -X POST https://atlas.creator.gg/internal/operations/v1/restart \
  -H "Authorization: Bearer $OPERATIONS" -H 'content-type: application/json' --data '{}'
```

The migration token is not the operations token. Production migration routes must remain absent;
setting a migration token would fence normal background work and re-enable migration endpoints.

If the normal unminified upload hits Cloudflare startup-validation error 10021, the verified narrow
fallback is `bun node_modules/wrangler/bin/wrangler.js deploy --keep-vars --minify`. Invoke the local
entrypoint directly with Bun (not `bunx`, which exited before the API response during the 2026-11-10
activation). Use the supported operations restart above when an existing Durable Object must activate
the newly deployed classifier; this is code activation, not a latency warm-up probe.

For rollback before new hosted writes, stop/disable the hosted Worker, restore the protected
stopped-state database and environment, and start the local unit only if explicitly choosing to
abandon the hosted cutover. After hosted writes, rollback requires a new forward migration of
those hosted deltas; never overwrite them silently with the old snapshot. Keep the original local
unit disabled during normal production operation.

## 2026-11-10 verified cutover

The final stopped snapshot imported in 1,469 idempotent batches. All 50 migrated table manifests
matched: 20,242 raw events, 539 active memories, reset epoch 3, the current nonterminal job set,
and six events for affected session `20261110_114330_3ae9e980`. The hosted database passed
`quick_check` with zero foreign-key violations. See `evidence/hosted-migration/` for nonsecret
receipts; raw message content and credentials are excluded.

The affected session's exhausted user-curation job was retried through the supported jobs API.
Alex's explicit cutover clarification then supplied the company link that the isolated message did
not contain, creating source-linked Paradev interview/offer/work-trial relations without SQL edits.
Company-focused recall now distinguishes company relationships from generic role context.

After cutover, all six native profiles had zero pending outbox events and successful recalls of
1.132–1.473s. A fresh Paradev session made one silent recall at 1.065s; a fresh `Hey` made one at
0.800s with no memory metadata in the visible answer. The local unit is inactive and disabled.
Durable Object restart/recovery passed. An explicit cold Durable Object start may still take 2–3s;
this is distinct from the normal warm recalls measured against the approximately 1.5s budget.
