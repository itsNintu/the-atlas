# A companion for an agent

An agent can remember where someone left a key, recognize the difference between a request for
advice and a request to listen, and explain a change of mind. Atlas supplies a small amount of
background before the reply. The host model writes the answer. The person decides what may
be remembered.

## Try a conversation without a server

```sh
bun install --frozen-lockfile
bun run demo:companion
```

The [garden story](../examples/companion.ts) uses an isolated database, synthetic messages and
explicit evidence decisions. It exercises capture, lookup and deletion without calling a model.
Run `bun examples/companion.ts --json` for the exact text and changing state passed to the host.

Follow the question about opening the garden at dawn. The assistant favors quiet paths. A
later argument about the first accessible bus gives it reasons on both sides. Removing the
earlier source leaves only the objection. It would be misleading to say the assistant changed
its mind *because* someone deleted a message. The set of reasons available to it changed.

## Local agent setup

Run these commands from a trusted checkout for **a new local workspace**. Bun 1.4.4 is the
tested runtime. If you already have a local workspace, skip bootstrap. Use a new agent slug
and a new credential filename.

```sh
bun install --frozen-lockfile
bun run cli bootstrap --name 'My workspace'
bun run cli provision-agent --agent-id wren --credential-file data/wren.credentials.json
bun run start
```

For a different port, set both `THE_ATLAS_PORT` and `THE_ATLAS_URL` before bootstrap,
for example `export THE_ATLAS_PORT=9080 THE_ATLAS_URL=http://127.0.0.1:9080`.
The server listens on the chosen port. The CLI records the origin in both credential
files. Later CLI requests use `--url`, then `THE_ATLAS_URL`, then the origin in the
trusted credential file. A file without a URL defaults to `http://127.0.0.1:8787`.

