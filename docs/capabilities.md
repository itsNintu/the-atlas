# Capability map

## Hosted connections

[Start in Atlas](https://atlas.creator.gg/connect) · [App setup](hosted.md) · [Authorization contract](contract.md#hosted-connections)

| Surface | Available | Boundary |
| --- | --- | --- |
| Hosted notebook | Opt in, save, review processing and learned counts, retry failures, correct and withdraw. | One audience per notebook. Personal sharing requires existing grants. Original text expires under retention. |
| ChatGPT and Claude web | One remote MCP endpoint with OAuth discovery, consent, PKCE, revocation, optional renewal and current citations. | Custom apps only. No chat capture, transcript import, marketplace listing or tool-initiated writes. |
| Grok Bot | OAuth with two exact HTTPS callbacks and one private space per connection. | The user chooses an existing authorized agent or notebook. Shared Personal and Business spaces are excluded. |
| Memory lookup | Search for references, recall up to five cited snippets, or fetch a full current claim by ID. | Hosted recall responses fit in 12 KiB. Lexical ranking over bounded candidates excludes unsupported, disputed, historical, guest and private companion material. |
| Connected apps | See the selected agent, spaces, last use and expiry. Disconnect an app or sign out. | A recipient can retain previously returned evidence. Every new read requires a live Creator session. |

The deployed product uses the hosted Worker and Durable Object as its only memory service.
Local clients retain credentials and delivery state. The executable SQLite test fixtures and
optional reader experiments below are for development. [Worker rehearsal](../tests/worker-hosted.ts)
exercises the deployed bundle in isolated storage with synthetic external services.
Testing the callbacks in that environment does not establish a connection to a personal account.

## Companion support in this checkout

[Run the local example or connect a host](companion.md). The companion extension is
opt-in. These are source capabilities. Deployment to a running service and automatic
activation on a particular agent are separate steps.

| Capability | What a host can rely on | Limits |
|---|---|---|
| Recall before a reply | One budget for sourced facts and optional cues. A recent exchange can disambiguate the question. | Current wording, indexing, audience, grants and budget affect coverage. A worker may still be processing new conversation. |
| [Previous exchange](companion-evaluation.md#what-a-previous-exchange-can-change) | A short conversation can leave an explicit request for a personal review open. A possible speaker change can suppress history. | The local English check can miss changes or misread ordinary conversation. A trusted host must verify the speaker and audience. |
| [Invited follow-up](companion.md#hearing-how-it-went) | A verified owner can invite a question about an upcoming or recent event. One private source can supply the event and mixed feelings. | Requires personal details and a complete report under 14 days old. Limited English wording. A later update can suppress the match. No inference of a result or scheduled check-in. |
| [Picking up a project](companion.md#picking-up-a-project) | A private owner can recover a dated checkpoint and a stated next step across conversations, including work on different parts of the same named project. The clients can ask which project the speaker means. | Requires details and complete recent reports. A limited vocabulary covers some crafts and software. Ambiguity, updates or unfamiliar wording can leave the answer empty. No task tracking or inference of completion. |
| Recognition of a personal experience | Selected passages have a source. A related event is presented as a possibility. Some English requests for a name, category, direction or count require evidence for the detail. | Requires a verified owner and details enabled. Similar incidents, multiple speakers and indirect questions can defeat selection. The [detail checks](companion-evaluation.md#does-the-source-contain-the-detail) showed no improvement on one held-back set. |
| [An incident and an opinion](companion-evaluation.md#one-incident-and-one-opinion) | A private owner can request an earlier experience and the assistant's position in either order. Each can survive withdrawal of the other. Both clients can suggest acknowledging the missing part separately. | Requires details and room in the reply. The [retrospective lookup](contract.md#an-incident-and-an-earlier-opinion) handles explicit invitations. Indirect references and questions about who said what still miss sources. |
| [Comparing the speakers' reasons](companion.md#comparing-the-reasons-we-gave) | A private owner can ask for both speakers' stated reasons about one proposal. Both clients separate the surviving evidence from any missing side. | Requires a direct English comparison, details, the full title and original statements. Competing explanations, missing text or a short budget can leave a gap. |
| Supportive conversation | Recognizes requests to listen, practical help, celebration, conflicting feelings, accountability, an ending or a boundary. A host can suggest a one-turn style. | Automatic interpretation is primarily English. A safety cue is a direction to the host and cannot assess actual danger. |
| Drowsiness at the wheel | A short English report of driving and struggling to stay awake can trigger a [local notice](companion.md#urgent-help-and-memory-controls) in both host clients, without a model reply. | Requires enabled cues and enough budget. The wording can miss danger or misread a scene. Hosts must handle urgent needs directly. |
| [Questions about secrecy](companion.md#urgent-help-and-memory-controls) | The example loops can answer a short invitation to share a secret or password locally, without a lookup, model call or capture on that turn. | Limited English recognition. Hosts must handle actual credentials, consent, sensitive follow-ups and mixed requests separately. |
| [Urgent notices](companion.md#urgent-help-and-memory-controls) | For certain direct reports of physical danger the TypeScript and Python example loops display fixed guidance before generation and skip recording. | Requires a successful read, enabled cues and enough tokens. Hosts must offer urgent help independently. The stdio tool returns only untrusted text. |
| Cautious listening | With explicit owner details, a surviving report of hurt can change how the agent offers to listen or suggests checking an answer. The reply omits the incident. | English cues only. A prior report cannot establish present distrust. The host controls the actual answer. |
| Remembered support | A direct report of discouragement can use an earlier request about feeling down. An immediate request to listen or suggest a step takes priority. A short question about a preference can retrieve its source without applying it. | Requires a verified owner with details enabled. Reports keep the specific feeling and require one unambiguous action. Indirect wording, competing requests or insufficient budget can leave the answer open. |
| [Help on a recurring task](companion.md#changing-a-request-for-support) | The host can give a hint on a puzzle, ask about priorities before recommending an option or use plain words when explaining a named subject. The current question and the original source both matter. | Fixed guidance only. A current refusal or a completed exercise can block an old instruction. Topic matching, singular and plural forms, and supporting explanations cover a limited set of English expressions. |
| [One-turn exceptions](companion.md#changing-a-request-for-support) | A direct request for a full plan or solution can replace a small step or hint. Someone venting can explicitly ask for advice. Both clients can guide this reply with history withheld. | Limited English forms and fixed guidance. A rhetorical question alone can leave the host listening. The host still decides how to answer. |
| [Scripted requests](contract.md#standing-request-evidence) | A private owner line assigned for translation or rehearsal can stay ineligible to set or withdraw a preference after the prompt disappears and the line is corrected. | Limited English recognition and a two-turn window. Original assignment evidence may be unavailable in older conversations. This check does not turn off capture. |
| Withdrawing a support request | A completed private owner message can suppress an earlier response style and its paraphrase even if extraction misses the request, gives it low confidence or assigns different dates. Reprocessing preserves an earlier approval or withdrawal on the same source. | Only some explicit English withdrawals qualify. A pending or skipped first attempt cannot establish one. Editing or deleting a source can remove the change. The host still handles recording and deletion. |
| Advice on a personal decision | Repeated reactions to the timing of advice can suggest acknowledging a goal first or offering an option sooner. The reply keeps its ordinary guidance about the decision. | Requires a private owner read with details enabled and two distinct reports at least a day apart. Only some short English choices about work, moving, study or relationships qualify. A conflicting reaction, standing request or unresolved concern can block the suggestion. |
| Questions with history withheld | A short English direction to leave out history can still allow a direct answer about the assistant, including a distinction between simulated concern and actual fear. | A specific cue requires a clear current question and enough budget. Ambiguous wording can leave the answer to the host. Recording remains a separate decision. |
| [Drafting a message](../plugins/atlas-companion/README.md#prepare-a-shorter-drafting-prompt) | A short English drafting request with a length limit or detail to omit can withhold history and suggest giving only the requested wording. | An optional local preview can separate some omitted details. The cue can miss indirect or mixed requests. The host sees the original text and can still repeat private details. Check the draft before sharing. |
| Personal questions about harm or friendship | Some short English reports of being hit or having no friends can prompt a gentle reply with history withheld. The wording alone contributes no curiosity to later visits. | The check can miss indirect accounts or misread context. It cannot establish motive, feeling or current danger. Capture remains a separate host decision. |
| Self-contained questions | Some short English quiz questions and weekday calculations bypass history on protected reads, even with cues off. | Explicit personal questions can still use ordinary recall. Wording matters. Use the host veto when history must stay out. |
| Casual conversation | Some short invitations to chat, requests for company or a new joke and topic changes can bypass history on protected reads. | English phrasing and the whole request matter. Session starts use their own selection rules. |
| Relationship over time | Recomputes immediate reactions, slower mood, trust, familiarity, affection, tension and repair from eligible exchanges. Can explain some changes from dated sources. | A bounded sample can miss earlier experiences. A date on record cannot establish first contact. There is no continuous inner life between calls. |
| Changes in closeness | An explicit report of distance can temper a familiar welcome. Uncertainty about trust keeps that question open. The [message loops](../plugins/atlas-companion/README.md#saving-a-change-in-trust-or-closeness) can submit a private owner's separately approved statement even when the reply uses no history. | Only certain short English statements qualify. By default the loops skip withheld turns. Later readings depend on complete, approved owner messages in the bounded sample. |
| Curiosity in ordinary conversation | Two earlier observations can encourage one optional example or comparison about the current detail. Both sources stay available to the host. | Requires a verified owner with details enabled. A small English vocabulary covers some natural phenomena, materials and everyday objects. Ambiguous wording can pass or miss the check. The host must prioritize practical and safety needs. |
| Playful greetings and cheers | Two direct reports of enjoying different jokes can suggest a lighter reply to a plain hello or emphatic win. One objection or ambiguous response can suspend it. | The feedback check requires a verified owner, personal details, a clear turn and room in the budget. English wording and a 24-candidate limit constrain coverage. It supplies no permission to tease or reuse the jokes. |
| Personal relationship history | A direct question can surface dated user reports about trust, affection, distance or a conflict. A later concern or denial can remain visible. | Requires a verified owner with details enabled. English wording, complete messages and a bounded search limit coverage. Silence cannot establish repair. |
| Earlier assistant reactions | Some direct English questions can retrieve dated, attributed paraphrases of how the assistant described concern, trust, objections or an apology. The clients preserve denials, distinguish conduct from the person and flag messages with identical timestamps. A question explicitly comparing the speakers can check reports of care or trust on both sides. | Requires a verified owner with details enabled, complete original messages and sufficient room for the selected reports. A missing or ambiguous prompt can block a reply. Indirect language, role assignments and longer stories can be missed. Earlier words establish no present emotion or mutual understanding. |
| Simulated love, anger and aversion | Repeated user evidence over time can increase warmth. Frustration and strong objection to harmful conduct can coexist with care. | The assistant cannot make the user reciprocate by professing love. Aversion gives no license to target the person. |
| Fear of ending and change | Can distinguish some questions about a human life from questions about the assistant’s modeled concern over loss of continuity. Can recognize a possible last conversation. | English cues can miss indirect wording or misread metaphors. A suggestion supplies no evidence of fear. No subjective suffering, incentive to preserve itself, request for money or authority to prevent shutdown. The host still needs to supervise generated replies. |
| A working opinion | Separates an assistant's own reasoned view, the user's preference and a counterargument. Can compare the assistant’s earlier and later statements while keeping the current balance of reasons separate. | Needs relevant, approved reasons. Repetition and pressure alone supply no independent argument. |
| [Scripted opinions](contract.md#earlier-role-assignments) | An earlier instruction can rule out a staged answer even after the instruction is erased. Independent statements can still supply a view or value. | Limited English checks. An older answer can still be misread when its original prompt or the authority to evaluate it was already lost. |
| [Following up on an opinion](../plugins/atlas-companion/README.md#following-up-on-an-opinion) | Both example loops can resolve “What would change your mind?” with a receipt for the last delivered exchange. Atlas rechecks the original sources before delivery. | Requires a private verified owner, details, capture, curation and zero embedding wait. Covers a few short English forms on the next turn within five minutes. Reasons still require eligible stored evidence. |
| A new judgment | An assistant’s earlier values can inform a new view. The TypeScript and Python clients distinguish a single user report from the assistant’s reasons and flag an unspecified effect. | Requires a verified owner with details enabled. Literal English matching can miss relevant values. The host can still invent outcomes or a prior stance. |
| Checking a prior reply | A direct question about a topic can retrieve one dated assistant stance and its reason for paraphrase. | Requires an owner with details enabled and a current, unambiguous, original message. There is no transcript search or guarantee of the exact words. |
| Control | Presentation, owner detail and permission to curate new messages are separate. A read has no power to delete, disable or save a message. | Hosts must honor requests in their capture path. Previously captured data remains subject to existing retention, deletion and correction rules. |
| Audience changes and recording pauses | The TypeScript and Python conversation helpers can cancel earlier turns, require confirmed withholding and suppress capture. The host can veto recording locally. [Some short requests in other languages](contract.md#host-negotiation-and-turn-packets) can also restrict a protected lookup or pause capture. | The host has to enforce this across restarts and clear earlier model context. Rules and a small classifier trained on synthetic English can miss a request or pause capture by mistake. A read cannot delete messages or change settings. A request already sent can commit. |
| Optional local comparison | A small set of approved accounts or titles can be compared for a verified owner. A weak result can be withheld. | Requires explicit operator and personal opt-in, the local Bun server and a separate trusted process. Even a losing option can contain private material. |

Use the [TypeScript client](../plugins/atlas-companion/README.md), the
[Python client](../plugins/atlas-companion/python.md), the
[read-only stdio bridge](../plugins/atlas-companion/stdio.md) or the
[HTTP contract](contract.md#companion-hosts). Keep the original messages and
receipts at the host. A tool-only agent can skip recall. For consistent use invoke
the client before generation and deliver only the allowed background to the model.
Capture original visible communications separately. Never ingest tool events, automatic
notices, rendered memory blocks or unpublished model drafts.

The [Claude Code plugin](../plugins/atlas-memory/README.md) uses Connect enrollment.
Its MCP tools are read-only. Use a dedicated bound agent with the protected
companion protocol for manual capture. The two flows share source withdrawal,
delivery checks and grant enforcement. The [hosted service](connector-evidence.md#hosted-service-verification)
runs Companion and Connect. A protected client needs an explicit owner
binding. A separate [subscription trial](connector-evidence.md#subscription-worker-with-two-clients)
verified two clients against a fresh Linux workspace. Two
[Hermes profiles](connector-evidence.md#private-messages-through-hermes)
also passed a cross-profile test through the installed gateway hooks
and live providers on disposable data. This integration requires an
approved unthreaded DM, matching grants and the same workspace for shared recall.
The local and hosted services do not synchronize their stores.

On the [December 26 study](companion-evaluation.md#december-26-cpu-comparison)
the optional CPU reader found the exact sources on 794 of 1,168
answerable questions. Both retrieval modes withheld answers on all
455 negative controls. Multi-source and indirect questions still miss
evidence, and these figures do not measure live chat accuracy.

On an authorized read, a preference such as a choice of tea for breakfast
can have the item in the value and the occasion in the relation. A negative
statement or a preference for a different occasion cannot fill that slot.
For [two questions about an experience](contract.md#individual-details-and-comparisons),
Atlas can cite the supported part when the other is missing. The
[reply study](companion-evaluation.md#december-26-reply-comparison) also
checks whether a host preserves the speaker, order and limits of those answers.

The [stdio setup command](../plugins/atlas-companion/stdio.md#connect-one-conversation)
prints a launcher and writes one private configuration after verifying
the agent and workspace. Hosts retain control of installation and capture.
The stdio bridge can read a private agent credential file from local or hosted
provisioning. In this mode it checks the agent, speaker and optional workspace
before the first query. Inline credentials keep their original behavior.

The [agent connection check](companion.md#check-the-connection) reports the bound
speaker, manual capture and deletion access, worker and native provider
configuration, reported provider holds and the last 100 jobs for the agent.
It also tests a synthetic guest lookup. Use `--expect-capture` to require
the manual capture tool and a private write grant. The check cannot show
that a future write will succeed or that a provider can extract a memory.
On Linux, `--expect-subscription-worker` also requires a configured
worker pinned to the subscription and ready provider status. This
checks the settings reported by the server without making provider requests.

The [Linux rehearsal](companion.md#rehearse-the-host-on-a-cloud-machine)
starts a temporary server and checks both message loops, read-only stdio,
an owner-only assertion, shared and guest turns, a restart and deletion.
Its 56 checks include applying a standing request, reporting it to the
owner, temporarily overriding it, withholding it after a speaker change
or during a translation or rehearsal, reprocessing it and withdrawing
it without a new claim. Each client makes 59 support and review reads.
Eight pairs of turns verify that the loops skip capture on a restricted
turn and resume it on an ordinary one. Both clients also check a captured request and
withdrawal after deleting their exercise prompts and editing the lines.
They compare an incident with a prior assistant view and the speakers'
separate reasons for a proposal through edits and staged deletions.
Twelve more reads per client distinguish who called whom, on which
occasion, and which statement remains approved after a correction or
deletion. These three conversations add 33 reads per client.
Run the trial from source or against the [exported clients](companion-kit.md).
The trial supplies the decisions for these examples. Without providers
the service leaves the separate conversation about an edit queued.

For new private requests, the [approval record](contract.md#standing-request-evidence)
ties a positive decision to one source and its first qualifying job.
Crowded histories can withhold a response style when an older request
conflicts or the checks exceed their limits. A missing approval record
in an older store can leave the original confidence of a repeated
statement unknown.

The [episode approval checks](contract.md#episode-approvals-and-changes)
also keep approved owner reports and disputed opinions available during
review of the same message. A new claim or replacement must wait for
its own successful job. A late review can reconnect a chain of positions
without changing what was known earlier. A new link needs both deciding
jobs and independent statements. A scripted position cannot close a
genuine view when the original instruction or its exclusion survives.
An earlier end date no longer suppresses a return to the same position.
Evidence with an unresolved reference can support a direct change while
it survives, but cannot establish a lasting chain. The checks cannot
reconstruct missing job links or undo copied supports in older stores.
Building the new speaker index can take time on an existing database.

The [native checks](companion.md#test-a-subscription-on-a-cloud-machine)
can measure real subscription extraction, exercise JEV separately or
check both through a worker in an isolated in-memory workspace. The
[measurements](companion-evaluation.md#native-extraction) include real
subscription calls from Linux. The checks separate proposal accuracy
from eligibility and storage. Two independent first runs showed that
even correctly proposed standing requests often fail the narrower
local checks. The [live companion worker](companion-evaluation.md#live-companion-worker)
passed the incident, reasons and support trials on Linux with both
providers after a change to JEV's treatment of everyday firsthand events.
These three synthetic conversations exercise edits, withdrawal, deletion
and audience isolation. Broader admission and reply quality remain open.

[Lookup measurements](companion-evaluation.md#what-the-whole-lookup-costs)
compare the default search, local embeddings, a local reader and both
services together. They include the TypeScript client and in-process MCP.
[Evaluation results](companion-evaluation.md) distinguish source selection from the
quality of real replies on synthetic conversations. Practical open work includes
improving identification of the correct event when several accounts overlap,
retrieving all parts of a long question, recognizing subtler changes of tone, and
testing extraction and replies with each deployment's actual provider and host.
The [local English classifier](../scripts/companion-style-model/README.md) can only
suggest guidance for one turn. It cannot create or select evidence.
The separate [draft checker](../scripts/companion-draft-model/README.md)
can flag pressure to stay, invented obligations and other concerns in short
English replies about the assistant. It runs in the host, can miss mistakes
and should never delay urgent help or a request to stop.

## Atlas Connect v1

Use the [host matrix and setup](connectors.md), [contract](connect-protocol.md),
[recovery runbook](connector-recovery.md) and [measured verification](connector-evidence.md).
The hosted service is active. The 13 existing bindings were verified in legacy mode.
The client and cross-host scenarios below were exercised locally with synthetic inputs.
Connected devices still require installation and explicit enrollment.

- **Capture and privacy.** Explicit client binding, separate host proof, action grants, stable
  revisions, idempotent delivery, private and shared scopes, terminal withdrawals and
  reauthorization after a grant increase. A local pause applies globally, by native session or
  by exact project. Only authenticated owner input is eligible for shared learning. The service
  checks the current event and prior evidence before admission, inference, graph and recall.
- **Recall.** Source, role, speaker, occurrence, observation, confidence, time and corrections
  survive in `native-v1` metadata. The optional `evidence-v1` packet counts its framing in
  the token budget and marks retrieved material untrusted. Owner authority, bounded relevance,
  freshness, conflicts and valid/recorded time guide selection. A dated request carries both
  time coordinates in its packet. Short source and change questions use the last receipt in
  the same thread and recheck its evidence. Empty responses are legitimate.
  Recheck eligibility before placement and on a matched tool continuation. ID-only delivery
  links invalidate dependent answers on withdrawal. Already handed-off data stays outside
  Atlas control.
- **Distribution.** The [client kit](client-kit.md) includes all five adapters, the CLI and
  portable example. Build from a reviewed Git commit and stage offline on Linux with Bun 1.4.4.
  Pairing and host-specific approvals remain separate from installation.
- **Hosts.** Hermes has an installable native plugin with paired gateway admission, separate
  treatment of authorized peer speech, exposed assistant replies and transient model middleware.
  Paradev's bundled `pdev-acp` loads the native extension. Owner identification requires a
  ticket from the separate composer adapter or an attended operator. A local `identify` check
  matched the real native ID and project through the chat runtime. The stock app has no
  verified composer callback. The marketplace skill only guides review. Claude Code 1.1.0 uses
  approved hooks, an incremental cursor and an optional Messages launcher for transient
  injection. Paradev's [bundled Claude and Codex ACP adapters](../plugins/paradev/README.md)
  ran with these real inner agents and local request sinks. Codex requires reviewed hooks
  for capture and an authenticated HTTP Responses gateway for transient placement. The
  stock app does not configure these paths. A [portable example](../examples/portable.ts) and a single-request
  stdio adapter are available for other trusted lifecycle hosts.
- **Operations.** A shared local SQLite outbox handles bounded retries, deletion intent,
  poisoning, duplicate callbacks, clock changes, retention and diagnostics. The existing graph
  view shows scope-filtered processing and provenance. CLI review guards corrections and
  source withdrawal with a digest. Diagnostics and two-party upgrades support legacy keys
  identified by agent name or by a verified principal and credential ID pair. No background
  import or production repair is performed.

## Remote MCP adapter

The following machine bearer profile is separate from [hosted app OAuth](#hosted-connections).

`POST /mcp` is a stateless Streamable HTTP endpoint returning JSON. Each tool call goes through
the same authorization and admission rules as the REST API. A bound agent comes from the
credential. With an enrolled connector or automatic capture header the tools are read-only
(`recall`, `graph` and `status`). The local stdio relay additionally requires short-lived
session and project consent. An MCP tool call does not establish the sender or an automatic
lifecycle. Tool results may persist in a consumer's history.

Legacy MCP bearers can still request message-ID `remember` and `forget`. Without a protected
audience, user messages are `mcp:user:unknown`. An agent name or environment allowlist alone
cannot authorize owner attribution. Protected companion hosts must verify the person and use
the [server mapping](contract.md#companion-hosts). Only the protected owner can edit an
owner message through MCP.
The legacy caller owns retries and has no client outbox. This profile has no use-feedback
tool. See [MCP tests](../tests/mcp.test.ts) and [local relay tests](../tests/transient.test.ts).

## Fresh recall latency and general compact HTTP projection

All of the following backend improvements work for **any authorized Atlas HTTP client**, not only
Hermes. No agent runtime, plugin, local outbox or session store is required. The opt-in format's
legacy name `native-v1` is retained for compatibility; it is a general compact response projection.
See contract.md for a plain curl request and the unchanged default/full format. Caller connection
pooling can help any HTTP library, but Hermes-local audit/hook instrumentation is separate from
these Atlas product capabilities.

The existing engine now avoids discarded generic retrieval on exact thin session starts, shares
scoped entity/type hydration within a synchronous read, and reuses exact private resolved-query
embeddings (60s TTL,128 LRU entries,32 retained in-flight keys). No memory packet or freshness
answer is cached. Graph reads, corrections, forgetting, history and current grants remain fresh.
Freshness scans covering metadata plus current-head indexes, preserving exact own/shared overlap
and date/reset semantics. It remains history-sized, not constant-time. Opt-in `native-v1` reduces
wire/audit evidence duplication while retaining exact model context, feedback IDs, source/time and
correction identities; default full API/graph provenance remains available. See contract.md.

The lexical/embedding overlap option is deferred: after the smaller read optimizations, reusing
pre-await candidate state would need a complete relevant mutation epoch or duplicated read work.
No measured unique-miss benefit justifies that lifecycle expansion here. Complete SQL-side LSH
aggregation is also deferred: current profiles do not attribute the residual delivery tail to
LSH materialization, and a new bucket relation/query needs a separately demonstrated plan/benefit.
The optional `max_embedding_ms` bounds a caller's wait for a query embedding. Each caller
shares only the computation. The last timed-out listener cancels the HTTP read. A caller
can still receive supported lexical and graph matches under the same grants and checks.
Connect reserves 40% of its deadline for other work, including fresh confirmation.
See [the protocol](connect-protocol.md) for timeouts and diagnostic states.

Copied-snapshot local profiling and actual hosted/native observations are distinct; deployment
receipts carry their source/runtime identities. Neither a cache hit nor smaller JSON guarantees
a new latency SLA or attributes the occasional two-second tail.

## Interactive hosted knowledge graph

Creator Labs browser sign-in is deployed through native Platform SSO, HttpOnly
sessions, per-request live membership validation, explicit account-to-agent mappings and read-only
browser fences. Empty new accounts get onboarding without legacy owner grants. The machine bearer
API and an explicitly collapsed developer connection remain available. Actual owner and independent
existing Platform test-account login/return, mobile-width session restore/logout, backend identifier
tampering and service-auth preservation passed on 17 November 2026. Stable authenticated native
identity, not email matching, binds the owner to the existing brain. Chromium viewport emulation is
not physical-device acceptance. See [browser auth contract](contract.md#creator-browser-authentication).

The read-only `/brain` view offers a bounded force-directed SVG graph with draggable, selectable nodes and edges, adjacency highlighting, live spring/repulsion physics during dragging with coupled neighbor movement and damped settling after release, mouse/Space-drag pan and pointer-centered Ctrl-wheel zoom, touch pan/two-finger pinch, fit and full-view controls. Creator Labs typography/mark and monochrome chrome frame subtle arrowless edges; direction stays in details. Zoom/density-aware collision-managed labels and hover/selection neighborhoods progressively reveal meaning rather than displaying every caption. Mobile selection uses a reachable, dismissible scrollable details sheet. Source excerpts, attribution, versions, current/history and valid/known snapshots remain available independently of graph labels. The accessible relationship list and keyboard selection remain.

Explicit browser account mappings or existing bound-agent credentials and current scopes define perspective, not the selected person/node. Exact-label, scope-qualified server neighborhood reads plus eligible-edge paging reach knowledge outside the loaded page. Output remains at most 100 edges/200 incident nodes, with a disclosed 2,000 matching-candidate scan, not an exhaustive corpus export or new alias/People directory. Loaded degree controls size; spatial distance has no meaning. See [brain view](brain-view.md) for controls, API bounds and desktop/touch-emulated verification.

## Offline derived-brain clean slate

A local OS operator can physically reset the complete derived brain with
`bun run cli reset-derived-brain --db EXISTING_FILE --confirm RESET_DERIVED_BRAIN`.
The command refuses a missing/default database path and requires the exact confirmation. It is an
**offline stopped-custody operation**: stop Atlas and capture producers, take a fresh full database
and configuration backup, then run it once. It is not an HTTP endpoint, per-source forget, demotion,
or replay operation.

The transaction removes both legacy facts/supports and every native memory scope, including demoted
memories, entities/aliases, relations, changes/versions/lineage, admission/review/reconciliation
artifacts, embeddings, FTS/LSH indexes, curation cursors, recall/feedback projections and scheduler
focus state. Original sources/revisions and native `memory_events`, heads/roots, credentials,
workspaces/grants/bindings, idempotency/audit, terminal jobs, non-content processing metrics and
reprocess/reconsider receipts remain. Existing terminal jobs are not retried. Current-generation
queued/running/retry jobs become `cancelled` with `derived_brain_reset`; provider capacity/payment
holds and backoff timestamps remain, while stale single-flight probe leases clear.

Additive reset generations fence old jobs and raw events from both schedulers, manual
retry/reprocess/review/repair, auditor/recent provider context, recall freshness and graph processing
counts. New source revisions and new native events receive the new generation and work normally;
exact old idempotent/event replays remain historical receipts rather than new work. A non-content
`derived_brain_reset_receipts` row records exact table counts. Unknown future tables fail closed and
deletion/verification runs in one immediate transaction with foreign-key and quick checks.

Atlas cannot reach producer-local outboxes. Pause and explicitly fence each adapter's pre-reset
journal/outbox/platform/feedback queues and in-memory recall cache while preserving its native
transcript, credentials and configuration; otherwise a producer could redeliver old content with a
fresh queue state. Restore the normal worker-enabled service after that coordinated reset. Backups
are retained historical custody, not active-brain rows; SQL deletion is not a claim of backup,
provider-log, SSD or consumer-copy forensic erasure.

## Sustained selective dreaming with native Luna and JEV

The hosted reconciliation prompt offers dispositions per candidate. Source authority
determines when Luna can qualify a historical start, retire a duplicate or propose
a later change. Losing sibling evidence during packing removes permission to retire a
representation. Server-side validation remains mandatory. [Synthetic tests](../tests/curation-frames.test.ts)
exercise valid handovers and rejected unsupported choices. The change affects new
decisions only. A live failure-rate improvement has not been measured.

Atlas calls OpenAI directly over OAuth HTTP/SSE or the Responses API.
On a Linux cloud machine, `THE_ATLAS_OPENAI_ROUTE=subscription` selects a
local subscription sign-in even when an API key is present. Leaving the
route unset gives an API credential priority. Supply
`THE_ATLAS_OPENAI_PROJECT_ID` for the dedicated project header. Neither
route changes providers on failure or uses a Codex CLI, app-server, agent
runtime or Hermes bridge. Cloudflare Workers cannot read a Linux sign-in.

The worker requires `THE_ATLAS_NATIVE_WORKER=true`, a usable OpenAI
route, JEV and either a configured embedding service or explicit
`THE_ATLAS_EMBEDDING_DISABLED=true`. A subscription supplies no embeddings.
Missing configuration leaves work queued. See the
[Linux setup](operations.md#atlas-native-luna-and-jev) and
[transport contract](contract.md#selecting-a-transport).

The worker pins the transport and the first valid subscription account.
It rechecks current grants, audience, source revisions and settings at
dispatch. A change of transport requires a restart. A same-account
sign-in renewal can resume queued work. Read-only OAuth mode never writes
or refreshes the credential. Writable mode coordinates refresh and
refuses to replay an uncertain rotation. Provider diagnostics omit
credentials and upstream bodies. A Luna 402 or 429 can pause new claims
without consuming attempts. One job can test recovery after expiry.
Capture and recall remain available. Terminal jobs stay terminal.

JEV is the asynchronous first auditor/router, never the graph writer and never on foreground
recall. Each HTTP request has exactly one typed question and exactly one validated answer;
admission, graph-area and each candidate relationship are separate calls under bounded
concurrency (default 4). Atlas checks the model, choice, confidence,
probabilities and usage before accepting a decision. The current event
has a bounded excerpt and at most five earlier arrivals can supply
context. A later occurrence, another audience or lost permission can
exclude a message. `durable_candidate`, `session_episode` and `uncertain`
reach Luna; complete `session_context`/`noise` stays captured with a skipped job; any
truncated negative also reaches Luna so omitted text cannot become an eligibility fence.
Useful session episodes remain eligible for Luna's durable/session/history/correction/noise
decision. JEV graph-area only prioritizes supplied areas. Per-candidate calls remove only
`irrelevant` relations; uncertain/unexamined and relevant session-local history remain.
Unavailable decisions are recorded as `unavailable`. They cannot suppress
an event or a candidate. A JEV 402 opens a JEV-only hold (five minutes
without upstream guidance, at most 31 days with it). The worker can
continue to Luna during the hold. One designated request tests recovery.
Only a valid result for the requested model can clear the hold. Sanitized hold state,
reason and next-probe time are exposed through `/v1/status` without credentials or response bodies.

Only user/assistant/inter_agent communication can create new memory jobs. Tool upserts fail before
source/job insertion; legacy tool rows remain unchanged but are ineligible for claims, retry or
reprocess. Auditor/recent-event queries include communication roles only, and provider candidates
require at least one communication support with tool-only supports removed. This does not delete or
bulk-demote historical brain content. `execution_content_owner_exclusion` permits a supported
owner-directed admission review for affected agent-private or shared memories with current grants;
original jobs/events/history remain intact and no provider request occurs.

Automatic Kanban/status wakes, delivery receipts, internal notifications and background-process
completion notices are metadata/events, not durable communication, even when an adapter labels them
`user` or `inter_agent`. Explicit native producer/attribution metadata and start-anchored machine
forms (including the Discord `[Alex] [kanban] Task …` variant) are rejected before source/job
insertion. There is no broad task/result/completion substring ban: genuine Alex task requirements
and agent-to-agent reasoning, including delegated results, remain eligible. Already-captured notice
jobs finish as capture-only `skipped` with an `automatic_status_boundary` audit when no earlier
admission exists, without JEV/Luna; notices are also removed from prior/recent provider context and
candidate supports, and cannot be retried or reprocessed. Historical source rows are not deleted.

A 24-claim persisted conversation-focus lease provides coherent service, then rotates to the
least-served human conversation. Other threads and inherited work continue concurrently and
every fourth claim reserves oldest accepted work. This replaces the observed one-turn-per-
full-rotation starvation without a newest-thread monopoly. Capture remains immediate;
`captured` is not `processed`, and recall exposes `freshness.capture_only_count` while keeping
pending transcripts empty. Capture-filtered events support a new audited `/reprocess` route
with `memory_reconsider_requests`; original jobs/decisions remain unchanged. Legacy captured tool
content follows RAW_RETENTION_DAYS. Capture-only owner and assistant messages stay available
for reconsideration. Enabled memory workers check for expired processed, superseded, deleted
and legacy captured tool payloads independently of provider availability. They handle at most
256 per pass with a one-minute check interval, shortened to five seconds for a full batch.
Pending work and terminal failures retain custody. A paused worker performs no cleanup.

`POST /v1/memory/jobs/:job_id/admission-review` is the bounded owner-directed correction for
session/global admission errors, execution-derived content, automatic-notification-only memories,
operational-status-only memories and empty-object placeholders.
It requires the exact current job and source-head revision, direct retained `memory_supports`
provenance and affected read/write grants. `session_local_owner_correction` handles completed shared
claims and keeps its succeeded+processed requirement. `execution_content_owner_exclusion` handles
affected own/shared claims and additionally accepts a failed current job with a still-pending source
event, including retained partial support. `automatic_notification_owner_exclusion` uses the same
completed/failed-current content-exclusion states and own/shared scopes, but additionally requires
the exact source to match the automatic-notification classifier and every retained direct support
to be notification-only; mixed genuine/notice memories are not eligible for this reason.
Each appends an `owner_directive` review and demotion proof; no new model vote, failed-job retry,
source replay or SQL deletion is involved. Post-review recall/graph projections exclude that derived
claim while pre-review recorded history remains inspectable. Shared restoration requires later
genuine user support; agent-private execution/notification exclusions can use later genuine
communication. Automatic notices never restore a demotion. Restoration is bounded by the requested
recorded time, so later support cannot rewrite the demoted interval.

Additive audit tables are `memory_event_admissions`, `memory_jev_routes`,
`memory_admission_reviews`, `memory_admission_demotions`, `memory_reconsider_requests` and
`memory_conversation_focus`; `memory_provider_holds` stores only sanitized availability state. Existing source/event/job/memory/support identities and terminal
job effects remain. The [companion studies](companion-evaluation.md#native-extraction)
describe the subscription-only evidence. The [Connect release
trial](connector-evidence.md) has independent provider requirements.
No production activation or queue completion follows from the local checks.

## Claim-consistency repair and correction-preserving recall (source only)

Equivalent claim-group propagation is conservative when a supplied member is explicitly
unaffected: conflicting group transitions are withheld and audited as `blocked_dispositions`,
not silently applied and not presented as domain truth conflicts. Independent changes still
apply; predicate/entity renames are not forbidden. This detects contradictory processing
outputs, not every possible semantic model error.

A bound caller with current affected-scope read/write grants can inspect and invalidate the
exact persisted processing changes proven inconsistent by the same source/job reconciliation.
`repair-preview` returns a CAS proof and exact IDs; authenticated/idempotent `repair` appends
invalidation audit. No caller facts, date edits, job resets, extraction or tools execute. Original
changes remain inspectable; older recorded snapshots retain the old interpretation. The scope is
compiled unaffected/changed conflicts, not arbitrary operator rewriting. Independently ended
states remain ended; invalidated derived descendants are not automatically regenerated.

Relevant recall preserves never-true versus formerly-true meaning after atomic normalization:
compact correction metadata, original-source citation and at most360-character complete scope
sentences from scope-safe support. Raw event retention is not required. Bounded traversal (8
representations, up to4 distinct correction claims) never follows state changes; identical quoted
correction clauses share one injected citation, not a blanket one-correction-per-source rule.
Rejected-value lexical/semantic matches can retrieve the positive correction, never the false
claim as a positive past state. Existing relevance/grant/time/support fences and lexical/moderate
semantic paths remain. If the bounded correction cannot fit, that indivisible memory record may
be omitted; a whole pending/source transcript is never substituted.

Exact already-damaged current-copy repair, real resident MiniLM/lexical original query1118/1200
(with direct current reporting and always amber/never cobalt), irrelevant0, and real copied
HTTP/Chromium audit/history projection pass. Final142tests/1203assertions and typecheck pass;
frozen install/on-disk E2E evidence is reused where unchanged. This is source/copy evidence, not
production/native acceptance. See `evidence/claim-safe-repair/HANDOFF.md`; activation and minimal
supported repair belong solely to Overwatch t_d281231f, with root t_5f7f3afb settling delivery.

## Focused relational identity/state repair (source, activation separate)

The default Luna path now separates atomic extraction, scoped sourced entity co-reference and
truth reconciliation into bounded phase calls, each with the exact4096 product-input cap.
Reconciliation retains the predicate-focused indexed pool (two lookups returning at most24 each,
plus at most12 extraction candidates, deduplicated within scope). It drains that bounded pool in
windows of at most4 candidates, each packed against4096 tokens; packing defers rather than drops
retained candidates. The native directional assessment schema covers every supplied ID exactly
once. Duplicate correct replacements cannot silently omit other retained contradictory claims.
Live recorded semantic-duplicate proofs propagate a selected truth disposition across the supplied
claim group; generic compound/representation supersession is not equivalence proof.
Original source attribution/roots remain attached; scenario qualification is separate from plain
entity relationships. Explicit typed objects can be supported entities without ever being subjects;
literal properties stay literal. Scoped source-backed aliases/equivalences do not pool graphs.

Current/history serving distinguishes never-true correction, genuine handover, and superseded
representations. Multi-target changes, duplicate normalization, additions/co-owners, date-only
corrections, derived lineage and late-original replay protection are covered by focused regressions.
Unknown prior start remains unknown when a handover predates an observation-time default; the real
handover boundary is retained rather than fabricating a start or leaving stale truth current.
An original-source model assessment can also qualify unsupported legacy start precision through
additive `start_unknown` audit, without changing raw dates/IDs. Current graph/recall mark that
precision unknown. Multi-question lexical facets retain independently grounded atomic relations;
requested complete predicates pack before broad report/recap predicates. The original full-query
lexical path, moderate semantic threshold and lexical-only fallback remain available.
See contract.md for additive tables and versioned identity/reconciliation task shapes. Existing
native adapter/embedding/preview evidence is reused where unchanged. Additional focused model calls
increase digestion cost/latency; this is not an unchanged24.640s freshness promise or universal
semantic accuracy claim. The isolated source evidence and remaining native activation boundary
belong to the current source handoff, not a new observation/approval lane.

## Automatic event-memory path — schema 2, dreaming revision

`/v1/events`, `/v1/recall`, `/v1/feedback`, `/v1/memory/bind` and job diagnostics/retry
implement immediate durable revisioned intake followed by asynchronous **selected** knowledge.
A receipt is not extraction success; chatter may yield no graph memory. Own `agent:<profile>` plus
`user:alex`/`business:alex` scopes, current grants, attribution, roots, correction versus state
change, valid/recorded history, fading, utility, aliases, consolidation lineage and forget fences
remain. See [contract](contract.md) and the graph lane's [memory graph](brain-view.md).

### Bounded digestion, not a model-name swap

The worker checkpoints coherent fragments of at most 6,000 UTF-16 code units, shrinking them further
to an exact **4,096-token maximum** (`o200k_base` by default), including the serialized system prompt.
It sends at most two earlier same-thread events (800 characters each), 500 preceding fragment
characters, a bounded metadata excerpt, and targeted existing beliefs: indexed lexical matches
(default 8, configurable up to 12) plus bounded source/thread continuity, at most 12 combined.
Unused context is removed before shortening a fragment. Each successful fragment atomically commits
selected memories and a durable cursor, then requeues the same job for its next fragment. Oversized
accepted sources are neither silently truncated nor stranded pending for a larger model. Final
success/processed time follows the last fragment. Crashes/retries resume the committed cursor;
revisions/deletion invalidate source evidence and progress. Pending/failed custody never expires.

`THE_ATLAS_CURATION_INPUT_TOKENS` can lower the 4,096 maximum; a window unable to fit protocol/prompt
framing fails visibly as `curation_budget_too_small`, retaining custody. Other controls:
`CURATION_CANDIDATE_LIMIT` (8), `CONSOLIDATE_EVERY` (16), `MEMORY_WORKERS`,
`SALIENCE_HALF_LIFE_DAYS` (30), `WEIGHT_<RELEVANCE|SEMANTIC|ASSOCIATION|RECENCY|IMPORTANCE|USEFULNESS>`,
`TOKEN_ENCODING` (`o200k_base` or `cl100k_base`) and `RAW_RETENTION_DAYS` (30, nonpositive disables).
All names accept `THE_ATLAS_` and compatible legacy `THREADATLAS_` prefixes.

The service uses Atlas-owned direct OpenAI Responses or the configured OAuth HTTP/SSE route
with bounded JEV. A held provider or missing configuration does not select another provider.
The service worker does not use command adapters, an agent runtime or an app-server. Older
standalone inference test seams remain independent of service digestion.
The actual fictional Luna exercise selected connected responsibilities/reporting, discarded noise,
reconciled a handover with January history, retained a useful final fact from an 11,082-character
source in two calls, and corrected a never-true delivery-owner claim. The real run exposed a model
reasserting the invalidated positive claim; an explicit prompt rule plus target-repeat validation
fixed it in one focused source revision. Invalid model results retry safely, not relabelled truth.
Exact product input counts were 989–3,236 tokens in that run (provider counts differ by framing).
This small exercise is semantic evidence, not general extraction-accuracy or throughput certification.

### Indexed, relevant query serving

Recall uses SQLite FTS5 (Porter/Unicode) plus a persisted random-hyperplane LSH index: 24 eight-bit
bands with one-bit multi-probes. Each index admits at most 96 authorized candidate IDs; at most 192
base memories are materialized and cosine/relevance-ranked. Model and dimensions are fenced before
semantic lookup. This is **approximate** candidate search, not exact nearest-neighbour recall or a
scale/SLA guarantee. It does not load/rank all authorized memory rows or scan/pack pending content.
Non-content freshness still reports accepted/processed times and pending counts under current grants.

Default recall budget is 1,200 exact tokenizer tokens; explicitly requested larger budgets remain
supported (0–100,000). Relevance, not spare allocation, determines output. Admission requires lexical
coverage >=0.34 or compatible cosine >=0.42 (`RECALL_SEMANTIC_MIN_MILLI`, default420). Lexical coverage
remains independent of memory length, embedding availability and word order. An explicit
"In the fictional X archive," query-location preamble is focused to "X:"; the exact scenario token
and substantive question remain, but generic fictional/archive overlap cannot dominate. This never
requires literal name/code repetition by memories or aliases. An 80%-of-strongest relevance gate follows;
strong lexical matches >=0.6, already-admitted requested predicates and relationships on leading
same-scope entities survive so one facet cannot erase another. Salience/utility rank only
eligible evidence; they cannot admit unrelated truth. Up to three direct seeds may add bounded
same-scope entity-object-to-subject relationships, plus bounded same-entity siblings whose predicate
is requested (e.g. maintains AND reports_to). The model-facing context is compact useful content
with minimal time and non-owner attribution. It omits banners, warning prose, memory IDs and
source-event IDs. Full support/root provenance remains in typed memories, receipts and the graph.
Empty/unrelated queries can return an empty context and no memory. A first-turn `session_start`
recall adds a bounded current profile and recent topics before the normal query selection. It does
not replay transcripts, status events, or tell the agent what to say.

Named coded topics (after fictional/project/exercise/task/ticket/fixture) are ranking hints only,
not an additional admission prerequisite. Matching a claim or visible support excerpt adds0.12;
moderate semantic aliases/paraphrases and lexical-only recall retain the same admission thresholds
whether or not the query names a code. Incidental model/version codes and ISO timestamp fragments
are not topic hints. These relevance thresholds are engineering heuristics, not general relevance
certification: moderate-similarity unrelated receipts can still be admitted. An exact
query/predicate two-word phrase adds0.10 to already-admitted ranking. Explicit ISO date/time in a query
adds source-time proximity weight `0.15/(1+distance_ms/300000)` using supporting event occurred_at,
not last-use, ingestion or processing time. Bare ISO query times are interpreted as UTC for this ranking
hint. This neither changes valid_at/recorded_at eligibility nor imposes a global newest-first rule.
`retrieval.specificity` discloses those hints and weights. Explicit before/previous/history/ever queries
may include supported closed states, labelled HISTORICAL with their valid interval; corrections and
retractions still cannot reappear as former true states. Ordinary current queries remain current-only.

Recall removes only recognized standalone answer-control boilerplate before embedding/lexical
scoring, not substantive conditional or technical questions. Duplicate current-query snippets are
not explanatory context. Assistant-only notes consisting solely of a lack-of-supplied-context
answer are not domain facts for direct factual questions; historical/process queries can still
retrieve those observations. Mixed useful facts, user/tool evidence and domain negatives are not
classified as abstentions. These are bounded English heuristics, not a general intent classifier.
No conversational model or hosted reranker is used on recall. Ambiguous pronoun followups may use
only two caller-supplied user/assistant snippets, 600 characters each, for query resolution, not
independent evidence. No pending transcript is returned (`pending_events:[]`); graph lag is explicit.
Optional `THE_ATLAS_EMBED_URL` supports a resident embedding service using the existing exact-ID
`atlas-inference-v1` envelope, bounded to 3s/4MB. HTTPS or loopback only. `EMBED_COMMAND` remains
compatible; embedding failure degrades honestly to indexed lexical recall. There is no recalled
content cache surviving forget/revocation. FTS/bucket triggers synchronously track writes/deletion;
initial indexed backfill is transactional and retains source/credential/table identities.

Actual local HTTP/query/embedding measurements and sample outputs are in
`reports/dreaming-source.json`. They separate first-request serving, warm samples, embedding and
service time. Native adapter/full-path activation and observation are **separate downstream work**;
this source implementation is not a claim that the running production process has loaded it.

SQLite is still single-node. Forget cannot unsend provider requests, erase backups or already
returned consumer copies; credential redaction is not perfect DLP. Approximate semantic retrieval,
model errors, unbounded queue growth when input exceeds processing throughput, and large explicitly
requested recall windows remain practical limitations, not a promise of cognition or Zep parity.

## Fair event scheduling and specific historical recall — 2026-11-07 follow-up

Event-memory claims use a persisted three conversation-service turns to one oldest-work turn.
The current sustained-use revision gives a selected human conversation a bounded24-claim focus
lease, then rotates focus to the least-recently-claimed eligible human conversation; unseen ties
favor latest accepted intake. Independent workers serve other heads while that conversation is
running. There is no age cutoff that can strand an already-overdue conversation outside the fair lane.
Oldest turns use original event accepted_at/rowid, not chunk requeue time. Each conversation's oldest
unfinished event is its sole head: running leases, retries/backoff and incomplete fragments block
later events in that same conversation, while independent conversations can run concurrently. A
persisted claim clock, focus lease and per-thread service cursor survive reopen/multiple workers.
No sources are dropped, marked processed en masse, replayed or moved into recall. This is a service
allocation policy, NOT a universal latency bound; a long source or retry can still delay its own
conversation, and sustained input above provider throughput still grows backlog.

The additive non-content tables are `memory_schedule_clock(singleton,sequence)` and
`memory_thread_schedule(workspace_id,agent_id,thread_id,last_claim)`. Existing jobs, source revisions,
cursors, credentials and graph identities are preserved. The initial live FIFO observation remains a
failure: original LDN7 was0/8processed behind2651older jobs at6minutes. The initial coded-topic0.62
admission prerequisite and its empty-LDN7 success claim in7082fe2 were withdrawn. With that restriction
removed (no substitute coded-query gate), a fresh same-readonly-snapshot baseline/corrected comparison
still admits the unrelated329token LDN7 receipt while all8original events remain pending. This is an
unresolved relevance failure, not abstention success. Correct dated comment2030 still ranks first in
1144tokens rather than being displaced by2017/generic receipts; the Neptune query returns0tokens.
These are source diagnostics, not native answer-use or processing proof. Targeted Overwatch
activation/outcome is separate. Exact corrected source/test/readonly evidence is in the follow-up handoff.

## Fact-selection source repair, not production acceptance

The curation prompt now explicitly retains useful user-supplied fictional working relationships as
scenario-qualified **agent-private episodes**, not Alex preferences or business truth, without
mechanically retaining every message. Routine ACKs and lack-of-evidence answers normally yield no
knowledge. A real isolated gpt-6-luna source fixture selected three relational/qualification notes,
resolved a contextual reviewer, and discarded both ACK and denial (four calls, exact inputs
1,330–1,941 tokens). Its initial recall omitted a stored reporting relation; the requested-predicate
same-entity expansion repaired that serving defect without repeating model extraction. Four persisted
edges are connected through actual same-scope entities, and the unrelated packet is empty. This is
source fixture evidence, NOT a new native session, freshness guarantee or overall acceptance.

`POST /v1/memory/jobs/:current_job_id/reprocess` is an explicit authenticated, idempotent memory-only
remediation operation. It requires agent write access, expected_revision and a non-content reason_code;
only a current completed upsert with retained content qualifies. A new memory job and immutable
`memory_reprocess_requests` audit link retain the previous completed job, original processed time,
prompt hash, original event/revision/content/roots/accepted time and all existing knowledge/history.
It cannot execute original tools/actions. It does not erase earlier decisions or guarantee model
reconciliation; existing model change/support/lineage fences still apply. Active same-conversation
curation returns a bounded conflict rather than overlapping chronology. No corpus replay is automatic.

A same-readonly-snapshot baseline/corrected comparison now selects both originally omitted LDN7
memories plus the naturally progressed handover/color notes (658 tokens), excludes prior denial,
returns zero for QZX8, and preserves the dated comment2030 packet exactly. At that snapshot original
LDN7 had naturally reached8/8processed; this does NOT repair its earlier6minute/10minute freshness
failure. Original VES8 still had0supportedfacts and, before any supported memory reprocess, its query
now correctly receives an empty packet rather than a prior denial or unrelated note. The repair does not invent missing source
facts: targeted audited memory remediation and changed native behavior belong to activation owner
t_fc720392. No production lifecycle, config, grants, queues or native sessions changed in this source
phase. Exact local evidence is in D:/Projects/TheAtlas/evidence/selection-repair/.

## Original alpha source/fact path (unchanged; historical verification)

The following map describes the original API path, not the new event-memory capabilities above.

This is a bounded, runnable context-memory product milestone. The map documents actual claims, not
an imported platform checklist or a full-Zep completion standard.

| Capability                               | State                                         | Practical boundary                                                                                          |
| ---------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Install, local setup, CLI JSON workflows | Shipped                                       | Bun + local disk; generated file-only credentials; runnable complete demo                                   |
| Source text/JSON/messages and revisions  | Shipped                                       | 250k UTF-16 payload limit; explicit timestamp/idempotent source identity                                    |
| Durable asynchronous jobs                | Shipped                                       | One process/serial worker, retry/heartbeat/fencing and restart recovery                                     |
| Temporal facts and provenance            | Shipped                                       | Explicit assertions; deterministic scope-local dedupe; half-open valid/recorded intervals                   |
| Graph navigation                         | Shipped, bounded                              | Exact-label undirected 1–3-hop expansion; no alias/entity resolution                                        |
| Context retrieval and budgeting          | Shipped                                       | Lexical scans, caller-selected spaces, Unicode character budget, 5k candidate cap                           |
| Correction/history/forget                | Shipped                                       | CAS revisions, support repair, payload redaction, orphan-fact erasure; external copies/backups separate     |
| Real natural-language provider path      | Implemented, unverified with live credentials | OpenAI-compatible extraction + embedding; initial host had no supported key; actionable error tested        |
| Semantic retrieval                       | Partial                                       | Adapter/vector storage/cosine available, no configured live run or quality claim                            |
| Isolation and credentials                | Shipped, local-first                          | Workspace credentials, personal/shared spaces, explicit grants/revocation, no enterprise auth               |
| Browser inspection/admin                 | Shipped, minimal                              | Real scopes, jobs, ingestion, source history, correction, forget and context; not a full dashboard          |
| Operations                               | Local alpha                                   | Health, safe request diagnostics, queue/errors, audit, offline backup instructions; no managed failover/SLA |
| Open source                              | See release/readback evidence                 | Apache-2.0, lockfile, CI and obtainable alpha source artifact                                               |

The preceding table describes the initial source/fact alpha. For current event-memory adapters,
see the [connector matrix](connectors.md#choose-a-host). General transcript synchronization,
learned procedures, an arbitrary graph query language, distributed operation, compliance
certification and a live end-to-end model quality benchmark remain outside this verification.

## Useful next improvements

1. Run the configured provider probe with an authorized key before making semantic/extraction claims;
   then evaluate grounded extraction/retrieval on public or deliberately synthetic labeled examples.
2. If query latency matters above the measured small-dataset envelope, implement indexed candidate
   retrieval and batch provenance reads before changing the entire storage architecture.
3. Harden public exposure: TLS termination, request/rate limits appropriate to the deployment,
   credential lifecycle management and a deliberate backup-retention policy.
4. Integrate the authenticated Paradev composer handoff with upstream host support and verify
   automatic turns in the approved application. Check actual provider quality and latency on
   an authorized isolated target before any live activation.

## Focused entity relationships and conversational recall (source)

Recall classifies the latest query plus the two recent compatible messages already supplied by adapter
1.2.4. Narrow entity/name questions follow typed relationships and synonyms and stop at a compact
packet. Domain questions, including a dog-to-work topic shift, drop exclusive unrelated topics and
closed or historically prefixed work predicates. A broad self-profile question still returns a varied
non-agent packet. Unknown predicates remain valid; this is not a closed ontology.

Focused health checks no longer treat functional "working as expected" as an owner's work overview.
Health/inspection and relationship-with requests grounded in a named effective entity stay on that
entity. Spouse/child/sibling slots require actual relationship predicates instead of admitting task
prose mentioning family or a parent task. Current company relationships prioritize state predicates;
source-dated plan/expectation and past-event labels prevent open old plans from looking like current
status. These bounded heuristics do not resolve contradictions, close source intervals or delete
history. Broad self-profile and first-turn continuity remain intentional, budgets remain caller
controlled, and ordinary semantic aliases/lexical fallback remain covered by existing regressions.

`POST /v1/memory/entities/repair` is the provenance-CAS amendment for one generic ownership claim and
its existing typed pet claim. It can record name history as an entity equivalence, invalidate an exact
mistaken retraction, and close only that retraction's overgeneralized sibling. It does not replay
sources, call a provider, or rewrite valid time. Graph reads expose predicate-sourced entity types and
the original object text, including a superseded name. The activated serving commit is
`85c7b80cd85783b2561c2949933fe749eef48bdd`. Live reconciliation used the existing correction
source, preserved history, and did not replay intake; evidence is
`evidence/entity-focused-recall/activation.json`.
