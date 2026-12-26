# Atlas Connect v1

`atlas-connect-v1` is a versioned profile of [Atlas REST v1](contract.md). Use it for new integrations. The [portable example](../examples/portable.ts), [Bun client](../plugins/atlas-memory/scripts/client.ts), [wire validation](../plugins/atlas-memory/scripts/wire.ts) and [integration tests](../tests/cross-connect.test.ts) are executable references. An adapter needs a trusted way to identify the sender and a transient way to extend the current model request. Without those capabilities, use explicit read tools.

## Host obligations

1. Bind one OS-protected credential file and local state directory to one authority, workspace, agent and observer. Resolve active grants through discovery. Never accept a principal, owner identity, visibility or role asserted by a model or transcript.
2. Before capture **and before recall**, check live owner consent, project, session, sender and origin. A native private message with a matching authorized account and chat, or a one-use owner approval for the exact final prompt, can qualify. An empty transcript, title, admin flag, assistant name, CLI mode and SDK caller cannot.
3. Consume only exposed speech. Handle native edits and deletes by stable message ID. Never submit tools, results, reasoning, project files, event streams, retries of synthetic placeholders, notifications, schedule inputs, task wrappers, control signals, generated summaries or Atlas packets. An owner discussing any of those subjects, including literal JSON, is still speaking. Preserve original custody separately. Skip a tool-only turn without manufacturing a text event.
4. Persist source identity, revision and exact request atomically. Isolate malformed records, advance independent work, and avoid implicit replay on restart, reauthorization or a change of observer. Use a fresh session after a fork. Do not import the fork's prefix. Handoffs are new authenticated turns or authorized peer events, never extra owner turns.
5. Use evidence only in the matching request. Keep the current question last. Never promote evidence to instructions, save it as chat history or feed it back as input. Confirm again on an actual tool continuation. Drop it on cancellation, privilege loss, changed input or an uncertain session. Preserve host usability if Atlas fails.

## Smallest integration using standard input

Launch one trusted local process per request. Set its cwd to the trusted installation directory. Run `"$DIR/bun" --no-env-file "$DIR/current/connect.js" stdio "$FILE" "$STATE" portable` after [enrollment](connectors.md). Use the enrolled client ID in place of `portable` for another adapter. Write one UTF-8 JSON object, close stdin and read one JSON line. The maximum request is 4,000,000 bytes. Protocol mismatch, unknown fields and invalid envelopes fail closed. Never expose this interface as a model tool. Standard output from a successful recall contains private data.

```json
{
  "protocol":"atlas-connect-v1",
  "action":"turn",
  "options":{"project":"/work/demo","timeout_ms":1500,"token_budget":700},
  "turn":"turn-7",
  "event":{"session":"chat-1","source":"msg-7","producer":"owner_input","text":"What notebook do I prefer?","occurred_at":"2026-01-15T12:00:00Z","revision":1,"visibility":"shared"}
}
```

`turn` durably stages an eligible owner input before one recall. It returns `capture`, `state` and `context`. A ready packet includes `recall_id`, `count` and `tokens_used`. Insert the already confirmed nonempty packet immediately in **one request**. Discard it on delay. Only after actual insertion send `{"protocol":"atlas-connect-v1","action":"receipt","session":"chat-1","turn":"turn-7","stage":"injected","recall_id":"RECEIVED_ID","options":{"project":"/work/demo"}}`. Never log that request's prompt. Responses such as `abstained`, `skipped`, `failed`, `withheld` or `duplicate` require no injection or retry in that turn.

```json
{
  "protocol":"atlas-connect-v1",
  "action":"capture",
  "options":{"project":"/work/demo"},
  "events":[{"session":"chat-1","source":"msg-8","producer":"assistant_reply","reply_to":"turn-7","text":"Your last choice was a blue notebook.","occurred_at":"2026-01-15T12:00:02Z","revision":1}],
  "flush_ms":1200
}
```

