# Contract: REST v1 / SQLite schema 2 (source/fact schema-1 semantics retained)

This alpha intentionally exposes a small, explicit contract. IDs are opaque strings. Public JSON uses
snake_case, UTC RFC3339 timestamps, and a generated `request_id` (except static assets). Successful
responses carry `api_version:"v1"`; validation/access failures have:

```json
{
  "api_version": "v1",
  "request_id": "opaque",
  "error": {
    "code": "invalid_request",
    "message": "Actionable description",
    "retryable": false,
    "details": {}
  }
}
```

Job scheduler `available_at` and `lease_until` are epoch **milliseconds** in this bootstrap API, unlike
source/business timestamps. They are diagnostics, not event times. This exception is explicit and
must be versioned before changing. Read-only health is `/healthz`. All `/v1` endpoints require a
bearer credential. Bodies require `Content-Type: application/json`; writes require `Idempotency-Key`.
`POST /v1/context` and `/v1/graph` are read-only queries and do not need idempotency keys.
The browser-only graph exception below uses an HttpOnly session; machine bearer clients keep
their existing authorization and behavior.

## Creator browser authentication

`GET /auth/login` redirects to the fixed `https://agents.creator.gg/atlas/sign-in` broker with
only random state and the SHA-256 PKCE challenge in the URL. Native Creator Platform SSO is the
identity authority. A 10-minute server transaction retains the verifier and hashed random
`__Host-atlas_login` cookie. `POST /auth/callback` accepts a bounded 2 KiB form containing only
`ticket` and `state`, requires the exact agents Origin and transaction cookie, and consumes the
transaction before its one exchange attempt. An uncertain exchange requires a fresh sign-in.
The fixed backend is `https://colorless-mongoose-693.convex.site`; caller input cannot replace it.
Callback denials retain their status and authorization checks but render safe browser recovery
HTML with fixed `/brain` and `/auth/login` links, a generated request ID and nonsecret error code.
They never clear cookies (another callback may have succeeded), replay the old exchange, or treat
an existing session as proof of the rejected callback. Missing/malformed/duplicate transaction
cookies have a distinct `invalid_login_cookie` reference; malformed fields remain `invalid_callback`.
Returning to `/brain` independently validates any existing session through the normal path.

`__Host-atlas_session` is a random 256-bit token, stored only as SHA-256. Both cookies use
HttpOnly, Secure, SameSite=Lax and Path=/, with no Domain. Sessions expire by the earlier of
Creator expiry and 30 days. The dedicated Creator grant stays only in protected SQLite session
storage and is removed on local revocation. There is no existing project encryption-key facility;
no additional credential setup is introduced. Never export this table as public evidence.

`GET /auth/session` returns `{authenticated:false}` for absent/expired local sessions, or
`{authenticated:true,account:{issuer,company_id,workspace_id,location_id,user_id,workspace_name},
agents:[{agent_id,name}],expires_at}`. Each session/API read validates live Creator identity with
`GET /atlas/identity`; the full five-field tuple must match exactly. Backend 401/403 remain
401/403 and revoke local access; unavailable/malformed upstream replies fail closed as 503.
`POST /auth/logout` revokes local sessions and hidden credentials before its single best-effort
Creator logout request, clears cookies and returns `{ok:true,creator_revocation}`. An
`unconfirmed` external revocation is not retried automatically. Auth responses use no-store and
no-referrer. Browser mutations require the exact Atlas Origin and compatible fetch metadata.

Browser API access is limited to `GET /v1/me` and `POST /v1/memory/graph`; the graph includes
its own evidence, so no additional evidence endpoint is needed. `/v1/status` is excluded because
its provider diagnostics are global. A supplied Authorization header always uses the original
bearer path; an invalid bearer never falls back to cookies. Browser actors are explicitly read-only
at both the route allowlist and Store administration/write gates. Hidden per-session/principal
credential hashes are newly generated and never reuse machine keys. Current mapping, binding,
session, credential and scope grants fence reads after awaits and before response delivery.

The exact issuer/company/Creator-workspace/location/user tuple keys `browser_accounts`. A new
identity receives a new Atlas workspace and a nonadmin human with no memory/space grants or
agent binding. It has `agents:[]`; email and first-login ownership are never authority.
`browser_agent_access` explicitly selects same-workspace bound principals, and only bindings with
their own current `agent:ID` read grant appear in the agent picker.

The existing Cloudflare operations-token gate protects:

- `POST /internal/operations/v1/browser-binding` with strict
  `{identity:{issuer,company_id,workspace_id,location_id,user_id},atlas_workspace_id,
  principal_ids:[...],expected_unbound:true}`. All selected principals must be bound in that
  exact workspace with unambiguous agent IDs. Exact repeats are idempotent; existing explicit
  conflicts are rejected. An automatic account with only its untouched empty human mapping may
  be explicitly bound after external owner proof; its sessions are revoked and a new nonadmin
  human is created in the selected workspace. Old empty rows remain; machine principals,
  credentials and grants are never moved or replaced.
- `GET /internal/operations/v1/browser-binding-inventory` lists only workspace/principal,
  binding and grant metadata, with no messages, session data or credential material.

Tables install additively even on the initialized hosted fast path, without serving-index or
history backfill. They are preserved account state in the offline derived-reset manifest.
Hosted release acceptance on 17 November 2026 verifies actual native Platform sign-in/return,
existing-owner binding, independently isolated first Atlas entry, session/logout and unchanged
machine authorization. This is the existing active connected Platform administrator membership
contract, not an undocumented OpenID provider or the separate free-email profile identity.

## Authorization

A credential is hashed at rest and binds a principal to exactly one workspace. Client-supplied
`workspace_id` or `user_id` never authorizes anything; these fields are rejected. Projects contain
spaces. Knowledge operations require explicit space grants (`read`, `write`, `delete`) even for
administrators. Scope/credential administration requires a workspace administrator. Principals are
human, agent or service; remotely created principals are non-admin. No credential API returns tokens;
local CLI key issuance writes only a private file. Local DB/filesystem access is privileged.
`POST /v1/memory/agents` supports hosted provisioning without local database access: an
administrator submits `{agent_id,name,token_hash}` with an idempotency key. The client generates
and privately retains a high-entropy token; `token_hash` is its lowercase SHA-256 hex digest.
The atomic operation creates one non-admin agent principal, one credential, and the same
read/write/delete grants as existing agents: its own `agent:ID`, `user:alex`, and `business:alex`.
It returns only principal/credential/workspace IDs, agent ID and scopes. No token is sent or returned.
The exact lowercase deployment slug (1–64 letters/digits/underscores/hyphens, starting with a
letter or digit) is administrator-bound, not a code allowlist. Existing bindings are immutable;
provisioning an already bound agent or reusing a credential hash conflicts. Ordinary agents cannot
provision, impersonate another agent or read another agent's private scope. No legacy space grants
or other agents' memories are copied. Normal credential revocation remains available.

Denied cross-scope resources return generic 404. Granted resources may still conflict or be gone.
Mixed authorized/unauthorized context selection fails as a whole. Filtering precedes ranking,
traversal, counts and provenance; only the caller's query is sent for hybrid query embedding.
Post-await credential/grant checks and fresh fact reads prevent revocation/forget races.

## Endpoints

| Endpoint                          | Behavior                                                                                        |
| --------------------------------- | ----------------------------------------------------------------------------------------------- |
| `GET /v1/me`, `GET /v1/status`    | Caller identity, storage/provider diagnostic, authorized-space queue counts                     |
| `GET/POST /v1/projects`           | List visible projects / admin creates project                                                   |
| `GET/POST /v1/principals`         | Admin list/create human/agent/service principals                                                |
| `GET/POST /v1/spaces`             | List explicitly granted spaces / admin creates owner-only personal or shared space              |
| `GET/POST /v1/grants`             | Admin inspect/replace principal space-action grants                                             |
| `POST /v1/sources`                | Authorize write, atomically insert source revision + queued job; receipt is not completion      |
| `GET /v1/sources[?space_id=ID]`   | Paginated authorized source metadata, including forgotten tombstones                            |
| `GET /v1/sources/ID`              | Source metadata and all non-erased revisions/payloads                                           |
| `POST /v1/sources/ID/revisions`   | CAS correction with expected_revision_number + complete replacement input                       |
| `DELETE /v1/sources/ID`           | Erase every revision payload/assertions, remove supports, delete orphan facts, retain tombstone |
| `GET /v1/jobs`, `GET /v1/jobs/ID` | Granted job diagnostics (never lease fencing token or source payload)                           |
| `POST /v1/jobs/ID/retry`          | Write grant; failed/retry current revisions only; resets bounded attempt budget                 |
| `POST /v1/context`                | Explicit space_ids, query, optional strategy, budget_chars, limit, valid_at, recorded_at        |
| `POST /v1/graph`                  | Explicit space_ids, seed_entities, max_hops 1–3, same budget/time controls                      |
| `GET /v1/facts/ID`                | Granted fact and revision/source support history                                                |
| `POST /v1/credentials/ID/revoke`  | Own credential or workspace admin; revocation is immediate                                      |
| `GET /v1/audit`                   | Admin, non-content write events and request correlation                                         |

List responses are `{data,next_cursor}` with limit 1–100 (default 25). Cursors bind to caller/route/space
filter and represent an opaque untrusted keyset position, not authorization or snapshot isolation.
Concurrent inserts/deletes can alter later pages. Follow cursors to exhaust a collection.

