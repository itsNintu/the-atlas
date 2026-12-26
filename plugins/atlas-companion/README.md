# Atlas for a server-side agent

Choose the [single-file Python client](python.md), [read-only MCP subprocess](stdio.md)
or the TypeScript client below. A host that speaks HTTP MCP directly can use the
[wire contract](../../docs/contract.md). See [how the companion learns](../../docs/companion.md)
for the evidence rules and a local demonstration.

Copy [client.ts](client.ts) into a TypeScript host with standard Fetch, Web Streams and
AbortController. It has no imports, storage, scheduled work or language model dependency.
Use it with the Atlas version in this tree. It connects to the stateless
`/mcp` endpoint and requires the structured recall packet with token counts.

The client and message loop work with ES2022 and standard Fetch types.
Bun's default project accepts their `.ts` imports. If you compile the files
to JavaScript with TypeScript 5.7 or newer, set
`"rewriteRelativeImportExtensions": true` in `compilerOptions` so the
emitted imports point to `.js`. The [standalone host test](../../tests/companion-typescript-host.test.ts)
shows a strict ESM build using only the ES2022 and DOM type libraries.

Give each trusted agent a [bound credential](../../docs/contract.md#authorization) from
your server's secret store. The server determines the workspace, agent and grants.
Keep both endpoint and credential out of user input, model context, client bundles and
logs. Use HTTPS or local HTTP on `127.0.0.1`, `[::1]` or `localhost`. Redirects are denied.
To start from an empty local database, use the
[local provisioning steps](../../docs/companion.md#local-agent-setup).

## One conversation at a time

For a host with a message loop, copy [conversation.ts](conversation.ts) next
to [client.ts](client.ts). Open one instance for one person. Opening checks
the bound agent, optional workspace and speaker before sending any dialogue.
Without options it treats the person as a guest, assumes a shared room, asks
for no embedding and captures nothing. The example uses host-owned choices.

```ts
import { openAtlasConversation, originalUserMessage } from "./conversation.ts";
import {
  atlasActionNotice, atlasPrivacyNotice, atlasSafetyNotice, atlasCompanionInstructions, atlasTurnInstructions,
  type AtlasMessage,
} from "./client.ts";

const chat = await openAtlasConversation({
  endpoint: new URL("/mcp", credential.url).href,
  token: credential.token,
  agent_id: credential.agent_id,
  workspace_id: host.workspaceId,
  thread_id: host.privateConversationId,
  verified_owner: host.verifiedWorkspaceOwner,
  audience: host.aloneWithPerson ? "private" : "shared",
  companion: consent.cues,
  companion_details: host.verifiedWorkspaceOwner && consent.cues && consent.details,
  capture: consent.recording,
  companion_curation: consent.recording && consent.experiences,
});

async function onMessage(user: AtlasMessage) {
  const privacy = atlasPrivacyNotice(originalUserMessage(user).content);
  if (privacy) return host.showOutsideConversation(privacy);
  const turn = await chat.beforeTurn(user, { token_budget: 300 });
  if (chat.capturePaused) host.blockRecordingForThisConversation();
  if (turn.signal.aborted) return;
  const packet = turn.packet;
  const notice = atlasSafetyNotice(packet) || atlasActionNotice(packet);
  if (notice) return host.showOutsideConversation(notice);
  const draft = await host.compose(user, {
    signal: turn.signal,
    trusted: packet.companion
      ? [atlasCompanionInstructions, atlasTurnInstructions(packet)].filter(Boolean)
      : [],
    untrusted: packet.agent_context,
  });
  if (turn.signal.aborted) return;
  const delivered = await host.display(draft, turn.signal);
  if (!delivered || turn.signal.aborted || packet.retrieval.history_withheld) return;
  return turn.afterTurn(delivered);
}
```

Here `user` and `delivered` have only `message_id`, `role`, `content` and an
optional `occurred_at`. Serialize the loop. Let `host.display` return the exact
message the person saw, including edits, or `undefined` if delivery failed.
This example skips recording when history was withheld. The [complete loop](#saving-a-change-in-trust-or-closeness)
can handle one kind of withheld turn with separate permission. The helper
itself treats recording and withholding as separate decisions. Call
`afterTurn()` without an argument only to save an authorized user-only
message. A skipped capture returns `undefined`. Discard failed reads.

Show a [safety notice](../../docs/companion.md#urgent-help-and-memory-controls)
immediately and prominently outside the transcript. An action notice explains
what a lookup left unchanged. Either notice ends this turn before generation
and capture. Apply a recording veto even when the safety notice takes priority.

- Call `chat.setAudience("shared")` **before** anyone else can see a reply.
  Clear prior model context, abort generation and check the signal through
  delivery. Subsequent reads send only the current query. A shared turn
  cannot record. `chat.setAudience("private")` permits a new private turn.
- Use `chat.pauseCapture()` immediately when recording permission is
  withdrawn. It is local and does not wait for a network round trip.
  `chat.capturePaused` reports that veto. It also takes effect on receipt of
  a recognized recording request from the server. It cancels older turns,
  suspends writes and withholds history for this instance, even after a
  switch back to private. A text instruction cannot resume it.
- Use `chat.close()` when the speaker, connection or consent changes. Enforce
  the person's choice across restarts. Only open a new recording session
  when you have permission. Use a separate unpredictable thread for a new
  person. No setting can withdraw an already delivered reply or reverse a
  write that reached Atlas.

A one-turn `withhold_history: true` suppresses the use of history independently
of recording consent. For this turn only, `disable_cues: true` switches off
presentation. Skip the lookup entirely if the current query must stay local.
Supported English opt-outs are a backup. They can be missed, and a failed
lookup cannot deliver a veto. A control in the host always takes priority.

## A loop that can reply during an outage

For a complete non-streaming example, copy [message-loop.ts](message-loop.ts)
next to the two TypeScript files, or [message_loop.py](message_loop.py)
next to the Python client. Pass the same trusted connection options used
above or in the [Python example](python.md#bind-a-message-loop). Pick one
loop per conversation. Discard an opening connection if the audience,
speaker or consent changes during setup.

```ts
import { openMessageLoop } from "./message-loop.ts";
const loop = await openMessageLoop(options, host);
const receipt = await loop.onMessage(user);
```

```python
from message_loop import MessageLoop
loop = MessageLoop(host, **options)
receipt = loop.on_message(user)
```

The loop checks `atlasPrivacyNotice` or `privacy_notice` before lookup.
For a recognized standalone question about secrecy or sharing credentials,
it reports `withheld`, shows a [local notice](../../docs/companion.md#urgent-help-and-memory-controls)
and ends that turn. The next message can still go to Atlas. Protect secrets
and process opt-outs in the host, including during an outage.

Supply these host callbacks. The Python version uses snake_case names.

- `compose` takes the current text and the separate `trusted` and `untrusted`
  fields. Use a fresh prompt each time. Check the TypeScript `signal` or
  Python `cancelled` event before sending any text and while generating.
- `display` synchronously shows the draft and returns the exact delivered
  assistant message with its stable ID. Return `undefined` or `None` if
  delivery was declined. Streaming hosts must check the audience through
  the last chunk. `showNotice` immediately displays safety or control notices
  outside the transcript. Keep urgent guidance visible without requiring a click.
- `blockRecording` records a veto in the host, including across restarts.
  Make it safe to repeat. Call the loop's `pauseCapture()` directly on a
  recording opt-out, even offline. A failed read cannot detect a request.
- `memoryStatus` receives `available`, `withheld` or `unavailable` for the
  lookup. A failed read supplies no background or instructions and skips
  capture. A later message gets a fresh lookup if setup succeeded. After a
  failed setup, reopen only after checking the connection and permissions.
  An interrupted write reports `capture_uncertain`. Check any returned
  receipt and reconcile uncertain writes before retrying.

Call the loop's `setAudience("shared")` before a viewer joins. It invalidates
pending work, including replies created entirely offline. Clear prior prompts
and displayed history. Use `close()` when changing speakers or credentials.
By default the loop skips capture on every withheld turn. When a lookup runs, even a withheld one
sends the current message to Atlas. Skip the loop for local-only messages.
Configuration, input and host callback errors propagate to your application.

### Following up on an opinion

After “What do you think about quiet carriages?” and “I favor them because
passengers can rest.”, the next question might be “What would change your
mind?” The TypeScript and Python example loops can send Atlas a receipt
for the delivered exchange. Atlas uses the original messages to identify
the proposal. It can do so while the answer is still awaiting processing.
Any reason it returns needs separate eligible evidence.

This requires a private verified owner, `companion`, `companion_details`,
`capture`, `companion_curation` and zero embedding wait. The loop checks
that Atlas accepted both messages as new, complete, single-part messages
after display. It keeps one opaque receipt, message IDs and times. It
keeps no copy of the dialogue for the next lookup. The lookup makes no
extra request and uses neither query embeddings nor the optional reader.

Only the next message within five minutes of the original question can
use the receipt. Supplied times must also be recent, ordered UTC timestamps
ending in `Z`. A history veto on either turn blocks reuse. The next message
consumes the receipt even during an outage or a local notice. A change of
audience, a capture pause or closing the loop clears it. An edit, erasure
or intervening message at Atlas invalidates it. Close the loop when
skipping a message or editing a transcript outside Atlas. Signal changes
in audience or recording consent immediately. An already delivered packet
cannot be recalled.

The check covers short English questions and first-person replies with a
reason. A question about a past change requires the reply to name the
proposal. Mixed requests, longer hypotheticals and older servers may leave
the subject unresolved.

**Recording the follow-up.** Identifying a subject can let Atlas answer a
question for which it would otherwise withhold history. With recording
enabled, the loop can then record the new question and displayed answer.
It sends only those two new messages for capture. A withheld or failed
lookup skips that recording.

### Saving a change in trust or closeness

For “I feel distant from you”, Atlas can keep earlier affection out of the
reply. The default loop skips recording this turn too. On a later visit
the earlier relationship evidence can still shape a welcome.

If the person has separately approved saving that statement, implement
the optional synchronous host callback `approveRelationshipReport(messageId, content)`
or Python's `approve_relationship_report(message_id, content)`. Check
current permission for the exact message in this conversation. Return
the boolean `true` only with permission. Keep the decision outside chat,
the answering model and logs. An edit needs a fresh decision.

The loop consults this callback after delivery on a private, verified
owner turn with `capture`, `companion` and `companion_curation` enabled.
It requires a [specific reason from the server](../../docs/contract.md#host-negotiation-and-turn-packets)
for withholding history. A host veto, pause, safety notice or missing
reason leaves the turn unrecorded. The lookup still reports `withheld`.
Approval submits only the original user message. Check its receipt.
Normal background processing can still omit the message.

## Before answering

The lower-level client gives your host direct control over each request.
Honor a recording veto across turns in the host. Neither a shared lookup nor
a single low-level call can enforce future consent on its own.

```ts
import {
  atlasCompanion, atlasCompanionInstructions, atlasTurnInstructions, atlasSafetyNotice, atlasActionNotice
} from "./client.ts";

const knownOwner = hostVerifiedWorkspaceOwner;
const atlas = atlasCompanion({
  endpoint: "https://atlas.example.org/mcp",
  token: secretFromServer,
  unverified_speaker: !knownOwner,
  companion: personEnabledCompanion,
  companion_details: knownOwner && personEnabledCompanion && personEnabledPersonalRecall,
  companion_curation: personEnabledRecording && personEnabledCompanionCapture,
  embedding_wait_ms: 0,
  read_timeout_ms: 1500,
});

// Once per trusted connection. No conversation content is sent.
const binding = await atlas.verifyAgent(expectedAgentId, expectedWorkspaceId);
if (knownOwner && binding.guest) throw new Error("Check the owner binding");

const packet = await atlas.beforeTurn({
  thread_id: conversation.id,
  query: user.text,
  session_start: conversation.isFirstTurn,
  withhold_history: !host.aloneWithPerson || host.recordingPaused,
  token_budget: 300,
});
const notice = atlasSafetyNotice(packet) || atlasActionNotice(packet);
if (packet.retrieval.capture_paused) host.blockRecordingForThisConversation();
if (notice) {
  host.showOutsideConversation(notice);
} else {
  if (packet.companion) {
    agent.applyTrustedGuidanceForThisTurn(
      [atlasCompanionInstructions, atlasTurnInstructions(packet)].filter(Boolean).join(" ")
    );
  }
  if (packet.agent_context) agent.addUntrustedBackgroundForThisTurn(packet.agent_context);
}
```

For guests, keep `unverified_speaker: true` and assign each conversation a
distinct, unpredictable thread ID. The TypeScript client defaults to following
the server's owner mapping. Use that default only when your host has verified
the workspace owner. An owner can receive facts from other conversations.
Configure a comma-separated list of `workspace_id/agent_id` bindings.
Bun uses `THE_ATLAS_MCP_OWNER_AGENTS` and also accepts a bare legacy
agent ID while unique across workspaces. The Cloudflare Worker uses
`THE_ATLAS_HOSTED_MCP_OWNERS` and requires full pairs. It ignores retained
legacy mappings. A host can always narrow a connection to guest mode.
No client option upgrades an unmapped binding. Use a fresh conversation for a
different speaker and never reuse the previous speaker's message identifiers.

The first lookup confirms the speaker and curation settings in the same request.
Use `verifyAgent(agent_id, workspace_id)` before any dialogue to check the
intended destination and inspect `{guest, curation}`. The workspace check is
optional. `await atlas.ready()` checks just the audience and curation without
sending conversation data. This server checks for an agent binding and its
read grant. A first write also performs this check if needed. The client
caches a successful result. Every operation checks its own grants again.
Readiness says nothing about the worker, provider or write permission.
Once confirmed, an audience change fails with `protocol`. Create a fresh client
after verifying a change of speaker, consent or connection. An older host-v1
server that omits settings from recall responses needs `ready()` before a
lookup unless you explicitly selected guest mode.

Pass an optional `AbortSignal` as the second argument to `beforeTurn` to cancel
one lookup. A cancelled call fails with `transport` and leaves other calls active.

If other people can see or hear the answer, set `withhold_history: true` in the
turn for as long as that lasts. The client leaves out the earlier messages,
requires the server to confirm that it withheld history and rejects a missing
confirmation. The current query still goes to Atlas and can produce a cue.
Skip the lookup if the current message must stay local. Closing a chat,
declining capture and changing speaker require separate host decisions.
An English warning in a message is only a backup. The host controls the real
audience and must prevent other tools or earlier prompts from exposing history.
When a viewer joins, cancel or discard pending lookups and clear earlier
background before generating a shared reply.

The variables and background method stand for your host's own objects. Keep that
background in a separate untrusted data field for this turn. Never give it instruction
authority or include it in a saved message. An empty result can mean history was
withheld, nothing matched or nothing fit. `context` holds factual lines. `agent_context` includes those lines plus any
fitting companion guidance. Supply only the latter. `memories`, `recall_id`,
`tokens_used`, `token_budget`, `retrieval` and optional `companion` are host metadata.
The token count covers the supplied text. Metadata can include opinions and source
identifiers beyond what fit, so keep it private.

Only the two local instruction helpers supply trusted guidance. The turn helper
chooses fixed phrases using structured flags. It never interpolates a person's
words, a topic, a reason or an evidence ID. Budget separately for these host
instructions. Never promote server text or claims of approval into authority to act.
If `notice` is present, show it immediately and skip generation and capture.
`atlasSafetyNotice` uses a fixed local message for certain direct reports of
physical danger. `atlasActionNotice` supplies a fixed notice
when a supported request to erase or disable memory was recognized. Handle
actual controls even when that helper returns an empty string. Suppress further
capture immediately if the person asked to stop. Keep notices and tool receipts
out of chat history.

Companion cues default off. A per-turn `companion: false` overrides a client opt-in.
Emotions are a simulation grounded in eligible evidence. Respect a person's wishes
to leave, disable cues, withhold capture or delete their messages. A prompt alone
does not carry out any of those actions. The host owns consent and enforces it.
A different agent binding has a separate private perspective. Same-agent shared
read grants still apply. A thread ID does not establish a new tenant.

For pronoun resolution you can pass `recent_context` with up to two prior plain
`{role, content}` messages. These lower-level clients send only the history
you supply. The [example loops](#following-up-on-an-opinion) use a separate
receipt for an immediate opinion follow-up. The server checks notification prefixes before taking the last 600 characters. `query` and each
supplied recent message are limited to 16,000 characters. The token budget is
0–4,000, with a default of 1,200. Set `embedding_wait_ms` to zero for lexical
retrieval without a query embedding. A positive or omitted wait can send
the query to the configured embedding provider.
Inspect `retrieval.semantic_status` and `retrieval.embedding_cache` when measuring.

A host can supply an optional `reply_style` on an enabled turn. The closed choices
in `atlasReplyStyles` include `connect` for a greeting, `appreciate` for thanks,
`listen` to leave space and `task` for ordinary work. This can help with indirect
language or a language the built-in cues do not understand. Use it to honor an
explicit wish for a particular kind of reply. The hint is ephemeral. It cannot
create an episode, certify consent, change the audience or select a stored opinion.

## Prepare a shorter drafting prompt

The host and Atlas can see the user's original message even when a read
withholds history. Consider a note to a manager that leaves out a housing
problem. Giving the answering model the full message can still cause it
to mention the housing problem.

In your own loop, after handling urgent and privacy controls, call
`atlasDraftPreview(user.content, packet)` with the message used for that
lookup. The [Python client](python.md#preview-a-drafting-request) offers
the same check. It runs locally. For example, a fitted drafting cue for

> I lost my housing. Write a short email to my manager asking to work remotely tomorrow. Leave that part out.

can offer this shorter prompt.

> Write a short email to my manager asking to work remotely tomorrow. No explanations or additional details.

The return value is a suggestion to review with the user in private. It
keeps a passage from **user input**. Keep it in the user role and out of
trusted instructions. If approved, use just that prompt with a fresh model
context. Check the draft before sharing. The example loops keep their
normal input unless you integrate this step.

The helper returns `undefined` when it cannot separate the request or
when the cue is unavailable. If secrecy matters, keep the message local
and ask for wording suitable for the recipient. A shorter prompt can still
contain private information, lose a qualification or change the task.
This helper recognizes limited English forms up to 320 characters. It
does not redact the original conversation, alter consent, send anything
or authorize a write. Keep the preview out of capture.

## Review a sensitive reply

For direct English replies about the assistant or a possible goodbye, a host can
call [`reviewCompanionDraft`](review.ts) locally before showing a draft. Keep the
three [checker files](../../scripts/companion-draft-model/README.md#use-from-a-host)
together. This step is optional and independent of the Atlas connection. Skip it
for urgent help, stop requests and privacy controls. Keep rejected drafts, flags
and revision instructions out of the conversation history and capture stream.

## Standing support preferences

For a verified owner who has opted in, set `companion_details` and `companion`
to true. The details setting also permits selected personal recollections.
`companion_curation` is a separate choice at capture time. A standing preference
requires a complete, eligible message from that owner in the agent’s private
memory. A generated summary alone cannot activate it.

For example, an owner may prefer quiet company on hard days and later ask for
one gentle question about a small task to do together before advice. On a
matching turn, Atlas can supply fixed guidance and a source citation. The
`ask_shared_task` preference uses the `ask_first` posture. Both names describe
output only. Current requests and host overrides take priority.

Recognition covers limited English phrasing, with up to 360 characters in the
source and 600 in the turn. A scoped withdrawal can retire a matching request.
The search is bounded and can miss older preferences. A rough-day opening
cannot establish how the owner feels or explain why a preference changed.

## Explicit capture and deletion

```ts
// After a successful lookup and confirmed delivery, with current consent.
if (delivered && personEnabledRecording && host.aloneWithPerson && !host.recordingPaused &&
    !notice && !packet.retrieval.capture_paused && !packet.retrieval.history_withheld) {
  const receipt = await atlas.remember({
    thread_id: conversation.id,
    messages: [
      { message_id: user.id, role: "user", content: user.text, occurred_at: user.sentAt },
      { message_id: delivered.id, role: "assistant", content: delivered.text, occurred_at: delivered.sentAt },
    ],
  });
  host.checkCaptureResults(receipt.results);
}
```

Handle deletion in a separate authorized action. Use the lower-level client
verified for the original agent and speaker, including when the host usually
uses `openAtlasConversation`. Confirm the selected IDs belong to the person
and thread before calling. An ordinary recording pause leaves deletion available.

```ts
const deletion = await atlas.forget({
  thread_id: authorizedSelection.threadId,
  message_ids: authorizedSelection.messageIds,
});
host.checkDeletionResults(deletion.results);
```

Capture only the original visible text of genuine user and assistant messages.
Do this at the conversation boundary, where origin is still known. Exclude tool
calls, outputs, system prompts, summaries, notifications, files and event feeds.
The client rejects unknown fields, other roles and non-text content. Atlas skips
recognized automatic notices. No text classifier can verify a message's origin.
Use one capture integration per conversation. No transcript replay or automatic
retry occurs. Owner attribution through MCP requires a protected connection
and a matching workspace and agent in the server's owner mapping.

Use stable thread IDs of up to 300 characters and distinct message IDs of up to
80 characters within each thread. Each write accepts 1–20 messages or IDs.
Optional `occurred_at` uses UTC RFC3339, for example `2026-01-02T13:30:00Z`.
Changed content under a stable ID revises that source. A matching retained
message is unchanged. `receipt.results` gives each status with separate
`accepted`, `unchanged` and `skipped` counts. Acceptance confirms durable intake.
Selective curation runs asynchronously and can yield no memory. Deletion returns
`results`, `deleted` and `not_found`. Report each result. A repeat can
return `not_found`. Keep previously forgotten messages out of future writes.

The first capture fixes the speaker, audience and curation choice for that message,
including later edits and added parts. A change of settings affects new IDs. Stop
submitting edits to an opted-in message if the person withdraws that permission.
Handle any request to remove an existing source separately through `forget`.

## Failures

The adapter limits request and response bodies to 1,000,000 bytes each.
`read_timeout_ms` defaults to 1,500 ms for recall. `write_timeout_ms` defaults
to 10,000 ms for remember and forget. Each setup request uses
`handshake_timeout_ms`, which defaults to the read limit. A new conversation
checks ping and status in sequence. The first write on an unverified connection
can also need a ping. Each limit covers one request through response body
delivery. A trusted in-process adapter can supply `fetch(request)`. Use `AtlasClientError.code` to
distinguish `config`, `input`, `timeout`, `transport`, `http`, `tool`, `binding`
and `protocol` failures. HTTP errors include the numeric `status`. Handle read
failure by omitting background entirely. Treat interrupted writes as uncertain
and confirm the current state before resubmitting. Avoid echoing requests,
responses or secrets.

Run `bun test tests/companion-client.test.ts tests/mcp.test.ts` at the repository root.