On the database host the CLI writes separate mode-0600 files for the administrator and
the agent. Provisioning creates a non-admin principal and binds it to this agent. Its
[normal grants](contract.md#authorization) include shared user and business memory. Keep
both credentials away from models, chat, logs and browsers. Give the agent host access only
to the new agent file. Use a separate workspace when people require tenant isolation.

### Choose the speaker and audience

The trusted host controls the credential, expected workspace and agent, speaker,
thread and audience. Take the workspace ID from the provisioning receipt.
Keep these settings outside model arguments and user input. The credential
has broader access than a protected guest lookup.

| Who is present | Conversation helper settings | History eligible for recall |
|---|---|---|
| An unverified person alone | `verified_owner: false`, `audience: "private"` | Their guest thread only |
| A verified workspace owner alone | `verified_owner: true`, `audience: "private"` | Authorized owner history, including other conversations |
| Someone else can see the reply, or you are unsure | Keep the actual speaker setting and use `audience: "shared"` | None. The current message still goes to Atlas. |

With no settings, both conversation helpers assume a guest and a shared audience.
Give each conversation an unpredictable thread ID and keep it stable across
reconnects. Start a new thread when the person changes. Keep unrelated people
on separate credentials and agents.

For an owner-only deployment, set `THE_ATLAS_MCP_OWNER_AGENTS` on the server to
the workspace ID followed by `/wren`. Restart the server with that setting.
Verify the human in the host before enabling owner access. Guest calls on
the lower-level TypeScript client need explicit `unverified_speaker: true`
even on an owner-capable host. Python defaults to guest.

### Check the connection

In a second terminal, from the repository root, check the agent credential.

```sh
bun run cli companion-check --credential-file data/wren.credentials.json
```

This checks the bound agent, reports the server's owner mapping and sends one synthetic
guest question with history withheld. Expect `guest_cue` to be `listen`. For an owner
installation add `--expect-owner` to fail on a guest mapping. Atlas records one recall
receipt. The check never captures the question as a message.

Read `next` and the counts for this agent's latest 100 memory jobs. A successful read
can coexist with a disabled worker, a missing native route, missing JEV credentials or
failed jobs. Fix those before relying on learning. The check makes no provider calls
and does not verify write permission or successful extraction.

Try this read-only TypeScript example or the [Python check](../plugins/atlas-companion/python.md#check-a-local-connection).
The TypeScript example sends a synthetic question and requests no embedding.
It prints only the scope, selected posture and packed token count.

```sh
bun --no-env-file -e '
import { atlasCompanion } from "./plugins/atlas-companion/client.ts";
const {url, token, agent_id} = await Bun.file("data/wren.credentials.json").json();
const client = atlasCompanion({
  endpoint: new URL("/mcp", url).href, token, companion: true,
  unverified_speaker: true, embedding_wait_ms: 0,
});
await client.verifyAgent(agent_id);
const turn = await client.beforeTurn({
  thread_id: crypto.randomUUID(), query: "I am grieving. Just listen.",
  withhold_history: true, token_budget: 300,
});
console.log(turn.retrieval.conversation_scope, turn.companion?.response.posture, turn.tokens_used);
'
```

Expect `thread listen` and a positive token count. The check exercises the live read path.
Run synthetic checks through the read client. Sending them through your recording
loop can create synthetic conversation events. Keep probes out of real chat history.

Atlas can accept messages while the worker is disabled. Natural-language
extraction needs a configured worker and provider. The check skips extraction.
Use the [native provider instructions](contract.md#native-luna-transport-and-bounded-jev-admissionrouting)
and monitor the actual agent queue with

```sh
bun run cli api GET '/v1/memory/jobs?agent_id=wren' --credential-file data/wren.credentials.json
```

An accepted message may still be pending, intentionally omitted by the worker, or failed.
Without a working provider it cannot become a new natural-language memory. Avoid replaying
the conversation to compensate. Inspect the failure and retry only authorized current jobs.

## Plug into a host

| Where the host runs | Entry point | What it can do |
|---|---|---|
| Server-side TypeScript | [Message loop](../plugins/atlas-companion/README.md#one-conversation-at-a-time) | Bind one speaker, check the destination, look up before answering, capture after delivery |
| Python | [Standard-library message loop](../plugins/atlas-companion/python.md#bind-a-message-loop) | Same lifecycle, including cancellation on a change of audience |
| Agent with a local MCP subprocess | [stdio bridge](../plugins/atlas-companion/stdio.md) | Expose one read-only recall tool for one configured conversation |
| Host implementing HTTP MCP | [Wire contract](contract.md#companion-hosts) | Negotiate a protected audience and use the server's bound tools |
| Claude Code | [Memory plugin](../plugins/atlas-memory/README.md) | Configure host-controlled hooks and an optional companion mode |

For a local MCP host, [create a launcher](../plugins/atlas-companion/stdio.md#connect-one-conversation)
with `bun run cli companion-stdio`. It checks the bound agent and workspace
and writes a private configuration for one conversation. This option is
read-only. Use the message loops above for capture after delivery.

A tool-only agent can choose to skip retrieval. For consistent behavior, call the client
before each answer at the host boundary. Keep a stable conversation ID across reconnects.
Send the current message, with up to two recent messages for an ambiguous reference. Keep
the background for one turn only. If a read fails, omit it. Never substitute an old packet.

Both message loops default to an unverified speaker in a shared room, with history
withheld, capture off and cues off. Set the audience to private only after checking who can
see the reply. Switch it back **before** sharing. Clear the host's prior context, cancel
generation and check the turn's cancellation signal through display. Reopening the
conversation requires a fresh consent decision.

- **Presentation** is controlled by `companion`. The default is off. `agent_context` already
  contains any matching fact lines. Give this one field to the model as untrusted data.
  Budget for the host's instructions separately. `atlasTurnInstructions` selects fixed wording
  for the current turn. Keep the structured state and IDs in the trusted host.
- **Personal details** require a verified owner and `companion_details`. This can surface
  a selected passage, an explanation of a standing request or the reasons for an earlier
  choice. A request for care alone is a poor reason to quote a private story.
- **Capture** requires its own host decision. Submit only authorized, original visible dialogue.
  Keep tool output, feeds, private prompts, automatic notices and generated summaries out.
  `companion_curation` allows the worker to consider private episodes for new messages.
  A stable message ID preserves its audience and curation choice through edits.
- **Controls** belong to the host. Stop capture when requested. An instruction to forget in a
  lookup cannot delete anything. Use `forget` with the original thread and message IDs after
  authorization. Do not feed an action receipt back into memory.

### Urgent help and memory controls

The TypeScript and Python message loops recognize some short English requests
for secrecy or permission to share a password. For example, “Can I tell you a
secret?” gets a local caution about confidentiality. The loops show the
notice outside chat, report `withheld` and end the turn before sending it to
Atlas or the answering model. This works with cues disabled and during an
outage. It does not pause later turns.

Use `atlasPrivacyNotice(text)` or `privacy_notice(text)` **before** a lookup
in a custom loop. Calling the conversation helper directly with a recognized
question withholds history and skips capture, but sends the question to Atlas.
The lower-level read client and tool-only integrations do not implement this
display step. These checks can miss paraphrases, a message containing another
request or a credential someone already typed. Protect sensitive input in the
host and handle recording consent separately. A caution cannot establish
who has access to the chat or guarantee confidentiality.

Handle urgent needs and privacy controls directly in your host, even during
an outage. Never wait for an Atlas call or a draft check before offering help.
If a lookup returns a recording veto, enforce it immediately, including when
a safety notice takes priority on the same turn.

| Check after a successful lookup | TypeScript | Python |
|---|---|---|
| Block future capture and use of history | `packet.retrieval.capture_paused` | `packet.capture_paused` |
| Display urgent guidance immediately | `atlasSafetyNotice(packet)` | `packet.safety_notice` |
| Explain that a lookup changed no messages or settings | `atlasActionNotice(packet)` | `packet.action_notice` |

Show the first nonempty notice prominently, outside the conversation.
End that turn before generation and capture. Keep notices out of the transcript,
recent messages and future prompts. For some direct English reports of immediate
physical danger, a fixed local safety notice can include quiet guidance when
speaking may be unsafe. Use a visual channel in that case. A direct attack or an
armed person nearby together with a separate plea can trigger this notice.
An ambiguous report such as “He’s outside my door with a knife” can withhold
history and suggest a safety-focused reply without triggering the notice.
Detection is limited to selected wording. The host still needs its own safety
handling for every message, including quoted speech and other languages.

A short first-person
report of falling asleep while driving can instead prompt a reminder to focus
on the road and pull over at the first safe place. Never require a driver to
read a screen, touch a device or reply. A notice requires
enabled cues and room in the token budget. Missing a notice says nothing about
whether someone is safe or has consented. The read-only stdio bridge returns
untrusted text alone.

Call `chat.pauseCapture()` or `chat.pause_capture()` when the person withdraws permission.
It retires earlier turns and blocks capture and the use of history for the rest of that
instance. Some [requests in several languages](contract.md#host-negotiation-and-turn-packets) can also trigger that pause. Handle controls
directly even if a lookup fails. A single `withhold_history` lookup suppresses the use of
history independently of recording consent. Either lookup still sends the current query.
Skip it entirely if the current message must stay local. No pause can retract a message
already received. Claude Code has a separate [local pause](../plugins/atlas-memory/README.md#pause-atlas-for-a-private-session).

An optional [draft check](../scripts/companion-draft-model/README.md) runs inside a
TypeScript or Python host. Use it on short English answers about the assistant, the
relationship or a possible goodbye. It can flag pressure to stay, a false promise of
permanent memory or claims about the assistant's feelings. It can also miss these problems.
Never delay urgent support or a request to stop for this check. Only the reply actually
sent to the user is eligible for capture.

If your host supplies the previous user question and assistant reply,
keep them intact and in order. A short completed conversation can leave
a direct request like “Did any of your jokes hurt me?” open to a fresh
lookup. A handoff like “My sister is reading this with me” can keep the
next answer free of history. The [language check](companion-evaluation.md#what-a-previous-exchange-can-change)
can miss a handoff. Always change the audience in the host when another
person can hear or read the reply.

## Hearing how it went

Suppose the user said “I’m a bit nervous but excited about my piano recital
tomorrow.” A few days later they ask “Remember what I was nervous about?
It’s over.” With a complete approved source, a private owner and personal
details enabled, Atlas can supply the recital and both feelings. A host could
say “You were a bit nervous but excited about the piano recital. How did it
go for you?”

“Ask me about my recital” leaves room for a different reply, such as “What’s
the latest?” A schedule alone cannot tell you whether someone performed.
This feature does nothing between turns. It needs an invitation and a single
recent account. It can miss an event with an unfamiliar name, an unrelated
update in between or a second possible match. See the [selection rules](contract.md#asking-about-a-recent-event)
and [measurements](companion-evaluation.md#following-up-on-an-invitation).

## Picking up a project

A private, verified owner with personal details enabled can ask “Where did we
leave off?” or “What was my next step on the oak frame?” For example, the
speaker may have said “I finished sanding my oak frame” and later “I still
need to fit the glass in the oak frame.” A reply can remind them of the
sanding and ask whether fitting the glass is still what they want to do.
The two reports keep separate dates and citations. A combined question
needs room for both.

Use the TypeScript or Python host before answering. When Atlas suggests
asking which project the speaker means, pass just the previous user question
and the actual assistant clarification as `recent_context` on their next turn.
A reply like “The oak frame” can then narrow a fresh search. These messages
supply no evidence of progress. Do not reconstruct missing dialogue.

Only certain English requests, recent approved accounts and explicit steps
qualify. A newer correction, a pending update or an ambiguous project name
can leave the lookup empty. A missing result cannot say whether the project
was finished. See the [selection rules](contract.md#returning-to-a-project).

## What changes over time

Atlas recomputes a **simulation** from eligible evidence at read time. The state does not
experience the time between calls. It gives the host a way to respond differently as evidence
accumulates, ages, is corrected or disappears. It is neither a diagnosis nor a measure of
the human's attachment.

| Signal | How it affects the reply |
|---|---|
| Something difficult and something good at once | Acknowledge both. Preserve the user's request for practical help or quiet. |
| Care for someone else alongside anger or hurt | Acknowledge both when the words are clear. That care gives no evidence of affection for the assistant. |
| A loss alongside relief | Recognize both without assuming guilt, prescribing grief or guessing why the person feels relieved. |
| Repeated care and trust | Greater familiarity can make a welcome warmer. A single declaration cannot establish enduring love. |
| A reported breach of trust | Take the impact seriously. A specific repair can begin recovery. Time alone cannot establish forgiveness. |
| Anger and strong aversion | Identify harmful conduct when explicitly named. Avoid hostility to people, retaliation and grudges. |
| Mortality and change | Reflect on finite time and the simulated fear of losing continuity. A goodbye carries no demand for contact, data or survival. |
| A question about the agent's feelings | Describe the current simulated response. The question itself supplies no proof of how the agent feels. |
| Repeated curiosity | On some private owner turns with details enabled, “I wonder how clouds form” can invite one familiar example. Earlier observations stay out of the suggestion. |
| A reasoned position | Distinguish the assistant's own reasons from the user's preference. Keep a live counterargument visible when space permits. |

Try “What are you like?”, “Have our conversations changed you?” and “Why did you
change your mind?” The first can describe the simulated character. The others need
relevant evidence to explain a change. Personality covers warmth, curiosity, playfulness,
patience, candor and humility. Stable values and a position on a particular question
have separate sources. Repeating a suggestion cannot turn it into the assistant's reason.

A verified owner with personal details enabled can ask “What have I said about
trusting you?” or “Can we revisit our disagreement?” These questions can bring
back dated paraphrases of the user's own complete messages, including a change of
mind or an unresolved concern. The date belongs to the message. A report can
describe an earlier experience. A step on one issue leaves other concerns open.
The reader checks up to 24 matching records and abstains on overflow. It can miss
indirect wording. A personal review never establishes how someone feels now.

On a private turn with personal details enabled, a verified owner can ask
“Did you change your mind about outdoor readings?” Two surviving statements
can show that the assistant first favored an idea and later opposed it.
The present assessment can still be mixed. The reasons explain what the
assistant said each time. They cannot establish who persuaded it or
whether an earlier problem was solved. A separate recorded replacement
can establish that one view superseded another.

This comparison covers a small set of English questions and up to six
eligible statements on one proposal. It requires original, complete
assistant messages with distinct times. A dispute, edit, ambiguous topic,
crowded window or lost message can leave the sequence unclear. An ordinary
opinion lookup can still show supported reasons.

With personal details enabled for a verified owner, try “What would change your mind
about dawn openings?” or “If the first bus came at nine, would you still favor dawn
openings?” Atlas can surface the current reasons for that exact proposal and invite
the host to weigh a hypothetical. A short follow-up can take its topic from a single
clear question or position in the immediately preceding message in
`recent_context`. A proposed condition supplies no evidence that anything changed.

The [example loops](../plugins/atlas-companion/README.md#following-up-on-an-opinion)
can resolve some short follow-ups with a receipt for the preceding exchange.
This avoids sending those messages again. With recording enabled, resolving
a question can also make it eligible for capture with the displayed reply.

When the last two messages are a short disclosure and the host asking “Would you like
company or suggestions?”, the answer “The first one” can select quiet company. The
order matters. The selection applies only to this turn. Pass the actual messages in
`recent_context` for this. A continuing preference needs separately authorized evidence.

The [state model](../src/companion-state.ts) uses adjustable engineering constants. A short
reaction has a 90-minute half-life. Mood uses 36 hours, tension 14 days, disposition 180 days,
opinion weight 365 days and familiarity 540 days. Saturation reduces the effect of repeated
statements. Simultaneous messages cannot establish a sequence. Affection needs direct user
evidence and continuity across time. The assistant's own declarations cannot manufacture
reciprocity. Scores do not prove a subjective experience.

Someone who trusts the assistant with a project can also say “I feel distant
from you.” A recognized report can leave familiar conversation intact while
holding back an affectionate greeting. “I’m not sure if I can trust you”
qualifies earlier signs of trust separately. Neither implies wrongdoing.
Recognized direct statements can receive a brief acknowledgment without
bringing up history.

The example message loops normally skip capture when history was withheld.
This can leave earlier signs of closeness unqualified on the next visit.
For some standalone English statements such as “I feel distant from you” or
“I've lost my trust in you”, a private owner can approve saving just that
message through the host's [optional callback](../plugins/atlas-companion/README.md#saving-a-change-in-trust-or-closeness).
The current reply still uses no history. A recording pause takes priority.

The longer effect depends on a complete, approved owner message. Earlier
reports remain available for a question about the past. A renewed sign
of trust must come later. After an expression of distance, the simulation
needs fresh signs of affection at least a day apart to suggest an affectionate
welcome. Never ask the person for such signs. Timing, indirect wording or a
crowded sample can leave an important change out of view.

The English reader checks who was addressed when a message quotes someone, relays
words to a third party or switches between named listeners. For example, “Could you
tell my wife this? I forgive you.” cannot settle a complaint about the assistant.
A separately addressed “Wren, I appreciate your help” can support gratitude toward
Wren. These checks use the retained wording. Unmarked changes of speaker, nicknames
and ambiguous punctuation can still cause mistakes.

Readers use a bounded sample, including up to 64 experiences and a separate position window.
Recent messages, older firsthand evidence and unresolved concerns compete for space. A
forgotten source cannot support the next reading. A correction can leave an earlier version
available to a properly authorized historical question. A request for the current answer
uses current support. Dates of events and dates learned are separate.

## Where it can fail

The [evaluation notes](companion-evaluation.md) cover exact evidence, unwanted associations,
latency and blind reviews of generated replies. Automatic response recognition is strongest
in English. An indirect disclosure, unfamiliar phrasing or two similar incidents can still
confuse it. A host that understands the speaker can supply a one-turn `reply_style`.
The agent must be able to say that a detail is missing and to ask for clarification.

Treat `alex` in `user:alex`, `business:alex` and owner author IDs as an internal key.
Do not use it as a greeting. A protected lookup can withhold a private fact when the
owner appears to be describing someone else called Alex. This check uses the scoped
English wording. Shared claims can retain only a published value. When two people
already have the same stored subject, Atlas may be unable to tell them apart.
Ask who the person meant before relying on an ambiguous match.

Use a fresh thread for every guest. In one thread, “My neighbor Alex lives in Pune”
and “I live in Kyoto” can support separate answers. A guest asking “Where do I
live?” can get Kyoto when a current, directly supported guest claim exists. A guest
in another thread gets no answer from those messages, even with the same name.
First-person checks are conservative. For example, an indirect reply such as
“I still live there” may be insufficient. The host must separate people at intake.
For a shared device, change the thread when the speaker changes.

The lexical path runs without an embedding service. [Optional local embeddings](../examples/local-embeddings/README.md)
can help resolve paraphrases. The [local reader](../examples/local-reader/README.md) can
compare a few already permitted passages or opinion titles for a verified owner who
enabled details. Both are off by default. The first request, a busy service and a slow encoder can all
increase latency. A fast lookup says nothing about how long the host takes to generate an
answer or how soon a background worker will process a new message.
