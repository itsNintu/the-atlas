# Atlas Connect v1 verification

**The hosted service is active.** See [hosted service verification](#hosted-service-verification) for production coverage.

## Hosted web apps on 26 December 2026

The [hosted release](https://github.com/itsNintu/the-atlas/commit/f07c931224369c19719cf27b580d133db9a76d7a)
passed [CI](https://github.com/itsNintu/the-atlas/actions/runs/51907552859).
The live check matched the Connections and graph assets, signed-out status,
MCP challenge and OAuth discovery documents. Both ChatGPT and Claude callback
registrations reached the Atlas consent page and the redirect to Creator sign-in.
No personal account, access grant or production message was used.

The [isolated Worker check](../tests/worker-hosted.ts) covers the rest of the
flow with synthetic identity and provider responses, including saving a note,
retrieval and citation from both apps, restart, correction, withdrawal, token
rotation and revocation. A simulated client cannot verify a particular plan,
administrator policy or actual model tool selection in either web app.
See [release checks](cloudflare.md#hosted-connections).

Local checks used disposable Linux homes, real on-disk SQLite and synthetic communication on 13 December 2026. The installed agents issued real requests to local test endpoints. The fixtures supplied the extraction decisions, model responses and vectors. No private history, production authority, external inference or live account was used. See the [host matrix](connectors.md#choose-a-host) and [recovery guide](connector-recovery.md).

## What crossed the boundary

[The shared run](../scripts/test-universal.ts) staged five installations, used two workspaces with overlapping names and reopened the Atlas database twice. Each probe inspected the **request reaching the receiving host**. A deterministic ACP responder could see only the evidence on that request. It echoed source, speaker, occurrence and confidence in the reply. This tests transport and grounding. Language understanding and answer quality need a separate model run.

- A Hermes owner preference reached Paradev, Claude Code, the installed Codex callback fixture and a portable stdio process. A source question returned the same supported fact. An unrelated question elicited abstention.
- A new Paradev project decision reached Hermes. A private project remained usable on its origin and absent in Hermes. The other workspace received nothing.
- A second host corrected the preference. A third supplied a later state change. The resumed ACP chat distinguished the mistake from the earlier valid state, reported the change, then answered the former and current questions separately.
- Revocation removed Claude's shared evidence. Withdrawal removed the three linked sources and their dependent replies. The resumed and fresh ACP chats abstained. The fresh request contained none of the withdrawn values. Hermes and the portable process also received nothing for that question. The two independent facts survived.
- The run recorded 42 durable events, zero duplicate identities, 11 forgotten events including dependent replies, zero unfinished or failed jobs and two surviving facts. No event body contained an injected packet. Every transmitted evidence block fit 700 tokens including framing.

Atlas cannot retract text that already reached a user, a host's native history, an upstream model or a backup. A previous answer can remain in a resumed host conversation. Use a fresh session to verify absence independently of native history.

## Installed hosts

| Surface exercised | Local observation | Boundary still required |
| --- | --- | --- |
| Paradev 2.0.16 and bundled `pdev` 0.2.5, ACP v2 | 17 requests, 18 unique accepted messages, seven injected turns, two tabs and worktrees, one actual cancellation, two delayed deliveries recovered, zero unauthorized placements or replay. Resume, fork and permission-gated source review passed. | Authenticated [composer integration](../plugins/paradev/README.md) or attended approval. No stock UI owner signal was verified. |
| Hermes source `caafe5389ae` and plugin 2.0.0 | Real plugin manager, gateway dispatch, persistence and request middleware. Five placements, six excluded turns, zero placements for 12 untrusted cases, one quarantine, interruption recovery, edits and deletions. A separate installed agent loop made three HTTP requests including a read-only tool continuation. Its two messages were accepted. | Pair the exact sender and chat. CLI needs approval. Platform edits and deletes require native callbacks. No live chat service was contacted. |
| Claude Code 2.1.346 and plugin 1.1.0 | Eleven requests, eight accepts, three authorized turns including a Read continuation, zero unsigned recalls and no previous packet on the next prompt. Unconfigured, offline and recovery cases passed. | A ticket and the approved Messages path for transient placement. Hooks alone cover eligible capture. |
| Codex 0.177.4 | Real CLI installation, list, removal and invocation of installed hooks in a test home. Three accepts and one placement. Child, late, duplicate, interrupted and wrong-observer cases exercised. | This callback fixture does not establish hook trust. The next row for Codex exercises actual host invocations. |
| Claude Agent ACP 0.107.0, protocol v1 | Eight requests, four accepts and one placement with a synthetic composer. Zero unauthorized placements. | Load the inner plugin and approved transport at launch. |
| Codex ACP 2.1.0, protocol v1 | Five requests including four primary requests. Fresh unreviewed installation yielded zero accepts and placements. After attended review of just `UserPromptSubmit` and `Stop` in a disposable profile, four accepts, one placement and zero unauthorized placements. | Reviewed hooks and an authenticated HTTP Responses gateway. No trust setting was copied to another profile. |
| Portable Bun example, stdio and MCP | Executed the installed client with no native host dependencies. The explicit MCP relay enforced a session and project grant. | An integrating host supplies trusted lifecycle events and inserts the packet. MCP alone gives explicit lookup only. |

The separate [explicit MCP test](../scripts/test-claude-mcp.ts) used the installed Claude CLI, a staged stdio server and no capture hooks. Across five model requests, the approved session discovered three read tools and received one real recall result. After withdrawal the resumed CLI advertised zero Atlas tools and made no further lookup. Its own history still included the previous result. A new session contained no such evidence. There were zero Claude event uploads in this test.

[The runtime test](../scripts/test-paradev-runtime.ts) used the real `AcpAdapter` source from a separate, older Paradev checkout (`be0a351de3`) and the installed `pdev`. An initial agent-only test exposed a gap. The runtime suppressed informational notifications and did not list the extension command. A terminal-initiated check then matched the intended tab using a typed `/atlas-session` command with zero model requests. The staged CLI resolved the reference once. The runtime received the expected scripted reply on a separately attested question. Across three model requests, including an unsigned negative and a resumed turn, four messages were accepted and one placement confirmed. The new fact reached a Hermes client. The installed host bundle was inspected separately. The desktop window and its input handling remain unverified.

The installed Paradev catalogue also names other agent launches. A listing or wrapper is insufficient evidence of an installed agent, account access or a working lifecycle. The marketplace validation checks the review skill. It does not connect a composer. No release tag was created.

## Reproduction

The starting revision `0b7ad3b` passed 253 tests with 2,795 assertions on Bun 1.4.4. The December 13 candidate passed 450 tests across 73 files with 5,720 assertions. The [release checks](#hosted-service-verification) include subsequent compatibility fixes. Type checking, all eight disk-backed E2E checks, the Python provisioning test, 13 Hermes tests and eight browser checks passed. A clean source export with a new home installed 47 packages from the frozen lockfile and passed the smoke test, type check and the setup guide's disposable example.

Both Claude manifest validators passed in strict mode. The directory check advises a listing icon, network host declaration and published installation line. The deployment origin is selected locally and the release is unpublished. Paradev validated the review package without errors in normal mode. Strict release validation needs a matching release tag.

Use a clean trusted source tree and the [pinned Bun shell](connectors.md#development-smoke-test). Keep local service and model settings out of the test environment.

```sh
bun install --frozen-lockfile
bun run check
bun test
bun run test:e2e
python3 -B tests/hosted-provision-agent.test.py
python3 -B tests/hermes-plugin.test.py
bun run test:connect
bun run check:public
bun run check:public --include-new
bun run bench:connect
bun run build:cloudflare
bun run test:connect-worker
```

The last two commands use Wrangler's dry-run output and local `workerd`. The candidate bundle was 2,858.63 KiB gzipped. The deployed build measured 2,859.20 KiB gzipped in the local dry run. The fixture denies Internet access, verifies 31 populated tables, checks migration replay, removes the test migration key and reopens Durable Object storage four times. It exercises both tenants, enrollment, revision fencing, grant changes, cancellation, reauthorization, session erasure, revocation, recall, confirmation, correction and withdrawal. On the final restart, real alarms process queued work through a fixed loopback responder. Two jobs succeeded and a programmed 429 left a third in retry with zero attempts consumed.

The pinned runtime 1.20260820.1 used compatibility date 2026-08-20. The same checks passed at the configured date 2026-08-27 on local `workerd` 2026-12-07. To verify that date, run `bun run test:connect-worker --runtime "$WORKERD"` with the absolute path of a trusted compatible binary. Initially a later idle alarm delayed two new jobs by 5,027 and 5,024 ms. After allowing fresh writes to advance it, both reached the expected state in 81 ms in one repeat on the newer runtime. These are individual local observations with a 75 ms polling interval.

[A second run with installed hosts](../tests/worker-hosts.ts) used the same local Worker, real alarms and the direct HTTP integrations with [programmed providers](../tests/native-provider-fixture.ts). The installed Hermes agent made three requests, Paradev ACP five and Claude Code two. The portable client made four queries. We checked the received packets in both directions, abstention, source attribution, correction from Claude and withdrawal from the portable client. All three native clients drained their queues without quarantine. The withdrawn correction still had a successful historical job, with zero current learned facts. The independent project decision remained available. These observations include no live model judgments.

With the Playwright Chromium runtime available, run `bun run test:connect-ui` and the [browser checks in CI](../.github/workflows/ci.yml). Local Chromium 155.0.8059.84 exercised desktop and mobile source inspection, scoped job status, correction, restart, withdrawal and revocation. Browser sign-in and callback checks use test identities and intercepted responses. The exercise does not attest to a production identity provider.

### Additional prerequisites for installed hosts

Set these shell variables to **absolute paths**. `HERMES_PYTHON` must run the installed Hermes source and dependencies. `HERMES_SOURCE` is the package source tree. `HERMES_PACKAGES` is its dependency environment's `site-packages` directory, or an empty argument for a self-contained Python environment. Use the real `PDEV`, `CLAUDE` and `CODEX` executables. Use each installed ACP package's `dist/index.js` for its entry. Avoid account launchers, shell aliases and wrappers that hard-code profile paths. The tests supply new homes, loopback endpoints and disposable credentials. They require local listeners and child process pipes. They never need sign-in.

```sh
bun run test:hosts "$HERMES_PYTHON" "$HERMES_SOURCE" "$HERMES_PACKAGES" "$PDEV" "$CLAUDE" "$CODEX"
bun run test:connect-worker --runtime "$WORKERD" --hosts "$HERMES_PYTHON" "$HERMES_SOURCE" "$HERMES_PACKAGES" "$PDEV" "$CLAUDE"
bun run test:acp "$CLAUDE" "$CLAUDE_ACP_ENTRY" "$CODEX" "$CODEX_ACP_ENTRY"
bun run test:paradev-runtime "$PARADEV_CHECKOUT" "$PDEV"
bun --no-env-file scripts/test-pdev.ts "$PDEV"
bun --no-env-file scripts/test-hermes.ts "$HERMES_PYTHON" "$HERMES_SOURCE" "$HERMES_PACKAGES"
bun --no-env-file scripts/test-hermes-loop.ts "$HERMES_PYTHON" "$HERMES_SOURCE" "$HERMES_PACKAGES"
bun --no-env-file scripts/test-claude.ts "$CLAUDE"
bun --no-env-file scripts/test-claude-mcp.ts "$CLAUDE"
bun --no-env-file scripts/test-codex.ts "$CODEX"
```

The optional Paradev runtime check needs `PARADEV_CHECKOUT` pointing at a trusted checkout with `packages/chat-runtime`. It bundles the adapter in a temporary directory. If the checkout lacks installed dependencies, append the absolute ESM entry paths for that revision's `zod` and `marked` in that order. The local run used cached 4.6.6 and 17.0.6. No application installation or live profile is needed.

For an optional v1 recovery rehearsal, set `JOURNAL_PY` to an absolute path to the reviewed, trusted legacy `journal.py` **code**. Run `"$HERMES_PYTHON" -I -B tests/hermes-recovery.py "$HERMES_SOURCE" "$HERMES_PACKAGES" "$JOURNAL_PY"`. The test creates its own synthetic profile and loads those installed libraries. It takes no database path. With the original v1 triggers, it classified 15 pending snapshots, matched six current candidate heads, excluded the archived session and quarantined one malformed revision. A second review produced the same counts, zero delivery attempts and an identical file digest.

To exercise reviewed Codex hooks, append `--review-codex` to `test:acp` in a terminal. Inspect the displayed temporary profile and both exact commands under `/hooks`. Approve only those two synthetic Atlas callbacks, then exit normally. Stop if a different command or account appears. The review runs with `--no-daemon` so maintenance cannot recreate the temporary files after the fixture removes its profile. Never authorize a real profile to obtain a test result.

## Measurements and regressions

[The benchmark](../scripts/benchmark-connect.ts) asserts exact selected source sets, token counts, outage behavior and grant removal. [The fixed corpus](../tests/recall-matrix.ts) has 38 questions. Fifteen positive queries selected all 16 expected sources with no extras. The other 23 abstained. One paraphrase used a controlled two-dimensional test vector. The other lookups used lexical and graph evidence. Nonempty packets used a median 189 tokens and at most 365 of 700. Separate tests exercise 12 synonymous or numeric relations, deliberately colliding vectors, speakers describing other people, contradictions and historical corrections. This small developer-owned set cannot estimate general recall quality.

Nearest-rank measurements from one run, in milliseconds, include local HTTP and client processing. The fresh-process measurement also includes provisioning, one event and deterministic digestion. The client subprocess measurement uses a warm server.

| Operation | n | p50 | p95 | p99 |
| --- | ---: | ---: | ---: | ---: |
| Full fresh process | 10 | 366.13 | 395.02 | 395.02 |
| Installed stdio process | 32 | 29.76 | 32.18 | 32.94 |
| Confirmed nonempty recall | 90 | 2.88 | 5.12 | 5.71 |
| Abstention | 138 | 0.75 | 1.52 | 2.53 |
| Nonempty during backlog delivery | 32 | 11.68 | 18.94 | 28.08 |

The 8,192 pending events covered 32 conversations and 3,881,898 serialized bytes. Delivery with interleaved recalls took 8.21 seconds. All 8,192 reached durable intake with zero duplicates and all 8,192 still awaited digestion, as expected with the worker stopped. The local queue was empty. Single observations for full-backlog doctor and an offline HTTP 503 were 40.31 and 0.33 ms. These numbers exclude remote providers, hosted cold starts and real network conditions.

| Initial failure or risk | Check on this candidate |
| --- | --- |
| The old Hermes decoder converted ordinary JSON into dicts and lists. Both caused type errors in text matching. | [Python tests](../tests/hermes-plugin.test.py) preserve literal JSON, honor native sentinel encoding and exercise 10,000 stopped-copy rows. A malformed record is isolated. [Recovery](connector-recovery.md#review-a-stopped-hermes-v1-journal) is a read-only review with no automatic replay. |
| Empty tool calls, scheduler scaffolding and controls could reach admission. Older generated records could still change a claim. | [Service tests](../tests/generated-events.test.ts) reject 16 negative classes before events, jobs or inference and keep nine positive speech controls. Historical evidence, complete packets across long text, aliases, changes and raw retention are checked. [Re-embedding](../tests/migration-embeddings.test.ts) checks support again. |
| A transcript could miss a prompt or split a partial reply. Direct hook context survived into a later Claude request. | [Cursor tests](../tests/claude-code-plugin.test.ts) cover partial lines, already appended anchors, late Stop, exact repeats, malformed UTF-8, compaction, interruption and resume. A request-scoped transport and [continuation checks](../tests/transient.test.ts) bound the lifetime of evidence. No conclusion about specific historical gaps is implied. |
| Lost acknowledgements, simultaneous writers and retries could mask missing work. | [Outbox tests](../tests/outbox-recovery.test.ts) kill the sender after commit, reopen WAL, overlap eight writers and five flushers, test poison isolation, 429 backoff, the 32 MiB cap and deletion reserve. [Clock](../tests/connector-clock.test.ts) and [erasure](../tests/connector-erasure.test.ts) tests exercise retention during blocked delivery and unconfirmed withdrawal. |
| Framing, large candidates, unsupported lineage or a stale source could invalidate a decision. | [Dense fixture](../tests/curation-frames.test.ts) exercised six atoms and four candidates in 24 bounded reconciliation calls, with at most 3,766 native text tokens under the 4,096 input budget. An irreducible input fails explicitly. [Service tests](../tests/service-inference.test.ts) exercise real HTTP with programmed Responses, JEV and embedding outputs including 429, malformed results, model mismatch and hold behavior. |
| A green endpoint could hide a stopped observer or revoked grant. | [Doctor](../tests/connector-doctor.test.ts) separates intake, processing, learned support, placement, local delays, blocked credentials and provider state. [Owner controls](../tests/owner-controls.test.ts) and [answer receipts](../tests/answer-lineage.test.ts) exercise scope, second-tenant isolation, authority, deletion and stale replies. |
| An unsupported parent could surface through a summary. Grant restoration could resume automatic reads on an old client. | [Lineage tests](../tests/derived-authority.test.ts) exercise support, demotion, restoration and time limits across three levels. [Delivery checks](../tests/answer-lineage.test.ts) require explicit local renewal after grant restoration, including during embedding, before placement and on an existing MCP approval. |
| A manual MCP message could lose origin flags, a trailing fragment or its source boundary. | [MCP tests](../tests/mcp.test.ts) exercise full-input exclusion, Unicode, redaction before splitting, exact thread and message IDs, ownership of aliases, growth after shortening, deletion and rollback on the second fragment. Local Durable Object storage also passed the multipart checks and batch rollback. |
| Slow query embedding could lose a directly supported answer. | [Deadline tests](../tests/connector-deadline.test.ts) and [HTTP tests](../tests/service-inference.test.ts) cover independent waits, cancellation during a partial response on both transports and recovery. With a programmed 2,200 ms response, confirmed recall took 914 ms on the pinned Worker and 911 ms at the configured compatibility date. These are individual local observations. |
| The answer could change after Hermes received evidence. | [Placement tests](../tests/hermes-bindings.test.ts) reopen the service between processes, exercise concurrent callback attempts and withhold delivery after deletion, pause, loss of access, outage, platform mismatch or deadline expiry. |
| Edits could inherit sharing and a callback could switch projects. | [Project tests](../tests/connector-projects.test.ts) check that each revision needs an explicit sharing choice and a stable reply parent. Worktree switches cannot claim approvals, sources or placements. Unlabelled calls stay out during a project pause. [Withdrawal remains possible](../tests/connector-outbox.test.ts) after a lost acknowledgement, pause and restart. |

## Hosted service verification

On 26 December 2026 the Companion and Connect release
[`9db7974`](https://github.com/itsNintu/the-atlas/commit/9db7974956a98bc0344c40606d776aaa3a02556c)
went live at [atlas.creator.gg](https://atlas.creator.gg/brain). The active
Worker version was `4cf031da-20d0-4510-87c7-201131371b5e`. All seven public
assets matched, health returned 200 and anonymous connector discovery
returned 401. Twelve configured agent credentials passed discovery, scope
and guest withholding checks. The hosted service reported its direct API
and JEV routes ready. Historical job failures were still visible. No
production test conversation was inserted.

### December 14 service checks

On 14 December 2026, Cloudflare deployed `e61af2d` as Worker
`feaf42b9-a2d3-45c5-9663-a7227458caf3` at 100%. The release kept the same SQLite
namespace, compatibility date, runtime flags, migration tag and named secret bindings.
Traffic switched at 00:56:28 UTC. The previous client script was still served at
01:01:28. Authenticated discovery returned the new protocol by 01:01:34, and the
new client script matched by 01:01:41. These observations bound the transition.

- Seven assets matched the release byte for byte. Signed-out Chromium checks passed at
  390 and 1,440 pixels. This did not exercise a new Creator sign-in.
- All 13 existing credentials returned the expected agent, principal, workspace, legacy mode
  and readable scopes. Job lists and source-backed graph samples succeeded. Wrong-agent
  graph access returned 403 and unauthenticated discovery returned 401. The automatic MCP
  list contained only recall, graph and status. A larger graph sample contained 60 edges,
  all with sources. Both providers reported available. No jobs were queued, running or
  waiting to retry. Historical failures remained visible.
- No test message was written to the production brain. No adapter was upgraded, no credential
  was rotated and no journal was replayed. Availability counters do not measure extraction quality.

The service release passed 452 Bun tests across 74 files with 5,739 assertions, type
checking, eight on-disk E2E checks, eight browser checks, Python provisioning and Hermes
tests, the public scan and the connector smoke test. The five-host run on the release
reproduced the 42 durable events, zero duplicates and 11 withdrawals above. On local
workerd with installed hosts, two jobs succeeded and a programmed 429 put one in retry.
These runs used loopback responses and synthetic input.
A separate local upgrade rehearsal used the previous release's Worker and schema and
80,000 synthetic events on SQLite. The stopped synthetic database backup passed integrity
and foreign-key checks. After upgrading, legacy discovery still counted 80,000 jobs.
The application accepted ordinary speech and rejected a tool-only placeholder. The check
used local workerd with the deployed compatibility date. It did not export production data.

### Client compatibility follow-up

The original client could inspect seven existing credentials. The other six used a principal
and credential ID pair without an agent ID. After the client fix, staged Hermes and Claude
Code binaries verified all 13 through read-only discovery with separate temporary state.
The service bundle stayed byte-identical in the local dry run. No live agent was upgraded.

[Upgrade tests](../tests/connector-upgrade.test.ts) cover the two formats, identity conflicts,
incomplete pairs, offline discovery, missing proof and recovery after the previous key expires.
A clean checkout passed 456 Bun tests with 5,829 assertions, eight E2E checks and 14 Python
tests. Both the five-host run and the local Worker run with installed hosts passed again.

### Portable client distribution

Run `bun run pack:clients /private/path/atlas-connect.tar.gz` in a trusted checkout with
Git supporting `archive --add-virtual-file`. The packer reads the commit identified by
`HEAD`. Compare the reported SHA-256 through an independent trusted channel before extracting
in a fresh private directory. The archive includes its original Git revision. With the full
checkout, run `bun run test:connect --client-root "$EXTRACTED/atlas-connect-v1"` to exercise
the extracted client against a disposable local service.

[The package check](../tests/connector-package.test.ts) staged all five hosts in a fresh
home without installing packages, activating links or using account data. It checked missing
sources, symlinks, unrelated tracked files, uncommitted edits, no overwrite and two identical
outputs. Calling the installer from a parent directory originally changed the version
because Bun included the working directory in module comments. The installer omits those
comments and all five hosts retained the same revision across working directories.
The extracted portable example reached the loopback service. Enrollment, pause,
resume, duplicate detection, session erasure, grant withdrawal and revocation passed.

## Subscription worker with two clients

On 26 December 2026 two separately enrolled Connect clients exercised a
fresh loopback workspace with Bun 1.4.4, read-only subscription OAuth,
`gpt-6-luna`, `jev-1.14.0` and embeddings disabled. The
[trial](../scripts/test-connect-subscription.ts) learned three synthetic
messages. It confirmed five reads and three abstentions, followed up on
a citation, isolated a private assertion, corrected a shared choice and
withdrew both its sources. Revocation blocked a pending delivery. The run
used nine subscription calls and five JEV calls. An earlier run exposed
a lookup miss when the provider stored the occasion in the predicate and
the requested item in the value. The [preference checks](../tests/recall-qualified-preference.test.ts)
cover the combined claim, distinct occasions, exclusions and negative
statements.

Use the paths to an existing read-only subscription sign-in directory and
the protected JEV configuration file. The first command checks configuration
offline. The second sends synthetic test material to both providers.

```sh
bun --no-env-file scripts/test-connect-subscription.ts --subscription-check "$SIGN_IN" "$JEV_FILE"
bun --no-env-file scripts/test-connect-subscription.ts --subscription-service "$SIGN_IN" "$JEV_FILE"
```

### Private messages through Hermes

On 26 December 2026 the [installed gateway check](../scripts/test-hermes.ts)
used Hermes `3158e0779ad`, Python 3.14.9 and temporary Linux profiles.
It withheld evidence on all 18 untrusted inputs, including a thread in
an approved private chat and five explicit machine labels. It also
checked six exclusions, interrupted delivery, edits and deletion.
The [conversation loop](../scripts/test-hermes-loop.ts) made three
requests to a local endpoint and accepted two messages. Only the
authorized turn received evidence. Tool output stayed out of storage.

A separate run connected two disposable Hermes profiles through the
installed gateway hooks and a fresh Atlas workspace. The worker used
one real JEV request and three subscription requests. One profile
introduced a synthetic preference. The second received the right
answer with a single matching source and retained it through a tool
continuation. A different sender received nothing. Deleting the source
removed the claim and its delivery link. A fresh session then received
no answer. This exercise used the [host harness](../tests/hermes-host.ts)
and the provider checks from the subscription trial above. It sent
no messages to a chat service.

The same plugin revision `1.1.0-1eae70b7f3dc323b` loaded on two
verified private-message profiles. Both passed proof and grant checks
against the same local workspace. This verifies configuration and the
test workflow. It does not measure subsequent live conversation traffic.

## Open release checks

1. **Independent API and embedding test.** The subscription tests above used live JEV and Luna with embeddings disabled. A separate run with dedicated OpenAI API and JEV test credentials remains open. `bun run test:connect-native` alone sends no requests and exits 2.
2. **Target integration.** Obtain a reviewed authenticated composer callback or use attended approval per turn. Verify the actual host transport and sender policy before enabling automatic delivery. Verify each new host on an isolated canary before broader activation.
3. **Client traffic.** Measure newly authorized communication in each installed harness. Check intake, supported learning, placement and abstention without replaying previous sessions. A working private-message binding does not authorize a thread, group, bot or another sender.

### Operator-only live provider gate

After explicit approval to incur test traffic on **dedicated synthetic-only accounts**, provide a fresh, owner-only mode-0600 JSON file outside the checkout. Use exactly the fields below. Never pass the values as command arguments or put them in logs.

| Field | Value |
| --- | --- |
| `purpose` | `synthetic-connect-only` |
| `project` | Dedicated OpenAI project ID starting with `proj_` |
| `openai_key` and `jev_key` | Distinct credentials restricted to the test targets |
| `model`, `embedding_model` and `jev_model` | Approved Responses, embedding and bounded JEV model identifiers |

Run `bun run --silent test:connect-native --approved-isolated "$ABSOLUTE_PRIVATE_FILE"`
only for that approved test. [The runner](../scripts/test-connect-native.ts)
creates a disposable local workspace and two portable clients. It sends four
synthetic statements and tests eight answers, including a paraphrase, the
opposite direction, private denial, correction, withdrawal and an independent
survivor. It limits external requests to 64 across the fixed OpenAI Responses,
OpenAI embeddings and TypeSafe JEV endpoints. It reports counters and the last
stage. Only `passed_provider` qualifies. A provider hold, partial run or
`passed_fixture` leaves the gate open. The production service and live chat
accounts stay outside this test.

The service can still extract a memory when JEV is unavailable. Word search
can still answer a question after a query embedding fails. The release check
requires every JEV decision to validate on the requested model and every
query to get a usable vector, including valid cache hits. Index and query
vectors must use the requested model and the same dimensions throughout
the run. A pass alone cannot establish how much the vectors helped.

Run `bun test tests/connector-native-gate.test.ts` for the [local rehearsal](../tests/connector-native-gate.test.ts).
On December 24, 2026, the earlier check accepted programmed HTTP 200 responses
with the wrong JEV model, missing usage, the wrong query embedding model
or inconsistent vector dimensions. The revised check rejected each case.
The compatible fixture still completed all eight answers. No external
provider was contacted in this rehearsal.