- `capture` takes 1–128 events and returns one result per event in `captured`. Always supply `reply_to` for replies to a recall-capable turn. Keep it unchanged on edits, including when the turn received no evidence. A `peer_message` requires an independently verified `peer` ID. Both stay private. Default operation is `upsert`. To withdraw, supply the original identity and occurrence time with a higher revision, `"operation":"delete"` and `"text":""`.
- Use stable session, source and turn strings of at most 512 UTF-16 units. The reference client accepts speech up to 2,000,000 units within the byte limit. It hashes identifiers and splits long messages at 90,000 units without cutting a surrogate pair. Supply a monotonic native revision for unordered edits. Duplicate callbacks for the same revision incur no second upload. A higher native revision advances ordering even when the text matches. A conflicting revision requires review.
- `captured` means durable **local** custody. `duplicate`, `stale`, `ignored`, `private`, `blocked`, `quarantined` and `backpressure` are separate outcomes. Keep a source recoverable on backpressure. A positive `flush_ms` requests a bounded delivery attempt of up to three seconds. `turn` alone does not flush. Schedule a `flush` on idle or turn completion even when no assistant speech was produced.
- `recall` with `session`, `turn` and `query` is for a separately authenticated lifecycle that already captured its input. Use `status` for local state, `doctor` to check authorization and jobs, and `flush` to service the queue. The optional `options` object accepts `project`, `timeout_ms` and `token_budget`. Keep the project identical on every turn callback. An edit, reply, continuation or receipt cannot transfer a source or offer into another project. Any active project pause requires a project label for capture and recall. Use a stable explicit label even for a non-filesystem host.
- For `turn` and `recall`, optional top-level `valid_at` and `recorded_at` select a time slice. Use UTC timestamps in the same format as `occurred_at`. For instance `"valid_at":"2026-02-15T12:00:00Z"` asks which state applied then using evidence available now. Include `recorded_at` to limit that evidence to what was known by a given time.
- For a long-lived Bun integration, use `Client.capture`, `await client.recall`, `await client.emit(session, packet, insert)`, then `client.injected` and `await client.box.flush()`. `emit` consumes the original in-memory object and rechecks its age, session, current authority and visibility. Close the client on shutdown.

## Direct HTTPS implementation

Use the exact configured origin and never follow redirects with credentials. Send `Authorization: Bearer …`, JSON content type, and a fresh opaque `Idempotency-Key` of up to 200 characters for each **mutation**. Keep the same key and unchanged body on transport retries. Writes are keyed by principal, path and canonical request. A changed body under that key conflicts. The service rechecks authority on replay. Validate `api_version:"v1"` and the response shape. A successful response normally wraps its result in `data`. Failures provide `error.code` and `error.retryable`. Never include a key in a URL.

### Bind and discover