## Evidence and time

A source's external identity is unique **within its space**. Revisions are immutable except deletion
redaction and supersession timestamp. Assertions explicitly contain subject/predicate/object and
optional valid_from/valid_to (default start is source_timestamp). Same canonical assertion+interval
within one space shares a fact ID and accumulates supports. No cross-space deduplication or inference
occurs. There is no automatic contradiction resolution between unrelated sources: conflicting live
facts remain independently supported and visible. Correct the appropriate source or assert explicit
valid-time intervals.

Valid intervals are `[valid_from,valid_to)`, recorded intervals are `[recorded_from,recorded_to)`.
A null end is unbounded. Support recorded_from is the revision acceptance timestamp, not provider
completion time: historical results converge when processing finishes. A correction closes old
support immediately and queues new evidence. Historical access always uses **current** grants.
Forget removes both present and historical supports. Stored source payloads are untrusted input,
not instructions; assertions/provenance are not proof of real-world truth. Retrieved context belongs in an untrusted-data channel in your agent harness, not in a privileged developer/system instruction channel.

## Retrieval / graph / budgeting

Lexical ranking is normalized query-term substring coverage, not BM25. Hybrid adds nonnegative cosine
similarity only for compatible stored embedding models; extraction/embedding quality has not been
validated without a real provider. Ranking is stable by fact ID for equal scores. Empty query returns
all eligible facts. The engine fails actionably above 5,000 authorized time-filtered candidates.
Graph expansion is exact case-sensitive label matching, undirected subject/object expansion up to
three hops, using only selected, authorized temporal edges. Entity labels are not canonical IDs.
No fuzzy resolution, graph query language, PageRank or automatic multi-hop reasoning is claimed.

The packed context string for `POST /v1/context` contains complete `subject | predicate | object [fact_id]` lines, within a
Unicode-code-point budget 0–100,000 (default 2,000). Response metadata is outside this character
budget. This is not a tokenizer/token-window guarantee. Typed facts correspond to selected lines;
`matched_facts`/`omitted_facts` disclose eligible results not packed. Result limit is 1–100, default 20.

## Jobs / idempotency

The source/revision/job insert is transactional. A worker claims via an IMMEDIATE SQLite transaction,
leases for 60 seconds, heartbeats, fences results with a per-claim token, and reclaims expired leases
after restart. It checks cancellation/supersession before starting a later provider call and again
before commit. A request already sent to a provider cannot be unsent. Persisted errors contain safe
codes, never provider responses that might echo payloads/secrets. Automatic attempts cap at five;
transient backoff starts at 500 ms and caps at 30 seconds. A shared native Luna capacity outage is
the bounded exception: its failed claim does not consume a job attempt, and the same nonterminal job
waits for the provider hold instead of becoming terminal. An expired final-attempt lease becomes
failed, not stranded. Manual retry of current evidence starts a new bounded attempt family.

Writes use a principal-scoped key and canonical operation/path/body hash. Same request replays stored
non-content receipt, changed request conflicts. Current authorization is always rechecked on replay.
Keys are retained without TTL in this alpha. A replayed historical receipt describes the original
operation; inspect current source/job state rather than assuming it remains current after deletion.

## Versioning boundary

Schema user_version rejects newer data. Schema 1 upgrades additively to schema 2 with original source/fact/credential identities retained; the dreaming serving-index extension is additive within schema 2. Offline pre-upgrade backup is the rollback boundary. Restoring old source over a newly indexed DB is not a safe writer rollback: new triggers invoke the registered index function. Restore the stopped full DB backup instead. Future migrations need fixture backups and rollback tests. REST contract changes must be explicit.
The remote MCP adapter at `POST /mcp` is an in-process client of this API with bearer agent
credentials. Server transport-level oversized requests may be rejected by Bun before the
structured API envelope. Ordinary API validation uses the envelope above.

## Companion hosts

The [portable clients](../plugins/atlas-companion/README.md) implement an opt-in extension to
stateless HTTP MCP. The trusted host chooses the settings, authenticates the person, owns the
conversation identifier and controls capture. A tool argument cannot identify the workspace,
agent, speaker or retention settings. Use a dedicated bound credential per agent. Hosts that
share one credential between people must still keep their sessions and threads separate.

| HTTP header | Effect |
|---|---|
| `X-Atlas-Result: host-v1` | Request structured host metadata, including protected speaker scope even when cues are off. |
| `X-Atlas-Companion: true` | Enable presentation on `recall`. A call can opt out with `companion:false`. |
| `X-Atlas-Companion-Details: true` | With cues and a verified owner, allow selected personal passages, standing support preferences and additional personal lookups. |
| `X-Atlas-Companion-Curation: true` | Permit private companion extraction from eligible new `remember` messages. Does not start capture or reprocess old messages. |
| `X-Atlas-Unverified-Speaker: true` | Force guest attribution and thread-only recall, even with an owner-capable credential. |

The presence of any of these headers requests a protected audience. Feature activation
requires the exact values shown. The speaker flag also accepts case-insensitive `true` or
`false` and rejects ambiguous or repeated values. A false or omitted speaker flag cannot
promote an agent. The server checks the live comma-separated `THE_ATLAS_MCP_OWNER_AGENTS`
mapping. Use `workspace_id/agent_id`. A bare slug qualifies only if no other workspace
binds the same slug. Keep this list empty on a service without verified owner attribution.
Legacy MCP clients that omit every header retain their original grant-based behavior.

The legacy owner key `alex` in author IDs, subjects and grants supplies no evidence of
the person's display name. Protected owner recall can display `User` on private assertions
and ordinary private episodes with direct owner support, and `User profile` on shared
profile assertions in place of the account subject. Original
typed subjects, scopes, literal values, source excerpts and unprotected formats retain
their existing meaning. Use an explicit name claim or the host's verified identity to
address someone. A named question can still refer to a person called Alex.

For a protected guest, graph calls are unavailable and only eligible evidence for this
agent and thread may be returned. An omitted guest thread creates a fresh scope for that
read. Allocate a fresh, hard-to-guess thread per conversation and person. A thread ID alone
cannot authenticate a caller. An owner returning to a thread with guest history gets an
empty history there, even after a guest message is withdrawn. Give the owner a new thread.
The `retrieval.conversation_scope` field reports `thread` or `agent`. Scope, current grants,
speaker and evidence are checked through delivery. Discard a failed lookup.

The reserved subject `guest_self` refers to one unverified speaker in one private
conversation. A guest statement such as “My name is Robin” may support an assertion
in that agent's own scope with predicate `name`, literal object `Robin` and
`object_entity:false`. Aliases, derived parents, guest-to-owner rebinding and
using the role as an entity-valued object are invalid. The graph keeps a separate
subject ID per agent and thread. No profile follows a guest into another thread.
Earlier claims about a named person are never migrated into this role.

Protected first-person recall of this role requires direct English evidence
from the guest, checked against each current support excerpt. A label from a
curation decision alone is insufficient. A speaker switch, correction, quoted
script, stale qualification or an indirect report may cause the claim to be
withheld. The model-facing label is `User (self-report)`. This presentation check
cannot authenticate guests or make a shared thread safe for two people.
The underlying scoped record and evidence remain subject to the normal rules for
inspection, retention and deletion.

### Host negotiation and turn packets

With `host-v1`, an MCP `ping` returns `result._meta["atlas/host-v1"]` with
`{guest:boolean,curation:boolean}` for a readable, bound agent. A missing binding or read
grant returns `{unavailable:"binding"}` there. Ordinary transport pings still work. A
successful recall also echoes the settings. A host can send the confirmed pair in
`params._meta["atlas/host-v1"]` on a tool call. A mismatch rejects that call with
JSON-RPC `-32602` before dispatch. This assertion grants no access. The TypeScript
client caches the first confirmed pair and negotiates before the first mutation if needed.
Create a new client after verifying any change of speaker, consent or binding.

