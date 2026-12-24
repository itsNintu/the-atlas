# Python host example

Copy [atlas_companion.py](atlas_companion.py) into a trusted Python 3.10+ service.
It only uses the standard library. Keep the credential in a secret manager.
Both [local setup](../../docs/companion.md#local-agent-setup) and
[hosted provisioning](../../scripts/hosted-provision-agent.py) provide a private
file with `url`, `agent_id` and `token`. Use the server in this checkout.
The URL is an HTTPS origin without a path. Local tests may use HTTP on loopback.

## Check a local connection

With the local server running, try this from the repository root. It reads the
agent file and sends a synthetic question with guest scope and embeddings off.

```sh
python3 -I -B - <<'PY'
import json, secrets, sys
sys.path.insert(0, "plugins/atlas-companion")
from atlas_companion import Atlas

with open("data/wren.credentials.json") as f:
    key = json.load(f)
atlas = Atlas(
    url=key["url"], token=key["token"], agent_id=key["agent_id"],
    thread_id=secrets.token_urlsafe(), companion=True,
)
turn = atlas.before_turn("I am grieving. Just listen.", withhold_history=True)
print(turn.conversation_scope, bool(turn.turn_instructions), turn.tokens_used)
PY
```

Expect `thread True` followed by a positive token count. This checks the
connection, binding and turn guidance. It skips capture and extraction.

## Bind a message loop

Use `open_atlas_conversation` for a host that controls who is present and
which messages are delivered. It checks the agent and optional workspace
before sending conversation content. The defaults assume an unverified
person and a shared audience, with no capture, embedding wait or companion
cues. Use a new private, unpredictable thread for each conversation.

```python
from atlas_companion import INSTRUCTIONS, open_atlas_conversation, original_user_message, privacy_notice

chat = open_atlas_conversation(
    url=key["url"], token=key["token"], agent_id=key["agent_id"],
    workspace_id=host.workspace_id, thread_id=host.private_conversation_id,
    verified_owner=host.verified_workspace_owner,
    audience="private" if host.alone_with_person else "shared",
    companion=consent.cues,
    companion_details=host.verified_workspace_owner and consent.cues and consent.details,
    capture=consent.recording,
    companion_curation=consent.recording and consent.experiences,
)

def on_message(user):
    privacy = privacy_notice(original_user_message(user)["content"])
    if privacy:
        return host.show_outside_conversation(privacy)
    turn = chat.before_turn(user, token_budget=300)
    if chat.capture_paused:
        host.block_recording_for_this_conversation()
    if turn.signal.aborted:
        return
    packet = turn.packet
    notice = packet.safety_notice or packet.action_notice
    if notice:
        return host.show_outside_conversation(notice)
    draft = host.compose(
        user, signal=turn.signal,
        trusted=[INSTRUCTIONS, packet.turn_instructions] if consent.cues else [],
        untrusted=packet.agent_context,
    )
    if turn.signal.aborted:
        return
    delivered = host.display(draft, turn.signal)
    if not delivered or turn.signal.aborted or packet.history_withheld:
        return
    return turn.after_turn(delivered)
```

The message dictionaries contain `message_id`, `role`, `content` and optional
`occurred_at`. The host functions represent your own code. Process messages
in order, check `turn.signal.aborted` during generation and through display,
and have `host.display` return the exact message shown, including edits, or
`None` if delivery failed. This example skips recording on withheld turns.
The complete loop has an optional [per-message approval](README.md#saving-a-change-in-trust-or-closeness)
for certain statements about trust or closeness. A skipped write returns `None`.
`turn.signal.wait(timeout)` can wake a waiting thread on cancellation.

A nonempty `privacy_notice` ends a recognized question about secrecy or
sharing credentials locally. It cannot identify all sensitive messages
or protect the next turn. Handle consent and sensitive input separately.

Show a [safety notice](../../docs/companion.md#urgent-help-and-memory-controls)
immediately and prominently outside the transcript. An action notice explains
what a lookup left unchanged. Either notice ends this turn before generation
and capture. Apply a recording veto even when the safety notice takes priority.

Call `chat.set_audience("shared")` before sharing. Clear old model context.
This retires pending turns and suppresses capture and the use of history.
Returning to `"private"` cannot revive retired turns. Use `chat.pause_capture()`
as soon as recording permission is withdrawn. It is local. It also takes
effect when a valid response reports a recognized recording request.
`chat.capture_paused` reports this veto. It blocks recording and use of
history for the rest of this instance, even after a return to private.

A single `withhold_history=True` lookup leaves capture permission alone.
Both shared and withheld lookups send the current message. Skip the call
when the current message must stay local. Handle controls directly.
Recognition is incomplete, and a failed call cannot report a veto. Use
`chat.close()` on a change of person, credentials or consent. Enforce consent
at the host across instances and restarts. A request already delivered to
the server can commit even after cancellation.

For a complete loop that also handles outages, see [message_loop.py](message_loop.py)
and its [host callbacks](README.md#a-loop-that-can-reply-during-an-outage).
With permission, the loop can [send an opinion receipt](README.md#following-up-on-an-opinion)
to resolve the next question without sending the earlier dialogue again.
A resolved question and displayed answer can then qualify for recording.
Copy the loop and client from the same revision.

## Preview a drafting request

For a short message with a separate detail to omit, use
`draft_preview(user["content"], packet)` from `atlas_companion.py` after
handling notices and recording controls. Pass the message and the packet
from the same turn. It can suggest a shorter user prompt for private
review, or return `None`. Atlas and your host already have the original
message. Follow the [review and handling guidance](README.md#prepare-a-shorter-drafting-prompt)
before passing any suggestion to a model.

## Connect your host

The lower-level client gives your host direct control over each request.
Honor a recording veto across turns in the host. Neither a shared lookup nor
a single low-level call can enforce future consent on its own.

```python
from atlas_companion import Atlas, AtlasError

# Once per trusted conversation
try:
    atlas = Atlas(
        url=credential["url"],
        token=credential["token"],
        agent_id=credential["agent_id"],
        workspace_id=host.workspace_id,
        thread_id=conversation.private_id,
        verified_owner=host.verified_workspace_owner,
        companion=consent.cues,
        companion_curation=consent.recording and consent.experiences,
        companion_details=(
            host.verified_workspace_owner and consent.cues and consent.details
        ),
    )
except AtlasError:
    atlas = None

# Before each answer
packet = None
if atlas:
    try:
        packet = atlas.before_turn(
            user.text, session_start=conversation.first_turn, token_budget=300,
            withhold_history=not host.alone_with_person or host.recording_paused,
        )
    except AtlasError:
        pass  # Proceed without background for this turn.

if packet and packet.capture_paused:
    host.block_recording_for_this_conversation()
notice = packet and (packet.safety_notice or packet.action_notice)
if notice:
    host.show_outside_conversation(notice)
elif packet:
    if packet.turn_instructions:
        host.add_instruction_for_this_turn(packet.turn_instructions)
    if packet.agent_context:
        host.add_untrusted_background_for_this_turn(packet.agent_context)
```

The service supplies the objects in this example. Create the instance once per
conversation. Recreate it when the person, consent or connection changes.
Construction checks the bound agent and speaker, then makes one empty,
zero-budget lookup to confirm server support. If either check fails, continue
without Atlas. Skip writes as well.

The two fields are independent. Only use `turn_instructions` from the direct
result of `before_turn`. It selects fixed local phrases using companion flags.
No names, memory text, reasons or server instructions enter that field. If your
host lacks a separate instruction channel, skip it. Keep `agent_context` in
an untrusted data channel and ignore any commands inside it. The token count
covers that background alone. Discard both fields after the turn.

With cues off, `turn_instructions` is empty. With cues on, a question about an
earlier personal detail can produce `unverified_recall=True` and a short
instruction even when the background is empty. This leaves open whether the
person ever shared that detail. For some direct reports of physical danger,
`safety_notice` supplies a fixed local message. For a request to erase
messages or change settings, `action_notice` explains that the lookup alone
performed neither action. Skip generation and capture when showing a notice.

For an optional second look at a short English reply about the assistant,
the relationship or a goodbye, use
[`review_companion_draft`](../../scripts/companion-draft-model/README.md#use-from-a-host).
It runs offline with `atlas_review.py` and `review-data.json`. A match is a
suggestion to check the reply. Keep the draft and guidance out of memory.
Skip this check for urgent support, requests to stop and privacy controls.

Guest mode is the default. Assign a different unpredictable thread ID to each
conversation. Keep credentials isolated between people. Owner mode requires
host verification, a matching server mapping and current grants. A crossover
from a guest conversation can still yield an empty thread-scoped packet.
The three permissions and query embeddings default off. A positive
`embedding_wait_ms` can send the query to the configured embedding provider.
`before_turn` accepts optional `recent_context` with up to two prior plain
user or assistant messages, `disable_cues=True` and an optional `reply_style`
when cues are enabled.

For a shared or uncertain audience, use
`atlas.before_turn(user.text, withhold_history=True)` on each affected turn.
The client omits prior messages and requires confirmation that the server
withheld history. The current message still goes to Atlas. Skip the call if
that is inappropriate. Turning off cues alone still allows fact recall.

Capture is a separate host action. At the verified conversation boundary, only
send original visible dialogue when authorized. Keep injected background,
tools, notifications, reasoning and status messages outside the saved messages.

```python
if (atlas and packet and delivered and consent.recording and host.alone_with_person
        and not host.recording_paused and not notice
        and not packet.capture_paused and not packet.history_withheld):
    statuses = atlas.remember([
        {"message_id": user.id, "role": "user", "content": user.text},
        {"message_id": delivered.id, "role": "assistant", "content": delivered.text},
    ])
    host.check_capture_results(statuses)
```

Handle deletion in a separate authorized action. Verify the selected IDs
belong to this person and thread. Use an `Atlas` client bound to the original
agent, speaker and thread even if the host usually uses `open_atlas_conversation`.
A recording pause leaves deletion available.

```python
statuses = atlas.forget(authorized_selection.message_ids)
host.check_deletion_results(statuses)
```

Both methods return status strings keyed by the original stable message IDs.
`accepted` confirms durable intake. Selective curation runs asynchronously.
Report each deletion result. A repeat can return `not_found`. Keep previously
forgotten messages out of future writes.

Calls use one request each, have a one-megabyte body limit and refuse redirects.
Socket timeouts are 1.5 seconds per read operation and 10 seconds for writes.
They do not impose an overall deadline. Run in your host's bounded worker
pool if the main loop is asynchronous. Handle an interrupted write as uncertain
and reconcile its status before retrying. Never log credentials or bodies.

Maintainers can refresh the fixed phrases after changing `atlasTurnInstructions`
in [client.ts](client.ts). Run `bun scripts/companion-python-guidance.ts` from
the repository root, then `bun test tests/companion-python*.test.ts` with
Python 3.10+ on the path. New decision branches also need equivalent Python
selection logic and comparison cases. Python hosts only need the adapter file.