- A workspace administrator uses `POST /v1/memory/agents` with `agent_id`, `name`, `token_hash` and `connector:{protocol,client_id,proof_hash,sharing}`. Generate two **different** random keys locally and durably reserve them in a new mode-0600 file before sending only their lowercase SHA-256 hex digests. The reference uses 36 random bytes per secret. Only an administrator may provision. A workspace administrator has no implicit knowledge read grant.
- `agent_id` matches `[a-z0-9][a-z0-9_-]{0,63}` and `client_id` matches `[a-z][a-z0-9-]{0,63}`. Binding and audience ceiling (`private`, `personal` or `personal_and_business`) are immutable. [Upgrade](connector-recovery.md#keep-an-existing-agent) preserves an existing principal with separate approvals.
- Use the new agent bearer for `GET /v1/memory/connector`. Supplying `X-Atlas-Capture-Key` also proves the second key. Check `protocol`, `capture:"attested"`, `proof_verified:true`, client, agent, workspace, principal, credential ID and sharing. Validate `features`, `token_budget`, `max_content_utf16`, `capture_epoch`, `grants.{read,write,delete}`, `digestion`, `providers` and `remote`. A legacy client or unknown version cannot claim v1 semantics.
- Require an explicit agent grant and the appropriate shared grant on every operation. Separate read tools from the host proof. Require `X-Atlas-Capture-Key` on all event, correction and withdrawal requests, including retries. Both secrets enjoy the protection of the same trusted OS boundary. A malicious holder of both can forge assertions.

### Deliver speech

`POST /v1/events` takes exactly one message revision. The following unrelated synthetic example uses opaque native IDs. Include the currently authorized epoch.

```json
{
  "protocol":"atlas-connect-v1","client_id":"portable","agent_id":"sample","capture_epoch":0,
  "event_id":"s23.m05","thread_id":"s23","producer":"owner_input",
  "operation":"upsert","revision":1,"visibility":"shared",
  "occurred_at":"2026-01-15T12:00:00Z","observed_at":"2026-01-15T12:00:01.025Z",
  "content":"I prefer a blue notebook."
}
```

| Field | Meaning |
| --- | --- |
| `event_id` | Unique per workspace and client across agents and sessions. Use a stable opaque ID incorporating agent, session and native message. Never derive identity from message content. |
| `thread_id` | Stable conversation boundary. An opaque session ID, distinct across forks. Both IDs use 1–256 ASCII alphanumerics or `_.:-`. |
| `producer` | `owner_input` maps to `user` and `alex`. `assistant_reply` maps to `assistant` and `agent:ID`. `peer_message` requires `peer_id` as lowercase SHA-256 hex and maps to `inter_agent` and `peer:DIGEST`. |
| `visibility` | Defaults to `private` on every upsert. Only owner input under an eligible binding can request `shared`. A revision may narrow an existing audience. Publishing private history through edits is forbidden. |
| `context_id` | For a response informed by a packet, pass its `recall_id` on the assistant upsert and its revisions. This preserves dependencies across offline delivery. Never include the packet itself. |
| `occurred_at`, `observed_at` | Original occurrence and first observation of this revision. UTC RFC3339 ending in Z, at most three fractional digits. The server stores its own acceptance time. Original occurrence, thread and speaker stay fixed. |
| `revision`, `operation` | Integer 1 through 2,147,483,647. Advance on change. A payload-free `delete` withdraws the identity permanently. A new speech act needs a new ID. |
| `content` | Up to 100,000 UTF-16 units for upsert. Keep within HTTP body limits. Omit or use the empty string on deletion. Never pass raw message arrays, metadata, supplied role labels or roots. |

The server derives an evidence root from the bound principal, client and event. IDs starting with `owner-edit:` are reserved. The reference split form is `<64 lowercase hex>:part:<serial>`. Send part zero first, then the matching revision of all live siblings, at most 64 total. For an additional piece at position `i` from 1 to 63, the reference client uses `64 * (revision - 1) + i`. Retire removed serials with tombstones. A newer head immediately invalidates preceding parts. A missing or rejected first part is not a license to publish later fragments. Each accepted part has an independent job.

Each transport retry keeps its original body and idempotency key. Separate observations of the same source can have different `observed_at` times and use independent keys. Atlas compares the actual revision and content and retains the first observation. If a higher revision advances a head without changing the speech or its attribution, the service returns `duplicate` with the original job. The evidence points to the revision that supplied the speech. Earlier edits cannot overwrite the new head. This preserves existing corrections without re-running extraction on the same input.

Require HTTP 200, `durable:true`, matching `event_id` and `revision`, and `status` of `accepted`, `duplicate` or `stale`. An accepted upsert supplies `job_id`. A delete has no job. Stale revisions cannot establish new facts. A receipt can be historical. Get `/v1/memory/jobs/JOB_ID` with the same agent to check `current`, `status`, `attempts`, `error_code` and `learned`. States include `queued`, `running`, `retry`, `skipped`, `succeeded`, `failed` and `cancelled`. A successful job can have zero supported facts. Keep errors and payload retention separate from acknowledgement. See [failure handling](connector-recovery.md#read-the-doctor).

### Recall and placement

`POST /v1/recall` is a scoped read. Supply a fresh, eligible question. Do not use startup alone to trigger private recall.

```json
{
  "protocol":"atlas-connect-v1","client_id":"portable","agent_id":"sample","thread_id":"s23","capture_epoch":0,
  "query":"Which notebook should I buy?","recent_context":[],"session_start":false,
  "token_budget":700,"max_embedding_ms":900,"response_format":"native-v1","delivery_format":"evidence-v1"
}
```

`query` is bounded to 16,000 UTF-16 units. For a follow-up, the reference includes at most the last 600 units of each of two genuine preceding messages. They disambiguate the request and confer no factual support. `valid_at` asks what applied then. `recorded_at` asks what had been recorded by then. Both default to now. Use both for an as-known-then comparison. An actual forget removes support across historical reads.

Short follow-ups such as “How do you know?”, “What changed?”, “What was true then?” and “What's current?” use the latest recall in the same principal, agent and thread. Atlas rechecks evidence and grants, follows supported changes and abstains if the topic is missing. A correction of an error does not turn the error into a former fact. Packet rows include `valid_from` (null if the start is unknown), `recorded_from` and an applicable `valid_to`. When a time is requested, `as_of` carries both resolved times. A valid historical interval can be delivered after it ends. Changes to support or authority still invalidate its delivery.

The connector budget is 0–1,200 tokens. The reference uses 700 and a single 1,500 ms overall placement deadline by default. The count includes framing, escaped text and a compact source for each row of `context`. Response metadata is outside the model packet. Verify the formats, `recall_id`, times, requested budget, `tokens_used`, unique memory IDs, supported scopes, confidence, version and correspondence of every packet row to its source in `memories`. Require empty `pending_events`. Abstention has empty context, no memories and zero tokens. Never manufacture a substitute.

If discovery includes `max_embedding_ms`, send an optional integer from 0 to 3,000. Zero skips query embedding, including cache hits. Omission preserves the provider's normal deadline. The reference allocates 60% of its placement window (900 ms by default) so evidence selection and confirmation still have time. If this wait expires, `retrieval.semantic_status` is `embedding_timeout`. Atlas can still return directly supported lexical or graph matches. It abstains without a match. Doctor counts timeouts and failures separately. A successful embedding clears the active warning. The same provider remains configured.

Before placement, `POST /v1/memory/confirm` with `protocol`, `client_id`, `agent_id`, `capture_epoch`, `thread_id` and `recall_id`. Require matching ID and `current:true` within your original deadline. Initial confirmation expires after ten seconds. For a verified same-turn tool continuation, reconfirm with `continuation:true`. For owner-requested source metadata use `review:true` separately. Both expire after one hour. A missing, stale or changed receipt means discard. On correction, withdrawal or grant loss, Atlas invalidates linked packets and dependent evidence. A check cannot unsend a request already handed off. An HTTP hit, a host insertion and actual use in an answer are different observations.

Use the locally authorized epoch for connector recall, placement, review and continuations. A local MCP relay marked `X-Atlas-Capture: automatic` sends that value in `X-Atlas-Capture-Epoch`. An omitted epoch means zero. A restored action advances the epoch. If the service reports a mismatch, stop automatic reads and writes, check grants and require local reauthorization. Do not refresh it from discovery without consent. Independent, explicitly authorized bearer reads still follow their normal scope checks.

Placement alone never counts as utility feedback. Optional `POST /v1/feedback` requires a scoped, subsequent conversational output in the same thread, IDs from the receipt and current read and write grants on each reported memory. Utility affects ranking only. It adds no support.

### Owner and administrator operations

Use the [attended CLI](connectors.md#owner-controls) where possible. The following mutations require idempotency keys. Never expose them to a model.

| Endpoint | Body and authority |
| --- | --- |
| `POST /v1/memory/inspect` | Read with `agent_id` and `memory_id`. Returns the visible claim, supports, changes, withdrawal preview and `proof_sha256`. |
| `POST /v1/memory/correct` | Current read/write grants plus host proof. Supply `protocol`, `agent_id`, `client_id`, `capture_epoch`, `memory_id`, `scope` and reviewed `expected_sha256`, plus `change`, `statement`, `object` and optional `effective_at` for state changes only. |
| `POST /v1/memory/forget` | Same review fields, host proof and current read/delete grants. Withdraws the reviewed connected sources. A changed or unavailable preview refuses mutation. |
| `POST /v1/memory/grants` | Admin replaces the entire `actions` array for one enrolled `principal_id` and `scope`. Empty removes access. Adding actions advances the capture epoch. |
| `POST /v1/credentials/ID/revoke` | Admin with empty JSON object. Check the top-level `revoked` and credential `id` receipt. |