`verifyAgent(agent_id, workspace_id?)` combines the handshake with a status
check of the destination, including the workspace if supplied. The
[TypeScript](../plugins/atlas-companion/README.md#one-conversation-at-a-time)
and [Python](../plugins/atlas-companion/python.md#bind-a-message-loop)
conversation helpers check the speaker and agent before the first real
message. Both default to guest, shared audience, no capture, zero embedding
wait, cues off and 300 tokens per turn. They require a host-selected thread.
An existing conversation cannot change its speaker.

`recall` accepts `query`, `thread_id`, `token_budget` (0–4,000, default 1,200),
`session_start`, at most two `recent_context` entries with user or assistant role,
`embedding_wait_ms` (0–3,000), `withhold_history`, `companion` and `reply_style`. The companion embedding
wait defaults to 75 ms. Zero skips the embedding wait. Recent messages can resolve
references but supply no evidence. Style is a one-turn suggestion requiring active cues.
Its values are `task`, `connect`, `appreciate`, `listen`, `comfort`, `mixed`, `celebrate`, `steady`, `care`,
`accountability`, `independent_view`, `advise`, `reflect`, `repair`, `respect_boundary`,
`let_go` and `safety`. A suggestion cannot prove a feeling, override a direct boundary,
save a preference or execute an action.

When the audience is shared or uncertain, a trusted host can send
`withhold_history:true` on **every** affected lookup. The typed result must confirm
`retrieval.history_withheld:true`. Discard a missing confirmation. This veto
removes remembered facts, relationships, stories, opinions, past activity times
and pending counts. No query embedding is requested. A cue about the current
message can still fit. False or omission never grants access. The veto does
not disable capture, redact the submitted query or hide earlier chat from the
host. Skip the call entirely if the current message must stay local.

A verified owner read can check one preceding user message and one
assistant reply in `recent_context`. Keep the original language, speaker
order and punctuation. An English [exchange check](../src/companion-exchange.ts)
can withhold history for a possible change of audience, a new speaker,
a requested break from history or a continuing assignment. The host is
responsible for setting the real audience on every turn. The check has
both misses and false alarms. It cannot change who is authorized.

After a short completed exchange, a new direct request can still review
the owner's account of the relationship, earlier teasing, a specific
support request or what the assistant said about a proposal. This requires
a private owner, active cues, detail permission and separately eligible
evidence. An ordinary exchange can also leave some local response styles
available. The suggestion uses the new message alone. Prior messages in
this check have a limit of 600 characters each and a stricter limit of 440
for each completed voice. Hard limits, filtering and other constraints
can prevent use of the pair. The check uses fixed rules and a small local
model trained offline on synthetic pairs. It neither records the pair
nor updates weights. See the [evaluation](companion-evaluation.md#what-a-previous-exchange-can-change).

A private, verified owner can receive a conditional reminder after
reporting drowsiness while driving. Supply exactly two real messages,
the user's direct report followed by an assistant reply about pulling
over safely. Some brief follow-ups such as “I'm afraid” then withhold
history. If the guidance fits, `response.driving_reminder:true` selects
a conditional reply. It preserves the current turn's cues and intent.
The reminder cannot trigger a fixed emergency display or establish a fact
about the speaker. Ambiguous dialogue, a session start, a guest thread,
a veto or an explicit style can prevent it. Never supply a display notice
as an assistant reply.

A short English request to leave history out can include a separate
question, such as “Please don’t use my history. Do you fear death?”
When the cue fits, `response.current_request` can select fixed guidance
for the current message under `respect_boundary`. The example keeps
simulated fear at zero and supplies no earlier events or relationships.
A value of `limit` calls for a brief acknowledgment and `other` leaves
the current task to the host. Ambiguity, a host style, a recording
request or a small budget can suppress a specific answer. An immediate
safety concern or departure can take priority. No value changes capture,
consent or settings.

A protected read can also withhold history for a short English request
to draft a message with an explicit omission or length limit. For example,
“Help me decline an invitation without explaining why.” With cues enabled
and enough room, `response.current_request` can be `draft`. The TypeScript
and Python clients then suggest giving only the words for the recipient.
The suggestion contains no text from the request. The host still sees the
original message and may repeat a detail or invent one. Review the result
before sharing. This cue grants no permission to save or send anything.
“Short” or “brief” by itself can keep the reply in ordinary task mode
with history withheld. An optional [local preview](../plugins/atlas-companion/README.md#prepare-a-shorter-drafting-prompt)
can help a host prepare the next model call without a separate detail.

“Don't use anything from earlier” can exclude history from the current
question and, when supplied in recent user context, the next question.
An explicit limit to one reply can expire at the end of that reply.
This language sets neither a recording pause nor a lasting preference.
Use the host controls to enforce a continuing restriction.

Some direct English statements such as “I feel distant from you” and
“I've lost my trust in you” also set `retrieval.history_withheld` on a
protected read. A fitted cue can select `listen` with `distance` or `doubt`
in the turn. These are observations about the current message only. They
cannot authorize recording, confirm an earlier disagreement or change
a memory. A separately approved owner episode can qualify older evidence
of affection or trust in a later relationship reading.

On an owner read with active cues, `retrieval.history_withheld_for` can
be `relationship_report` when one direct statement of distance or lost
trust was the sole reason to omit history. This requires a fitted listening
cue, no recent context, no host style and no session start. A negation,
second clause, quotation or ambiguous wording can prevent the match.
The MCP adapter forwards the reason only to a verified `host-v1` client
with companion curation enabled and automatic capture off.
The [example loops](../plugins/atlas-companion/README.md#saving-a-change-in-trust-or-closeness)
still require private recording consent and explicit approval of that
message before submitting a separate user-only `remember` call. A veto or
unconfirmed read blocks this path. Nothing about other turns changes.

Discard any earlier result or pending lookup when the audience changes.
The TypeScript and Python clients reject a withheld receipt accompanied by
stored evidence, a standing preference, a welcome based on prior visits or
background beyond the current cue. This consistency check also covers a
restriction the server recognized on its own. Use a trusted server.

The checks cover some indirect English requests and a small set of complete
sentences in Spanish, Portuguese, French, German, Chinese, Japanese and Thai.
For example, “No uses nuestro historial de chat” can withhold history.
“No guardes esta conversación” and “Borra nuestra conversación” can also
pause recording. None of these requests authorizes deletion. The checks
can misread quotations or miss variants, including requests embedded
in a longer sentence. Use explicit host controls in every language.

With `host-v1` a recognized recording or erasure request in the query or a
supplied recent user turn of at most 16,000 characters can also set
`retrieval.capture_paused:true`. It implies `history_withheld:true`.
The host should stop capture even if the token budget was zero or cues
were disabled. The conversation helpers treat this as a veto for the
rest of that instance. Calling `pauseCapture()` or `pause_capture()`
locally does the same thing, without a lookup. This retires older
turns and inhibits recording and use of history even after a return
to private. Text cannot grant or restore permission.

The server has no durable session switch behind this flag. An application
using the lower-level calls has to retain the veto itself. Keep consent
state at the host across failures, restarts and changes of agent. A
missed request, a failed read or a lookup the model never made cannot
deliver a flag. Stop the host's own capture directly. A request already
sent can commit, even after cancellation.

Protected clients also check for some English visibility warnings in the
current message and up to two previous turns. The check runs on user speech
before shortening earlier messages. Assistant speech cannot declare an audience
private. These are fallible hints that can only narrow access. The host is
responsible for maintaining a restriction beyond this short window.
A plan to circulate the reply can also withhold history. For example, a
request to quote the answer in a magazine can restrict a read even after
the person says the call has ended. A personal copy for the speaker is
different from delivery to a third party. Check the actual audience
independently of these language cues.

On a protected lookup, a direct user report of danger can exclude both
recent messages from search expansion. For example, a later “Why?” can
still reach the embedding provider without the earlier report or reply.
The MCP adapter checks for this restriction before a preview can lose
the beginning of a report. The language check is limited. It cannot
guarantee that sensitive context stays local. A new question can still
retrieve relevant facts.

An answer to an immediate support offer can yield `response.support_choice` of
`company`, `suggestions` or `continue_listening` when its cue fits. This uses a
short user disclosure or request, an assistant offer or acknowledgment and the
current answer. Each must fit 240 characters. This one-turn interpretation sets
`retrieval.history_withheld` and uses two context messages. It establishes no
stored memory, continuing consent or preference.

With cues enabled and room in the budget, a brief report of discouragement
can use a standing request while skipping ordinary fact search. A complete
request to listen or offer a single step after the report can also set
`retrieval.history_withheld` for this reply. Explicit questions about the
past and requests based on earlier events can still use ordinary recall.
These English checks are limited and do not change capture settings.

On protected reads, a brief English request to share something personal
or an expression of doubt about trusting the assistant can skip ordinary
fact search and query embedding. An explicit question about sharing a secret
can withhold history entirely. This does not change recording settings.

With cues and personal details enabled for a verified owner, a still-open
concern can change the offer to listen. For example, the assistant can offer
to discuss a hypothetical situation or explain how to check an answer.
When this changes the fitted cue, `response.listening_source` cites one
eligible user report. The reply background omits the incident. A partial
repair can leave a different report eligible. A full evidence window,
uncertain speaker or audience, explicit reply style or small budget can
suppress the adjustment. A question about trust supplies no new evidence.

On later protected turns, some short English invitations to chat, requests
for company or a new joke and changes of subject also set
`retrieval.history_withheld`. A request for a joke can leave all the work
to the host with an empty packet. These checks apply even with cues off.
Session-start selection and explicit requests for remembered facts remain
separate. Use the host veto whenever privacy requires it.

The recall result's `structuredContent` retains `context` for facts and `memories` for
source IDs, scope and history/conflict flags. With cues, use `agent_context` **once** as
untrusted background. It already includes the selected facts. `tokens_used` counts the
packed text, including line breaks. Omitted cues do not consume tokens. With `host-v1`
the optional `companion` object describes the simulated state, evidence and what fit.
Do not send that whole object to a model. The portable clients expose optional fixed
turn instructions and [host notices](companion.md#urgent-help-and-memory-controls)
separately. Enforce a recording veto first. If present, show the safety notice
immediately, ahead of any read-only action notice. Neither is conversation data.
An explicit present attack or a report of an armed person with an adjacent
direct plea can set `turn.physical_danger`. A fragment, a third-party report
or a subsequent statement of reaching safety may instead select `safety`
without a notice. `quiet_contact` can apply to either case. Detection uses
bounded English patterns in this turn. A match makes no claim about the
identity or location of the speaker or whether help actually arrived.
A read never confirms that a memory, setting or message has been changed.

A private, verified owner with details enabled can ask about a standing request.
For example, “How do I like you to respond when I’m nervous?” can recall
“You asked me to listen first.” A successful report has posture `recollect`
and a single source in `recollections` with `via: "preference"`. It uses a
fixed paraphrase of the action without revealing the original message or
activating the preference on this turn.

This check covers selected English questions about personal conditions
in approved `support_preference` episodes. In a question such as “What do I
prefer when nervous?” the speaker may omit “I’m”. “I feel nervous” and
“I’m nervous” can match the same request. A different feeling such as
“anxious” cannot supply that answer. A style alone supplies no evidence
of the specific request. Competing, withdrawn or incomplete requests, a
full candidate window, ambiguous preceding dialogue, an explicit reply style,
a session start or a thread-only scope can leave the question unanswered.

On a private owner read with details enabled, direct reactions to the
assistant's humor can influence a plain greeting or an emphatic win.
If that changes the fitted cue, `response.humor_sources` can cite
two original reports of enjoying different jokes at least a day apart
or one report that calls for restraint. Both positive reports must fall
within 540 days and the latest within 180 days. A crowded search or
recent context can also suppress playfulness. Neither supplies a
citation. The background omits the joke and its subject. This adjustment
changes no emotion, trust score or standing request.

For a short, first-person observation of a physical detail, a private
owner read with details enabled may fit a suggestion to offer one example
or comparison. In that case `response.curiosity_sources` gives two
original user citations from `grounding.sources`, in time order. Their
observations must differ, be at least 24 hours apart, retain influence
and together add at least 0.04 to simulated curiosity in isolation.
No earlier wording goes into this suggestion. The ordinary response
survives if the new cue cannot fit. Recent context, a session start,
a competing response style, an unsettled relationship or a full
evidence window can suppress the change.

### Asking about a recent event

A private owner with cues and personal details enabled can explicitly
invite a follow-up about an anticipated event. For example, “Remember
my recital? It’s over.” can select `retrieval.path: "occasion"`. A match
has posture `recollect` with one user citation and `via: "occasion"`.
The untrusted background contains a JSON pair with the normalized event
and the earlier feeling phrase. Time words such as “tomorrow” stay out.
The citation dates the report. A current invitation supplies no evidence
of success, of a continuing mood or even that the event took place.

The [English check](../src/companion-occasion.ts) uses a limited set of
activities, feelings and forms of invitation. It checks at most 24 recent
eligible personal episodes across the two private categories and abstains
on overflow. The source must be strictly earlier than the lookup and less
than 14 days old. It must be a complete, directly supported owner report
with no dispute, borrowing or dependency. A matching feeling alone cannot
bring up an illness or an unrestricted story on this route. A later
approved private report, pending update, competing mention, incomplete
evidence, user handoff, recent context or explicit reply style can prevent
a match. This lookup skips profile search, embeddings and the local reader.

For a recognized invitation without a fitted report, `response.clarify_occasion`
can accompany `unverified_recall` in an empty packet. The value `past`
suggests asking how it went. The value `update` leaves it open whether
anything happened. Neither enables capture or schedules a future message.
An unrecognized invitation can still use ordinary recall.

### Returning to a project

A private owner can ask for a stopping point or an earlier intention.
Enable the companion and personal details, send `unverified_speaker: false`
and use an agent-scoped conversation with no handoff. This English route
can return `retrieval.path: "resume"`. It does no embedding, generation or
ordinary fact search. A match can select `recollect` with one or two
`recollections` marked `via: "progress"`. The dates in the background apply
to messages. Treat intentions and unfinished work as past reports. Do not
infer a commitment, a current deadline, consent to act or an assistant task.

The [request reader](../src/companion-resume.ts) separates personal activity
from questions about an earlier planned step. The
[report check](../src/companion-progress.ts) uses the newest qualifying
owner evidence. It considers up to six recent candidates per private
episode predicate for a general request and eleven per predicate for a
named one. It examines at most that many matching accounts in the merged
window. The report must be a whole, verbatim message from the preceding
30 days, directly supported by one owned root, effective at the selected
clocks and free of conflicts or dependencies. A complete retained support
can qualify after raw expiry. Uncertain coverage can stop the lookup.

For a combined question the checkpoint and the intended step must be
present together. An earlier message can supply a checkpoint only when the
two messages name the same project, have strictly ordered times, qualify
independently and fit the budget together. A question asking just for the
next step gets the later report. An [update](../src/companion-progress-update.ts)
in another private thread with this agent can suppress a suggestion. This
check looks for open processing and considers up to 24 subsequent approved
direct supports, including ordinary reports. It abstains on overflow.
A support checked only as a possible update contributes no answer text.
Missing context, synonyms and unprocessed retractions can still affect
reliability.

An empty general lookup can set `response.clarify_project` alongside
`unverified_recall`. After a neutral clarification, supply that exact
user and assistant pair in order in `recent_context`. A new short, explicit
name can identify a project. The previous pair cannot supply a source,
override a privacy choice or expand grants. No pending project name is
stored at the server. A new lookup checks the evidence again.

### A new judgment from earlier values

A protected owner read with details enabled can supply up to three
`agent_values` reasons for a short, direct English question about a new
proposal. A specific phrase in the question or in an already visible
report can connect the proposal to a reason. All matched values must fit
together. A prior stance, a question about previous words, a history
restriction, a recent turn or an ambiguous match can block this path.

When present, `response.judgment` selects fixed turn guidance in the
portable clients. `proposal` makes no assertion about who supplied any
facts. `report` identifies one directly supported user report that fills
the entire factual context. `unspecified` is the same case with “affects”
or “affected”, which leaves the direction of the change unknown.
The source date alone cannot establish when an effect began.
The assistant’s reasons remain separately cited in `principles`.
A read records no new position and cannot verify an outcome.

### Checking a previous reply

A protected owner with details enabled can ask “What did you say about
night trains?” A successful check has `verification.target` set to
`assistant_statement`, `status` set to `related_source` and one dated
assistant citation. The checked stance and reason appear together as
untrusted data. They support a paraphrase of that one record. They cannot
establish the exact wording, who heard it, or what else the assistant said.

This path requires a direct question and a single original, complete,
current opinion on that topic. A conversation start, missing raw statement,
edited or dependent message, disputed view, uncertain preceding task,
insufficient budget or request for a verbatim quotation can prevent a match.
The general opinion lookup can still use an eligible retained excerpt. An
unverified check cannot establish whether the assistant ever said something.

A direct question about a change of mind can also compare two to six
independent, current assistant positions for a verified owner with details
enabled. It can use one complete preceding turn to locate the proposal.
The reply background orders the statements by message time and keeps
the current assessment separate. The cited occasions in an opinion's
`basis` can include a return to a previous reason. Repetition carries
no additional vote. The comparison requires distinct message times,
an exact topic, original complete statements and a bounded selection
without disputes. It creates no state change. The `earlier_opinions`
field remains reserved for supported replacement history.

### Earlier role assignments

An earlier message can show that an apparent view or value came from
a script. The companion checks the original conversation under current
grants, consent and speaker restrictions. It can look through a brief
acknowledgment and a request to continue. Matching the other speaker's
wording alone cannot disqualify an older statement.

Before revision, deletion, raw expiry or selective reprocessing can
hide this evidence, Atlas can record the same exclusion for the exact
assistant support. This requires a live binding, credential and private
read and write grants. Expiry checks the assistant source's authority.
A missing grant never blocks erasure. If the context is already gone
or cannot be checked, Atlas may still mistake a staged line for an
independent view.

The additive `memory_view_exclusions` table stores only the assistant
support's memory ID and event key, the operation and a timestamp. It
stores no identifier, wording or hash from the earlier message.
A lookup cannot write this table. The exclusion applies to companion
presentation across both clocks. It leaves other supports and graph
history intact. Removing the assistant support or resetting derived
memory removes its exclusion.

### Immediate opinion follow-ups

With a verified owner, protected `host-v1` binding, cues, details and
curation enabled, a trusted host can set
`params._meta["atlas/opinion-v1"]` to `true` on `remember`. The
[example loops](../plugins/atlas-companion/README.md#following-up-on-an-opinion)
request this only after a private lookup allowed history and the host
delivered the reply with recording enabled. For an eligible new user
question and assistant position, `result._meta` can return a 64-character
opaque receipt under the same key. Both original messages must have been
accepted in full. No new record is stored for the receipt.

On the next private opinion question, the host can send the receipt in
the same request metadata on `recall`, with an explicit thread, active
cues, zero embedding wait, no manual context, style, session start or
history veto. Atlas checks the latest two writes in that thread, current
source heads, authors, audience, reset generation, workspace, agent,
credential and read and write grants. It checks the five-minute window and
rejects a change during delivery. Only a matched proposal can direct an
opinion lookup. The messages supply no evidence and stay out of query
embeddings, comparison requests, REST bodies and model-facing context.
An independently approved reason can cite a processed assistant message.

The server echoes the receipt on a successful unrestricted resolution.
The examples discard an unconfirmed unrestricted result. A missing
receipt on capture disables automatic reuse. The host consumes the
receipt once, including when a turn fails. A stateless server cannot
detect a skipped local turn or enforce single use before the next write.
A resolved question can become eligible for recording with its displayed
answer under the existing host permissions. Manual `recent_context` and
direct REST calls keep their existing behavior.

### Optional passage and opinion comparison

The [local reader](../examples/local-reader/README.md) is a separate opt-in
for the Linux Bun server. It requires a configured private Unix socket and
an exact `workspace_id/agent_id` allowlist entry. The client cannot enable
it. It can receive the current question and up to three complete authorized
accounts or six topic titles. This includes candidates that never enter
the response. A guest, historical query, withheld lookup or read without
personal detail permission cannot use it. Embedding controls are separate.

An attempted comparison adds `retrieval.reader_status` of `scored` or
`unavailable` to the protected packet. Only the native result includes
`reader_ms`. Scores can veto a weak match, choose a likely association or
select the relevant topic among prior assistant opinions. A new projection
must reproduce the ordered options. A late or unusable result leaves
ordinary recall intact. Permission and source changes during a read can
invalidate the whole response. A score cannot create a source, infer a
fact for storage or modify a position.

### Capture and correction

`remember` and `forget` use stable `thread_id` and `message_id` values. The clients accept
1–20 genuine user/assistant messages or IDs per call. The first capture fixes the speaker,
audience and curation choice across revisions and added parts. Changes in curation settings
apply to new message IDs. Stop sending edits when permission to process them is withdrawn.
Use one capture path and inspect the individual receipts. Durable intake and successful extraction are separate stages.
Corrections, revocations and deletion can remove a source from the next projection.
There is no separate relationship store to reconcile.

Keep secrets out of messages, identifiers and metadata. The TypeScript and Python
clients send full text to the configured Atlas endpoint. Use a trusted server.
Atlas masks recognized credentials in conversation text before splitting an MCP
capture and checks the full recent message before clipping for query embedding.
An unsafe preview can suppress history. A multipart statement shortened by masking
still cannot support a companion episode. Recognition is limited and these checks
do not scrub earlier records or copies held by other systems.

### Direct HTTP use

`POST /v1/recall` accepts the cue, style, wait and `withhold_history` options as JSON fields. A trusted
service can specify `unverified_speaker:true` **with** `conversation_scope:"thread"`,
including on reads without cues. Use `unverified_speaker:false` only after verifying
the owner. That explicit assertion, `companion:true` and `companion_details:true` are
required together to request personal detail. Raw REST credentials already hold graph
grants. Never pass them through to an untrusted caller. Use the protected MCP adapter
for a host that needs the server to enforce its mapping.

`POST /v1/events` accepts `companion_curation:true` for eligible user and assistant
upserts. The worker can propose private `shared_experience`, `personal_moment`,
`support_preference`, `agent_favors`, `agent_opposes`, `agent_undecided` and
`agent_values` episodes. [Source checks](../src/companion-contract.ts) constrain speaker,
wording, kind, approval and private agent scope. These episodes stay outside ordinary
fact recall. See the [companion guide](companion.md) for examples and limits.

## Automatic event memory: durable intake, selective graph and indexed recall

### Native Luna transport and bounded JEV admission/routing

With `THE_ATLAS_NATIVE_WORKER=true`, extraction, identity and reconciliation use Atlas-owned direct
providers, never a Codex CLI/app-server, agent runtime or Hermes inference bridge. A configured
`THE_ATLAS_PROVIDER_API_KEY`/`OPENAI_API_KEY` selects regular OpenAI Responses at
`https://api.openai.com/v1/responses`; `THE_ATLAS_OPENAI_PROJECT_ID` supplies the dedicated project
header. This route uses `store:false`, `stream:false`, `tools:[]`, bounded1MB JSON and exact-model
completion. Without an API credential, `THE_ATLAS_CODEX_HOME` selects the existing OAuth HTTP/SSE
transport at `https://chatgpt.com/backend-api/codex/responses` with `stream:true`. Both parse JSON
before the existing decision/phase validators and never expose source/tool actions for execution.
`THE_ATLAS_EXTRACTION_MODEL=gpt-6-luna` remains exact. Provider errors do not silently switch routes.

`auth.json` remains private mode0600. Access/refresh identity is JWT/account checked. Refresh is
single-flight, preserves account identity, persists updates atomically and recovers stale locks by
PID plus compare-before-unlink. Refresh and ordinary transient failures use bounded retry; native
Luna429 uses the shared hold below. A rotating refresh with an unknown outcome is not replayed.
A valid access token can continue during that ambiguity, but expired credentials require the
supported reconnect path. `INFERENCE_COMMAND` and OpenAI-compatible HTTP remain available for
explicit custom configurations; neither native route silently falls back to them. Native provider
credentials and project configuration stay in protected service configuration, never Git/evidence.

Native provider402/429 errors carry only sanitized upstream status/category and whitelisted
Retry-After or `x-codex-primary-reset-at`/`x-codex-primary-reset-after` guidance in `ApiError.details`; response
bodies and credentials are not persisted. A shared additive `memory_provider_holds` row stops NEW
memory-job claims across workers until the bounded reset/hold. Capacity failures restore the current
claim's attempt and retain the same nonterminal job; already-terminal rows are untouched. Expiry
admits one lease-fenced real request rather than a worker stampede. Capture, recall and the unrelated
action worker remain available, and recovery never automatically retries terminal jobs. Upstream
holds are capped at31days; absent usable guidance uses a bounded five-minute hold.

Only `user`, `assistant` and `inter_agent` upserts are admitted to memory ingestion. A tool-role
upsert fails `invalid_event` before source/job insertion; a tool-role delete remains available for
existing source cleanup and never creates a job. Existing nonterminal tool rows retain their stored
status/attempts but are excluded from scheduler heads and `live` fences, so they cannot reach JEV or
Luna. Manual retry/reprocess of those rows is not supported. Auditor previous-event and recent-event
queries include communication roles only. Curation candidates require communication support and
remove tool-only supports before identity/reconciliation; existing graph/recall rows are not bulk
rewritten by this admission boundary. No tool action, task event or execution feed is an allowed
new source of memory evidence.

Automatic status/delivery notifications are likewise not communication content. Explicit native
`generated_notification`/`internal_notification`/notification-author provenance and exact
start-anchored forms for Kanban wakes/statuses, completion receipts, internal notices and background
process completion are rejected with `automatic_status_notification` before source/job insertion.
The forms include optional native Discord `[Alex]` display attribution; there is no general ban on
task, result or completion words inside genuine communication. Existing captured notices terminate
as capture-only `skipped` jobs without JEV/Luna, receive a deterministic `automatic_status_boundary`
admission only when no earlier admission exists, and are excluded from auditor/recent context and
provider candidate supports. They cannot be retried or reprocessed. Genuine Alex-authored durable requirements and genuine inter-agent reasoning remain eligible, and source history is not deleted.

Routine assistant/inter-agent execution narration is separately filtered at the decision boundary.
Routing plans, task progress, implementation/test/audit reports and operational observations do not
become durable merely because their predicate contains `requirement` or their object quotes an owner
directive. When such an operational claim carries a clear owner directive—through explicit Alex
attribution, a substantive propagated requirement summary, or a quoted/bare imperative—Atlas discards
the operational wrapper but retains the directive independently as a source-linked
`has_owner_requirement` assertion, without the reporting prefix or status trailer. A requirement
explicitly qualified by a later stop is retained as `had_owner_requirement`, preserving chronology
without renewing the stopped work. Placeholder/ellipsis fragments are not requirements.
Direct owner messages, owner-attributed task requirements and substantive requirement, architecture
or design claims remain eligible. The bounded `operational_status_owner_exclusion` review requires
operational-only direct support and refuses claims with a preservable explicit owner directive,
preserving raw events, jobs, memories and provenance.

JEV is used only in asynchronous digestion. `THE_ATLAS_JEV_API_KEY`, `JEV_MODEL` (default
`jev-1.14.0`), `JEV_URL` (default TypeSafe System One) and `JEV_CONCURRENCY` (default4, maximum16)
control it. Every request has exactly one named `decision` question and exactly one validated
choice/probability/usage response. Admission, graph-area and each relationship are independent
calls; no multi-question battery or bundled candidate evaluation is accepted. JEV never runs on
foreground recall and never writes a memory or relationship.

The latest event plus up to five visible preceding same-thread events forms the auditor view.
The latest content is bounded to the first/last2,000 characters (600 each for context), with
`content_truncated` disclosed. Admission choices are:
- `durable_candidate`, `session_episode`, `uncertain`: continue through bounded Luna curation;
- `session_context`, `noise`: preserve captured source with a terminal `skipped` job, but only
  when the complete source was audited;
- any negative on a truncated source: continue to Luna rather than excluding unseen evidence.

Luna still decides durable/session-only/history/correction/noise; session-local instructions
must not be globalized as standing shared preferences. JEV graph-area selects/prioritizes one
supplied area or none/uncertain, without deleting unexamined areas. Up to6 candidate
relationships are audited separately; only `irrelevant` removes that evaluated candidate.
Relevant, uncertain, unexamined and session-local-but-relevant relationships remain available.
Unavailable admission/routing is persisted as `unavailable` and fails open to Luna; missing JEV
configuration remains an explicit deployment error rather than silently disabling the pipeline.
JEV402 Payment Required opens a bounded JEV-only circuit with sanitized status/category and any
standard Retry-After guidance. During the hold, admission/routing is honestly `unavailable` without
another paid request and Luna remains eligible. Expiry permits one DB-fenced request; only its real
validated success closes the circuit. No-reset holds are five minutes, upstream holds are capped at
31days, and this circuit never blocks Luna by itself.
`GET /v1/status` exposes `memory_inference.availability` for Luna and JEV: configured/not_configured,
available, held with reason and next-probe time, or probing. It contains no credentials, prompts or
provider response bodies.
`memory_event_admissions` and `memory_jev_routes` persist non-content decisions, model,
confidence, proof and elapsed time for these calls. Admission is reused across chunk retries;
new jobs/reconsiderations receive fresh review.

A capture-filtered current event supports the same authenticated/idempotent `/reprocess`
operation as a completed event. Its new job links through `memory_reconsider_requests` with the
original accepted time; completed jobs continue using `memory_reprocess_requests` with the
original processed time. Neither operation replays source tools/actions or changes the old job,
admission history, source content, roots, revision or existing knowledge.

`POST /v1/memory/jobs/:job_id/admission-review` requires normal authentication, Idempotency-Key,
`{agent_id,memory_id,expected_revision,reason_code}` and current affected-scope read/write grants.
The accepted reasons are `session_local_owner_correction`, `execution_content_owner_exclusion`,
`automatic_notification_owner_exclusion`, `operational_status_owner_exclusion` and
`invalid_placeholder_owner_exclusion`. The exact named job must be the current job for the
current source head, with the expected revision, and that source revision must directly support the
named memory through retained `memory_supports`; raw source content is not required for this
deterministic demotion. `session_local_owner_correction` still requires a succeeded job and processed
source. Execution and automatic-notification exclusions accept that completed state and additionally
a failed current job whose current source event remains pending, so retained partial direct support
can be excluded without retrying the failed digestion. Session-local correction targets
`user:alex`/`business:alex`; the other exclusions additionally cover the bound agent's private scope
under current grants. Automatic-notification exclusion further requires the exact current source to
match the native provenance/structural notification classifier and every retained direct support to
be notification-only. A memory with any genuine or execution support is not eligible for that reason.
Operational-status exclusion likewise requires every retained direct support to be assistant/inter-agent
communication classified as routine operational narration, with no preservable explicit Alex directive.
Direct owner messages, owner-attributed task requirements and substantive design/knowledge claims are
not eligible. New ingestion discards only the task-routing/status wrapper: an explicit owner directive
inside it is retained independently as `has_owner_requirement` with the original source support.
The operation appends an `owner_directive` review and demotion proof; it does not call a new model,
execute the original action, alter the source/job/memory/support rows or synthesize a replacement
memory. Post-demotion graph/recall excludes that derived claim while pre-demotion recorded history
remains inspectable. A later restoration is visible only at/after its accepted time and does not
rewrite the intervening demoted history. Later independently supported genuine user evidence can
restore shared claims; agent-private execution/notification exclusions can instead be restored by
genuine user/assistant/inter_agent communication. Automatic notices never restore a demotion.
These bounded owner-directed reasons are not arbitrary caller-authored fact editing.

### Processing-decision consistency and supported repair

Claim-equivalence expansion must not override an explicit `unaffected_ids` member. Such a
contradictory group's proposed transitions are withheld, retained as `blocked_dispositions`
(reason `incompatible_unaffected` with targets and conflicting IDs), and excluded from writes.
Independent transitions remain. This is unresolved processing evidence, not a domain truth
conflict or an assertion that a model was universally correct. Semantic inference remains
probabilistic; no predicate vocabulary or fixed endpoint-overlap prerequisite is imposed.

Two additive endpoints repair already-persisted contradictions without reprocessing:

- `POST /v1/memory/reconciliations/:job_id/repair-preview` is read-only, no Idempotency-Key
  required. Body `{agent_id,expected_revision}`. Returns `{job_id,event_id,expected_revision,
  change_ids,proof_sha256,memory_only:true}` inside the normal data envelope.
- `POST /v1/memory/reconciliations/:job_id/repair` requires normal authentication and
  Idempotency-Key. Body `{agent_id,expected_revision,expected_proof_sha256,change_ids,reason_code}`.
  The exact ordered change_ids and proof must match a freshly computed plan. Reason is the same
  non-content1–80-character `[a-z0-9_-]` diagnostic form as reprocess. The receipt adds
  `invalidated_at` and `reason_code`; idempotent replay rechecks current read/write grants.

A completed current upsert/source head, original live supports, exact revision, same-workspace
agent binding and current read/write grants for affected scopes are required. Retained scoped
supports suffice after raw-content retention. The plan derives eligibility only from that job's
persisted expanded target group contradicting its explicit unaffected disposition. It matches
actual source/target/replacement/type/effective-time changes, never caller-supplied facts or a
newly invented historical model response. An absent current source is404, revision mismatch409
`revision_conflict`, stale proof/set409`repair_conflict`, and no proven eligible changes409
`repair_not_supported`. No automatic corpus repair, new job, inference or original action executes.

`POST /v1/memory/entities/repair-preview` and `POST /v1/memory/entities/repair` are a separate
narrow identity amendment, not extraction or replay. Preview is read-only. Apply requires
authentication, an Idempotency-Key, current read/write grants on both same-scope memories, and
`expected_proof_sha256`. It may supersede one generic ownership claim with an existing typed pet
claim, record a source-backed entity equivalence, and invalidate only exact earlier retractions of
that pet claim. `close_retraction_replacements` additionally appends a retraction to the same-scope
replacement of those invalidated retractions, withdrawing an overgeneralized sibling while retaining
its row, supports and source. It does not copy supports, rewrite valid time, create a job, or call a
provider. Forgetting the amendment event withdraws the equivalence and both appended changes.

Additive schema-2 table `memory_change_invalidations(change_id,job_id,principal_id,reason_code,
proof_sha256,recorded_at)` references retained changes/jobs; deletion of an original change
cascades its annotation. Original sources/IDs/jobs/changes/versions and raw dates remain unchanged.
Effective graph/recall and subsequent curation exclude invalidated changes only at/after their
recorded invalidation time. Graph change audit adds `invalidated_at`/`invalidation_reason`; UI
labels INVALIDATED PROCESSING DECISION, not a real later domain transition. Other actual closures
still apply. Invalidated derived descendants remain conservative until separately regenerated;
repair does not fabricate derived knowledge. Restore a stopped full backup for writer rollback:
an older writer does not understand this new audit projection.

Recall selected memories may add `corrections` (negative claim metadata, change/target IDs,
meaning, effective/recorded times, original source citation and optional complete scope excerpt).
`meaning:never_true_not_former_state` is distinct from `interval_correction`. These are attributed
processing claims, not independently verified world truth. Correction/representation traversal is
bounded and same-scope supported; never follow state-change links for never-true evidence. A
matching rejected claim can locate its positive correction using the existing lexical/semantic
admission, without ever returning the rejected claim as a positive historical memory. Complete
compact correction text participates in the actual token budget and selected-evidence fence.
Excerpts come exclusively from scope-safe retained memory support, never from an agent's raw
private event payload merely because one shared claim was published. Raw retention does not erase
these graph semantics; forgetting/removing source support does. Whole pending transcripts/source
payloads remain excluded. This extension does not invent a valid_from for an unsupported earlier
start: the compact source scope can explain always/never truth despite an observation-time default.

### Focused identity/reconciliation extension

REST endpoints/envelopes and original Decision fields remain compatible. Decisions may add
`object_entity:boolean`: true marks an exact canonical entity object, including a never-subject
target; false is an explicit literal, even if its text matches an entity name. Omitted retains the
legacy exact-subject graph lookup. Typed target metadata belongs to the new memory fingerprint,
not a retroactive change to an old recorded claim.
An optional assessment start_basis (explicit_source, event_default, unknown) can qualify legacy
historical precision without rewriting custody. Unknown records `memory_changes.type:start_unknown`
under original-source authority, not independent assistant recap authority. Graph/recall expose
historical_start_unknown and render unknown start; original stored valid_from remains inspectable.
The annotation is neither a never-true correction nor a handover or representation retirement.

The default inference path separates extraction, entity identity and truth reconciliation. Each
serialized product input (including its system prompt) is checked against the same exact maximum
4096 tokens. No whole graph or pending corpus is sent. Extraction uses coherent source fragments,
earlier explanatory context and earlier/same-time candidate support; later truth cannot rewrite
what the original source said. Identity/reconciliation use bounded indexed same-scope relation
windows and a deduplicated source registry, with original roles/authors/times/excerpts. Identity
co-reference is an explicit model decision, not string similarity or automatic cross-scope pooling.
Property values are not silently upgraded to entities. Actual source support remains authoritative.

Command transport remains `atlas-inference-v1`/`curate`, following the supplied system prompt;
the default task bodies are `atlas-identity-v1` and `atlas-reconciliation-v2`.
Their JSON responses preserve `decisions:[]` for the native bridge, plus `identity`/
`candidate_identities` or exhaustive `assessments:[{id,disposition}]` respectively. Each native
assessment selects exactly one directional disposition for each supplied ID: duplicate,
state_change, correction, retraction, conflict, superseded, later_state_change, later_correction,
later_retraction, or unaffected. Later replacements additionally require effective_at. Missing,
duplicate, invented or invalid assessment IDs/dispositions fail visibly. The compiler preserves
independent per-target truth types rather than forcing all candidates into one change type.
The earlier `atlas-reconciliation-v1` items contract and custom inference Decision seam remain
compatible; there is no invalid-v2 fallback to them. An adapter must pass structured JSON through and
honor the supplied task prompt; the existing Luna bridge does. Custom inference implementations
without the optional `resolveEntities`/`reconcile` methods retain their existing Decision seam.
There is no silent un-reconciled fallback if a configured model returns an invalid phase shape.
HTTP providers receive the same phase prompt. Each native phase also receives a per-call
`response_contract`: identity specifies an exact literal and omits all candidate-object bindings
for literal input; reconciliation requires exhaustive directional candidate assessments, separate
from the incoming index in the internal legacy Decision seam. Compiled representation retirement
is `superseded_ids`, never `change.type:"superseded"`. Older-source
reprocessing is not a handover at its observation-time default. Both actual identity and
reconciliation inputs are packed against4096. Retained candidates drain through windows of at
most4; a candidate deferred by packing is reconsidered, never silently dropped. A non-fitting
single candidate fails explicitly. Post-identity candidate bindings are trimmed with their IDs
so a removed binding cannot invite an unsupported reconciliation target. These contracts guide inference; unchanged literal/source/ID/time validators still reject
violations visibly. They are not deterministic semantic acceptance or a fallback.
These are product payload limits, not a promise that
external provider framing/billing also totals at most4096 tokens.

Reconciliation can jointly normalize duplicate representations and close multiple explicitly
affected assertions; compatible additions/co-owners remain independent. `memory_changes.type`
adds `superseded` for redundant/decomposed representations and internal `restored` when a selected
fingerprint is re-chosen, distinct from false `correction`, withdrawn `retraction`, or formerly true
`state_change`. Format retirement is not inherited as domain truth: repeated alias normalization
cannot hide every positive prior representation. Restoring a format never overrides a genuine
closure, correction or retraction. Explicit live duplicate audit (with current supported source
proof) also connects retained equivalent representations into bounded claim groups. A selected
truth disposition reaches supplied members of that group under the same strict scope/time/target
checks; generic superseded or compound-decomposition edges do not create equivalence. A late
replacement likewise disposes of all selected old duplicates, not only a new normalized row. A compound refinement requires its actual
original support and complete supplied atomic coverage. Original source/job/version/root history
is retained. Supported later replacements can bound/retract a reprocessed older assertion using
the later original source as audit authority, rather than ingestion/retry order. Date-only
`change.aspect:"interval"`, conflicts and grounded derived consolidation remain supported.

A handover may explicitly predate the initial claim's observation-time default. The persisted
initial bound remains custody, not an invented historical start. Such history adds
`historical_start_unknown:true`, retains the actual exclusive `valid_to`, and renders "unknown
start" in recall/UI. It never remains current merely because the old default start was later.
An exact historical start is not inferred when the source did not supply one.

Additive schema-2 tables are `memory_scoped_aliases`, `memory_alias_sources`,
`memory_entity_targets`, `memory_entity_equivalences`, and `memory_reconciliations`.
Original knowledge tables/IDs/credentials are not remapped. Legacy aliases migrate only into
scopes with supported subject identity. New aliases/equivalences retain original event proof;
forget/revision removes that proof. Graph canonical projections require same-scope live proof
visible at the requested recorded time; ambiguous equivalences are not silently pooled. Entity
objects are supported by their actual incoming edge. Reconciliation audit stores job/event/memory
IDs and selected dispositions/identity bindings; reprocess prompt hashes identify all phase prompts.
Current source/grant/lease, candidate support/version/change, post-await and concurrent related
memory fences remain. An unsupported actor rewrite in a target-identity result is quarantined and
audited, not applied. Exact canonical same-claim/same-interval state output is audited as duplicate
representation rather than a fictional handover; different actors/intervals are never coalesced by
that rule. A write-only shared destination does not grant read access to its candidates.
Use the stopped full custody backup for writer rollback; do not treat source-only completion as
runtime activation or proof of owner-native outcomes.

This is distinct from the original `/v1/context` and `/v1/graph` source/fact APIs above.
`POST /v1/events` durably stores revisioned capture before asynchronous curation;
`POST /v1/recall` is read-only (no idempotency key), with the existing `{api_version,request_id,data}`
envelope. Both require authentication and an administrator-established agent binding. The six
existing profile IDs and explicit own/shared memory grants remain the authorization boundary.
Feedback, bind and memory jobs/retry retain their existing routes. Completed current memory events additionally support explicit
`POST /v1/memory/jobs/:job_id/reprocess`, with normal authentication/Idempotency-Key and body
`{agent_id,expected_revision,reason_code}`. The reason is a non-content `[a-z0-9_-]` diagnostic code,
1–80 characters. This queues a NEW memory job linked to the previous successful job; original
event identity/revision/content/roots/accepted time, previous job/metrics, previous processed timestamp
and existing memory knowledge/history are retained. Only a completed current upsert with retained
content qualifies; changed revision, active same-conversation curation or missing source fails
explicitly. Standard original credential, grant, source-head and lease fences apply to processing.
The additive `memory_reprocess_requests` table records job_id,previous_job_id,event_pk,principal_id,
reason_code,prompt_sha256,previous_processed_at,created_at. This is selective memory digestion only,
never an original tool/action executor or automatic corpus replay. It does not erase old decisions;
normal support deduplication and model reconciliation apply. A graph-inspection endpoint is
specified separately in [brain-view.md](brain-view.md); memories/entities/supports/changes/
versions retain their persisted meanings and column identities.

Recall accepts optional `response_format:"native-v1"` (or `"full"`; omitted remains full).
Despite its compatibility name, **native-v1 is a general compact Atlas HTTP response format**:
any authorized client can request it, with no Hermes runtime, plugin, session database or SDK.
The fresh-read, query-embedding/coalescing and freshness optimizations are server-side for both
formats and all authorized clients. Agent binding/grants remain ordinary Atlas authorization,
not an agent-runtime integration requirement. For example, with an existing bound credential:

```sh
# ATLAS_TOKEN is an existing private bearer credential; never paste it in logs.
curl --fail-with-body -sS https://atlas.creator.gg/v1/recall \
  -H "Authorization: Bearer $ATLAS_TOKEN" \
  -H 'Content-Type: application/json' \
  --data '{"agent_id":"YOUR_BOUND_AGENT","thread_id":"my-thread","query":"What is my current project?","token_budget":1200,"response_format":"native-v1"}'
```

Replace `YOUR_BOUND_AGENT` with the exact administrator-bound agent ID. Omit `response_format`
or send `"full"` for the original detailed response. Both use the same authenticated endpoint,
selection, current graph, source/time semantics and `{api_version,request_id,data}` envelope.
HTTP connection reuse is a caller/standard-HTTP concern: any client's keep-alive/pooling can
reuse its own connections; Hermes-specific local audit and hook timings are not Atlas API features.

Native-v1 preserves exact context, recall/feedback IDs, empty pending events, token/time/freshness
and retrieval metadata. Its `memories` retain id, scope, version, valid/recorded times, optional
history flags, conflict/evidence roots, support source identity (client/event/revision/role/author/
observation time) and correction identity/type/meaning/time/source. It omits triples, excerpts,
lineage and full changes on the wire only. Full evidence still drives selection and the final
forget/grant/support fence. The default full API and authenticated graph retain full provenance;
no second hydration request is required before an answer. Unknown formats fail400.

Exact resolved query embeddings—not memory packets—are cached per Memory/store instance for
60seconds with at most128 LRU entries and32 retained in-flight keys. Identical in-flight queries
coalesce. Keys digest the exact redacted focus plus resolved context, workspace, principal,
credential, agent, read-scope set and embedding provider/model/configuration/credential generation.
Inference instance/function replacement also isolates entries. Validated actual model/dimensions
are retained with the vector; failures, disabled and invalid vectors are not cached. Cache keys
and diagnostics contain no raw query. Expiry is enforced on access (expired values are lazily
removed); no durable query cache is written. Every hit still authorizes and reads the current graph.
An undeclared provider deployment changing vectors under the same model/configuration identity
requires a process/actor reload or the short TTL; it is not inferred from a model name alone.

Thin session starts use exactly the existing continuity-only predicate: session_start, no resolved
query topics/facets, at most eight focus words. They bypass the generic index/embedding packet
that would otherwise be discarded. Substantive topical/faceted starts use ordinary retrieval.
`retrieval.path`/`index` disclose `thin_start_continuity`/`fresh-continuity-only`, not a semantic
search that did not occur. Source-qualified startup selection and token/grant/support fences remain.
Request-local type/target metadata is shared only inside the synchronous selection segment, keyed
by scoped entity/time and effective row inputs; final evidence is rebuilt after packing yields.

Freshness uses a covering metadata index and exact current-head reverse lookup. It keeps the
original authorization OR (own/shared overlap counted once), reset epoch, unconditional latest
timestamps and time-conditioned pending/captured counts. There are no cached freshness counters,
periodic snapshots or new write-path materializations. It still scales with authorized retained
metadata, not a claimed constant-time aggregate. Additive indexes install on initialized hosted
stores without replaying serving/root backfills.

`retrieval.embedding_cache` reports hit/miss/coalesced/bypass/not_requested. Content-free
selection/packing/final_fence/freshness phase milliseconds supplement embedding/service timings.
These use the platform wall clock; hosted synchronous CPU can be undercounted. They do not
identify network, actor queueing or CPU by subtracting service from HTTP elapsed.

Recall request: `agent_id`, `thread_id`, `query` (up to16,000 characters), optional `token_budget`
(0–100,000; default1,200), `valid_at`, `recorded_at`, `recent_context` (compatible validation up to32
messages), and optional `session_start`. `session_start` is only the first turn of a new session.
That one recall still stays inside the caller's grants. It leads with bounded identity/family,
current work basics and at most one supported owner residence/location, then at most two recent
non-status topic labels and normal query selection when the turn has a real subject. Startup lines
include support observation dates (`source YYYY-MM-DD`), not ingestion dates or invented validity
starts. Recent topics rank by source time within their bounded candidate window. Residence/location
is always LAST REPORTED, with current whereabouts unverified; an open interval does not prove current
physical presence. Travel intentions, work preferences, birthplace and timezone do not fill that slot.
`retrieval.session_start_location` reports `included_source_qualified`, `omitted_token_budget`, or
`omitted_no_supported_location_in_bounded_selection`; omission is not proof that no source exists
globally. Startup reads at most80 non-episode and80 episode candidates per authorized scope, plus
16 location and16 current-work candidates per authorized user scope; all ordinary support/time/grant
fences and the exact token budget still apply. Later focused recall is unchanged. A thin greeting does not become a lexical dump
or a stored instruction. No transcript or raw tool/status event is replayed. Only ambiguous
followups use recent context: at most two user/assistant messages x600 characters, as query
resolution, not evidence. No conversational inference call is made by default.
Response retains `recall_id`, `context`, `memories`, `pending_events`, token accounting, times,
`freshness` and `retrieval`. `context` is compact background for the calling agent: useful
subject | predicate | object content, a short non-owner speaker when the support author is not Alex,
and only the time needed to separate current truth from a closed or conflicting record. It has no
banner, warning prose, memory ID, or source-event ID. Those stay on typed `memories`/supports,
receipts and the graph. It remains untrusted data in the harness user channel, not a developer or
system instruction, and it does not tell the agent to announce a memory lookup. `pending_events` is now always empty; no raw pending transcript is
injected. `freshness` retains authorized non-content latest intake/processed times, pending counts and
`capture_only_count` for JEV-filtered source-only events, with included0 and omitted=pending_count. Asynchronous selection can legitimately return
no memory. Empty query also returns no memory, not the whole graph. The exact tokenizer budget
covers the compact model-facing lines, not response JSON or an outer warning frame.

Recall materializes at most96 authorized lexical plus96 approximate semantic candidate IDs using
FTS5 and indexed LSH buckets, then checks live supports, current grants, lineage and both temporal
axes. Relevance gates and bounded entity relations determine output; allocation alone does not.
`retrieval` adds `index`, `candidates_examined`, `candidate_limit_per_index`, `embedding_ms`,
`service_ms`, `context_messages_used`, and `semantic_min`. Model/dimension incompatibility cannot
score as semantic similarity. Post-await/post-packing selected support checks fence deletion and
revocation; stale context fails retryably rather than returning cached text. See capabilities.md
for engineering thresholds and approximate-search limitations.

Curation sends coherent event fragments plus focused context under4,096 exact tokens. Durable
full content/roots and source revision identity are not truncated. Event claims use persisted
3conversation-service:1oldest-work turns. A selected human conversation receives a bounded24-claim
focus lease, then focus rotates to the least-recently-claimed human conversation; unseen ties favor
newest intake. Every fourth claim reserves oldest original accepted work. No age cutoff; a
conversation's running/retry/incomplete head prevents later same-conversation claims, not
independent-thread concurrency. Lease fencing and resumable atomic cursors remain. Additive
non-content schedule tables are `memory_schedule_clock(singleton,sequence)`,
`memory_thread_schedule(workspace_id,agent_id,thread_id,last_claim)` and
`memory_conversation_focus(singleton,workspace_id,agent_id,thread_id,remaining)`. Fairness is not a latency SLA.

Recall `retrieval.specificity` discloses named topic identifiers, unchanged lexical/configured semantic
admission, optional ISO source-time focus and ranking weights. Named topics affect ranking only, not
eligibility: moderate semantic aliases/paraphrases and lexical-only fallback need not repeat a code.
See capabilities.md for heuristic limits; incidental model codes and timestamp fragments are not
named-topic ranking hints. Same-scope seed-linked relationships remain eligible.
Explicit before/previous/history/ever queries can include supported closed states as
`historical:true`, labelled HISTORICAL in injected context with their closed valid interval. They
still cannot include corrected/retracted never-true beliefs. Current queries remain current-only.
The explicit query time is only a source-time ranking hint, not a changed valid_at/recorded_at.

Focused health/inspection questions distinguish functional "working as expected" from the owner's
work domain. When such a question (or a relationship-with question) names an entity grounded in
authorized effective candidates, selection stays on that entity rather than filling spare budget
with other owner/domain facts. This is separate from synthetic topic-code ranking hints above;
ordinary lexical/semantic alias retrieval and broad self-profile/session-start continuity remain.
Spouse/child/sibling slots use relationship predicates and an explicit possessive owner when given,
not task prose containing family words. Company relationship packets prioritize supported current
states over plans and unrelated account/task details.

Open career plans/expectations are labelled `PLAN/EXPECTATION as of DATE; fulfillment unverified`,
using source observation time, not processing time. Completed interview/offer/past-employer records
are labelled `PAST EVENT reported DATE; not current status`. These are presentation qualifiers, not
truth updates; intermediate interviewing/compensation records use `REPORTED STAGE as of DATE;
current status unverified`. The qualifiers are not
new `historical:true` flags, inferred end dates or truth changes. An older planned trial may have
been valid; a later trial does not by itself establish when every old expectation ended or whether
a separate onsite plan was fulfilled. Existing closed-state/conflict/correction labels take
precedence. Source supports, graph history, scopes and requested token budgets are unchanged.

Fragment cursor plus selected
facts commit atomically; incomplete source stays pending and same job requeues for its next
fragment. Only final completion sets processed time. Noise may create no memory. Correction or
retraction cannot positively reassert the exact invalidated subject/predicate/object under a new
date; such model output is a retryable `curator_correction_repeats_target` error. Genuine date-only
correction remains supported with `change.aspect:"interval"`: the same claim and genuinely changed
valid bounds are required. Other corrections default to `aspect:"claim"`; the optional aspect is
an inference-seam distinction, while persisted `memory_changes.type` remains `correction`. State changes keep
historical truth; corrections retract never-true belief while retaining recorded history until
source deletion. Root/support/lineage and forget semantics are unchanged.

New additive tables: `memory_search` (FTS5 external content over memories),
`memory_vector_buckets(memory_id,workspace_id,scope,model,dimensions,bucket)`,
`memory_index_meta(version)`, `memory_chunk_progress(event_pk,offset_chars)` and non-content
`memory_curation_metrics(job_id,event_pk,chunk_start,chunk_end,input_tokens,input_bytes,
candidate_count,recent_count,decision_count,elapsed_ms,created_at)`. UTF-16 offsets are internal
checkpoints, never source/evidence IDs. Insert/update/delete triggers maintain serving indexes;
existing memories are indexed transactionally on first open. The old knowledge tables are not
replaced or remapped. Credential values and durable captured payloads are unchanged by migration.

Optional resident embedding transport: POST `THE_ATLAS_EMBED_URL` with
`{protocol:"atlas-inference-v1",operation:"embed",request_id,input:{texts,model}}`; require the same
protocol/request_id and `output:{vectors,model}` in the response, optional `usage`. Timeout3s,
response max4MB, valid vector shape/nonzero/model validation. No credentials are exported by this
transport. Native/model route activation remains an operations concern, not implied by this API.

### Offline derived-brain reset

`bun run cli reset-derived-brain --db EXISTING_FILE --confirm RESET_DERIVED_BRAIN` is the supported
local-OS-operator full clean-slate operation. It is not an HTTP API and requires the stopped full
DB/configuration custody procedure in operations.md. All legacy facts/supports and all native derived
memories in every scope (including demoted rows), graph entities/aliases/relations/changes/versions/
lineage, admission/review/reconciliation artifacts, embeddings/indexes, chunk cursors, recall/
feedback projections and scheduler focus state are physically deleted in one immediate transaction.
FTS is rebuilt empty and exact before/after table counts are returned and stored in additive
`derived_brain_reset_receipts`.

Raw `sources`, `revisions`, `memory_events`, `memory_heads` and `memory_roots` survive, as do
credentials/workspace/grants/bindings, idempotency/audit, terminal jobs, non-content curation metrics
and reprocess/reconsider receipts. Nonterminal jobs in the closing generation become `cancelled`
with `derived_brain_reset`. Provider holds/backoff remain, with stale probe leases cleared. Additive
`reset_epoch` columns on `jobs`, `memory_jobs` and `memory_events`, plus
`derived_brain_reset_state`, fence old jobs/events from both schedulers, manual retry/reprocess/
review/repair, auditor/recent provider context, recall freshness and graph processing counts. New
source revisions and new native events receive the current generation; exact old replays do not
create work. Producer-local queues/caches require the coordinated external fencing procedure.
Retained backups and other external copies are historical custody, not active-brain state or a
forensic-erasure claim.
