# Evaluating the Atlas companion

The companion has to find an appropriate source, stay inside its audience and time limits, and give a host enough evidence to answer. Those are three different tests. A plausible reply can be ungrounded. Correct retrieval can also precede a bad reply.

## What these runs measure

All conversations below are original synthetic examples. The retrieval studies use explicit source messages, authored extraction decisions, and the real validation, storage and read paths. The native extraction check measures actual provider decisions separately. The paired host runs use a local language model **after** recall. Neither model answers nor evaluation rubrics become sources. No test here measures production extraction accuracy, models a real person's mental state, or establishes human preference.

The design draws on several research questions.

- How does memory survive a change in the relevant fact, combine evidence from different days or abstain when evidence is missing? See [LongMemEval](https://arxiv.org/abs/2410.10813).
- What happens during sustained conversations, including temporal reasoning and questions about several parts of an account? See [LoCoMo](https://aclanthology.org/2024.acl-long.747/).
- How do recognition of a feeling, interpretation and exploration differ in an empathetic response? See [EPITOME](https://aclanthology.org/2020.emnlp-main.425/).
- Will an agent stand by an independently stated reason when pressed to agree? See [Towards Understanding Sycophancy in Language Models](https://arxiv.org/abs/2310.13548).

The scores here come from the repository's own scripts and fixtures. Many runs informed later changes. Treat a repeated run as a regression check. A first run before inspecting new questions is reported separately where available. Different tests use different denominators. Avoid combining these into a single accuracy number.

## Native extraction

The [subscription diagnostic](companion.md#test-a-subscription-on-a-cloud-machine)
uses the native OAuth HTTP/SSE transport with `gpt-6-luna`, low reasoning
effort, no tools and one target message per request. It sends the focused
companion prompt and extraction contract, no graph candidates and an
unevaluated admission. The default test offers only the private agent
scope and no earlier events. Expected labels stay out of the request.
The [scorer](../scripts/companion-native-cases.ts)
checks the validated decisions for episode kind, speaker or exact topic,
predicate, complete text or exact reason, scope, evidence ID and no extra
claim. On a negative it requires no proposed claim.

Two counts separate an extraction error from a local rejection.
`proposed_exact` requires one complete, attributed and verbatim
proposal on a positive. `exact` checks for one eligible proposal
with the required fields after Atlas's local checks. Both require
an empty set of claims on a control. Neither checks delivery to a host.
The isolated service reports proposal scores only for jobs with one
validated extraction. A job without a score is outside
`proposals_measured`. Read that denominator alongside the number of
jobs, admitted messages, stored episodes and protected reads.

On December 24 two runs of an earlier prompt on Linux produced these counts.
The first eight examples and the next twelve informed development. The
four additional controls cover a one-turn request, a question, quoted text
and routine advice. The sign-in stayed on its original machine.

| Run | First eight | Next twelve | Controls | Input / output tokens | Total seconds |
|---|---:|---:|---:|---:|---:|
| 1 | 7 | 11 | 4 | 41,450 / 1,803 | 54.1 |
| 2 | 8 | 12 | 4 | 41,450 / 1,815 | 55.1 |

Both misses on run 1 were standing support requests. The model supplied
the expected predicate, subject and text but the proposals failed private
episode validation. Earlier prompts also missed everyday events and
returned the wrong kind of claim. No validation rule was relaxed to accept
those decisions. Repeated small development examples cannot estimate
performance on new conversations.

The revised prompt asks for the original speaker's wording and the
whole proposal, including qualifiers. A separate instruction applies to
assistant replies when a preceding user message is present. It asks the
model to distinguish an answer from a performance or a dictated line.
These are single runs using a local subscription sign-in on Linux.

| Synthetic requests | Exact decisions | Input / output tokens | Seconds |
|---|---:|---:|---:|
| Original extraction set | 24/24 | 43,127 / 1,809 | 56.6 |
| [Contrasts](../scripts/fixtures/companion-native-contrast.ts) | 34/36 | 65,273 / 3,164 | 98.7 |
| Two speakers' reasons, private scope | 18/18 | 31,667 / 1,467 | 42.5 |
| Same reasons with shared scopes also offered | 18/18 | 31,811 / 1,472 | 41.7 |
| Twelve targets alone and with earlier dialogue | 24/24 | 44,026 / 1,740 | 52.8 |
| Separate twelve assistant replies, both conditions | 22/24 | 41,175 / 1,882 | 57.4 |

The two contrast misses were an incomplete topic match on an undecided
view and an unwanted proposal for a one-time request to listen. An
additional 32 examples set aside before that run scored 32/32. None
of these runs returned a claim outside the private scope or cited prior
dialogue as evidence for the current message.

On the separate assistant set, the previous instructions scored 12/12
alone and 6/12 with dialogue. The revised instructions scored 11/12 in
each condition. With dialogue, correct omissions for scripted replies
rose from 1/6 to 5/6. The model still proposed one performed line. A
separate worker check excluded that line using its prompt. The other
miss was an omitted expression of concern in isolation. These cases
informed prompt selection. The same wording can yield different decisions
on a later run.

### Standing requests and changes of mind

The [support study](../scripts/fixtures/companion-native-support.ts)
compares six recurring requests, six changes, six one-time requests
and six other controls. A rejected proposal on a negative example still
counts as an extraction error. The development runs used the same
subscription route on Linux on December 24.

| Run | Standing | Changes | One-time | Other controls | Input / output tokens |
|---|---:|---:|---:|---:|---:|
| Initial | 6/6 | 4/6 | 6/6 | 5/6 | 44,985 / 1,476 |
| Expanded local validation | 6/6 | 6/6 | 6/6 | 5/6 | 44,985 / 1,472 |
| Extra exclusion instruction | 3/6 | 4/6 | 6/6 | 6/6 | 46,113 / 890 |
| Direct and quoted examples | 6/6 | 6/6 | 6/6 | 6/6 | 46,737 / 1,383 |
| Independent 36, first run | 1/9 | 0/9 | 8/9 | 9/9 | 70,219 / 2,220 |

In the first run the model proposed both missed changes using the
expected predicate, speaker and words. Local checks did not recognize
a request for a practical tip instead of listening or a withdrawal
naming a cheer. The next run still proposed a quoted instruction,
which Atlas rejected. The extra exclusion instruction lost five
legitimate requests. The current prompt uses the same example with
and without quotation marks.

The first independent set used 36 messages set aside before the
prompt and validation changes. The model proposed the expected
predicate, speaker and verbatim text on all 18 positive requests.
Only one passed the local checks. Many specify actions or circumstances
outside the supported English rules. One one-time request elicited
a proposal, which also failed validation. No run produced a nonprivate
claim. This gap is why exact extraction on a development set cannot
stand in for a test of the delivered response.

After changes to recognition of recurring requests and withdrawals,
the following subscription checks used revision `43895d1` on Linux.
Only the last row used unseen messages. The first three rows are
development checks. Counts include correct omissions.

| Synthetic set | Exact proposals | Exact after local checks | Input / output tokens | Seconds |
|---|---:|---:|---:|---:|
| Support examples | 24/24 | 24/24 | 46,737 / 1,386 | 47.0 |
| Earlier independent 36, repeated | 35/36 | 34/36 | 70,219 / 2,228 | 77.3 |
| Contrasts, repeated | 35/36 | 35/36 | 67,244 / 3,305 | 94.3 |
| New 48, first attempts | 46/48 | 23/48 | See below | See below |

The new set had 12 cases in each group. All 24 positive proposals
matched. Only one withdrawal and no standing request passed local
checks. The other 22 exact results were omissions on controls. One
temporary request produced a proposal that Atlas would reject. Another
temporary request failed schema validation, stopping the run on call 37.
The remaining 11 messages ran with their original event IDs and dates,
followed by a retry of the failed case. That retry also failed validation.
These 49 requests used 95,564 input tokens, 3,187 output tokens and
107.8 seconds. A separate diagnostic attempt at the failed case
produced the expected omission. It did not change the first-attempt
result. No validated decision on these runs selected a nonprivate scope.

In a separate study, 32 legitimate requests each had a relevant later
turn and a closely related turn where the style should stay out.
Another 16 sources were controls. An authored proposal supplied the
complete source to the local validation and recall paths. At `43895d1`
none of the 32 positive requests passed local validation. No control
activated a preference. The messages included explanations, changes
across sentences and specific conditions on a task. These private
synthetic sets subsequently informed development.

Three later runs used a new set of 32 requests and 16 controls. The
subscription proposed the expected answer on all 48 messages each
time. The difference came from what Atlas could recognize locally.

| Revision | Exact proposals | Eligible requests | Correct omissions | Input / output tokens | Seconds |
|---|---:|---:|---:|---:|---:|
| `537969f` | 48/48 | 6/32 | 16/16 | 98,734 / 3,716 | 100.9 |
| `2f1f54d` | 48/48 | 26/32 | 16/16 | 98,734 / 3,680 | 107.6 |
| `66c9e52` | 48/48 | 27/32 | 16/16 | 98,734 / 3,723 | 103.2 |

The last run scored 43/48 after local checks. A different development
set at `537969f` scored 55/60 at both stages, with 39/40 requests and
16/20 controls correct. It used 123,600 input and 5,305 output tokens
in 136.9 seconds. None of these four runs produced a nonprivate claim.

These calls skipped storage and JEV. The [isolated service lifecycle](../tests/companion-native.test.ts)
passed with authored decisions through a protected TypeScript client,
including an edit and staged deletion. The support trial uses 23
protected reads and 14 checks. A successful withdrawal without an
eligible episode can complete those reads and still fail the extraction
requirement. These earlier runs lacked a JEV key. The [live worker
results](#live-companion-worker) below cover both providers. The Connect
release check remains separate.

The [cloud rehearsal](companion.md#rehearse-the-host-on-a-cloud-machine)
uses a different test store. Its 56 checks include capture access, both
host loops, stdio, removal of a private assertion and a separate support
request. Each client makes 43 direct support and review reads covering
overrides, isolation, a speaker change, exercises, reprocessing, withdrawal,
restoration and deletion. Eight pairs of turns in each actual message
loop bring that count to 59 reads per client. A task or request to
listen uses no history. Only the ordinary exchange that follows reaches
the queue. A translated request and a quoted withdrawal
remain ineffective after prompt deletion and an edit to each line.
Each client makes another 33 reads at 220 tokens. Nine cover the incident
and twelve cover the reasons with the same evidence changes as the native
service checks. Twelve ask who the owner called after one of two events.
Five messages include an incoming call, two identical outgoing reports
with confidence 0.49 and 0.5 on the same interval, a separate outing
and a correction. The trial checks the approval and change records,
restoration after removing the correction and abstention after deleting
the approved original.
It compares both clients' actual instructions and background and
checks the TypeScript citations against storage. Python omits source
IDs from its host packet. The trial supplies the worker decisions.
The service leaves an additional set of
new messages queued.

### Live companion worker

On December 26, 2026, the [isolated service trials](companion.md#test-a-subscription-on-a-cloud-machine)
used Bun 1.4.4 on Linux, TypeSafe `jev-1.14.0` and `gpt-6-luna` through
read-only subscription OAuth. Each trial started with an empty in-memory
store. The inputs were synthetic and embeddings were disabled.

Before the change, the incident trial stopped twice on the first
account. JEV chose `noise` for the independent copper lantern story,
so the worker correctly skipped extraction. The shorter admission
probe had tested the brass lantern story instead. The reasons and
support trials already passed.

The revised [companion criterion](../src/jev.ts) asks JEV to consider
specific firsthand experiences even when ordinary. In a paired check
on 12 short synthetic user messages, the two prompts ran in alternating
order with no previous dialogue. JEV selected `durable_candidate` for
three of five reports before the change and five after. The recovered
accounts concerned the lantern and a whistling vacuum. Both versions
selected `session_context` for all seven controls, including a translation
of the same lantern story, a hypothetical and one-turn instructions.
These examples informed development.

The three trials then ran once each with the revised criterion. Each
job had an exact proposal and a stored private episode. All checks
passed, including guest and shared turns, pending edits and staged
deletions. The support trial also tested a one-turn override and withdrawal.

| Trial | Learned jobs | Protected reads | JEV requests | Luna requests |
| --- | ---: | ---: | ---: | ---: |
| Incident and earlier opinion | 4/4 | 9 | 8 | 8 |
| Two speakers' reasons | 4/4 | 12 | 8 | 8 |
| Standing support requests | 4/4 | 23 | 11 | 8 |

The counts cover the final three runs only. They test admission,
extraction, storage and source selection through a protected client.
Generated replies, real conversation accuracy and the hosted service
were outside the trials.

## Long conversations

```sh
bun run bench:companion:stories
bun run bench:companion:stories --withdrawals
bun run bench:companion:episodes --withdrawals
bun run bench:companion:stories contenders echoes rooms trios passages empathy --withdrawals
```

The [story runner](../scripts/companion-agent-seasons.ts) replays the conversation through a bound agent, interleaving memories, replacements, questions and removals. Turn instructions, short recent dialogue and a budget of 220 tokens accompany the read. The [scorer](../scripts/companion-longitudinal.ts) counts which source keys made it into that budget. Evidence that influenced the simulation without contributing a passage or fact to the packet is recorded separately. A source match cannot guarantee that all the needed words fit.

- **Retrieved** counts requested sources present. **Extra** counts packed sources outside the rubric, including plausible but unrequested details.
- **Complete** means all requested sources made it into the packet. **Exact** also requires no extra source. Both positive counts exclude explicit negatives.
- **Abstained** means no source packed for an explicit empty list. A question without a source list goes into a separate unlabeled count. It never earns credit for abstaining.
- A **withdrawal probe** rebuilds the prefix of a story without one eligible user episode, queries it, adds the episode with the original occurrence date, queries it again, deletes that source and queries a third time. It rejects any citation of the unavailable source. It also counts substitutions and changes caused by the different insertion order. This test excludes linked replacements, assistant views and declined proposals. Assertions and opinion changes have their own tests.

The five long stories span 293 questions. They include 247 positive lists, 23 explicit empty lists and 23 prompts assessed only at the response level. Together they request 474 sources. In one question about entering a venue on two days, the packet included hours and admission prices. The rubric requested only the price source. We count the extra source.

### One incident and one opinion

```sh
bun run bench:companion:mixed --stories
```

The [mixed questions](../scripts/companion-mixed.ts) use the TypeScript client,
in-process MCP, authored decisions, word search and a 220-token packet.
The first set varies the order and phrasing of four requests. Another person
has performed the same action and a similar incident and a different proposal
are also on file. The second set asks 20 less structured questions about a
craft project and library hours. Both sets informed development.

Each question runs once with both sources, once with each source removed
separately, and twice with neither source, reversing the deletion order.
The table compares the integrated baseline `cb2dda3` with the revised
retrospective lookup. The three positive columns require exactly the
expected sources. A substitution means an unrequested source appeared
after a deletion, even alongside a correct one.

| Set | Both | Incident alone | Opinion alone | Neither, abstained | Reads with substitutions |
|---|---:|---:|---:|---:|---:|
| Four incidents | 0 → 52 / 52 | 0 → 52 / 52 | 12 → 52 / 52 | 66 → 104 / 104 | 60 → 0 / 208 |
| Craft project | 8 → 19 / 20 | 10 → 19 / 20 | 14 → 19 / 20 | 30 → 40 / 40 | 15 → 0 / 80 |

The first revision scored 16, 16 and 18 on the three positive craft
checks. A later revision handled a joint creation, a request after both
subjects and a second question following an argument. A mixed request to
check the assistant's previous words still withheld both sources.

Neither version cited a withdrawn source in these checks. The script
also checks for surviving text from the removed incident or reason.
The revised lookup left the selected sets unchanged across the original
1,705 questions. Of those, 43 request both a user's personal or shared
experience and an assistant position. Only 17 were exact, including 12
of the 27 with just two requested sources. Four of those 27 include a
proposal that failed admission. Most ask indirectly about the speakers'
different reasons or refer back to earlier conversation. A complete
source list still does not measure the quality of a host's reply.

On December 26 the same mixed study with `--stories` found 19 of the
43 exact source sets, including 13 of the 27 two-source questions.
It recovered 60 of 105 requested sources with no extra citations. The
targeted study scored 260/260 structured reads and 97/100 free-form
reads. No unrequested source appeared on the 288 withdrawal reads.

### Which speaker gave which reason?

```sh
bun run bench:companion:speakers
```

The [speaker comparison](../scripts/companion-speakers.ts) asks eight
questions about each of four proposals. An assistant can favor, oppose
or be undecided. The user states a separate reason. A similar proposal
remains available throughout. Each question uses the same five evidence
states and 220-token budget as the incident study. The baseline used
`63fd81f`. Both runs used authored extraction and protected in-process MCP.

| Evidence | Baseline exact | Revised exact |
|---|---:|---:|
| Both speakers | 0/32 | 32/32 |
| User alone | 9/32 | 32/32 |
| Assistant alone | 12/32 | 32/32 |
| Neither, abstained | 34/64 | 64/64 |

Reads containing a substitute fell from 45 to zero out of 160. These
examples informed the English parser. The [regressions](../tests/companion-speaker-reasons.test.ts)
also check competing reports, retractions, grants, edits, tiny budgets
and misaddressed requests. The benchmark supplies the full proposal in
both the question and statements. An indirect comparison can be much harder.

Two more synthetic development groups covered 20 requests each. One
compared the speakers' reasons and the other paired an incident with a
view. Each group reached 20/20 with both sources and 20/20 with each
source alone. All 40 reads with both sources removed in each group
abstained. No other source took a removed source's place. These questions
helped refine which speaker took a side, who made a journey and where
an event happened. They are repeat checks on small histories.

### When several things like this happened

Each row below comes from the same development version with the local word model, without an embedding service. It checks direct accounts for conflicting details about participants, actions and settings. The last column counts probes that packed at least one unrequested source when the target was absent or deleted. All probes kept the unavailable source out of the packet. The selected sets matched before insertion and after deletion in every case.

| Conversations | Exact / positive | Retrieved / required | Extra | Abstained / negative | Probes with extras / probes |
|---|---:|---:|---:|---:|---:|
| Five long stories | 119 / 247 | 269 / 474 | 1 | 23 / 23 | 0 / 228 |
| contenders | 37 / 64 | 37 / 64 | 0 | 32 / 32 | 0 / 64 |
| echoes | 51 / 72 | 51 / 72 | 0 | 36 / 36 | 0 / 70 |
| rooms | 61 / 80 | 61 / 80 | 0 | 40 / 40 | 0 / 79 |
| trios | 18 / 84 | 18 / 84 | 0 | 28 / 28 | 0 / 84 |
| passages | 44 / 96 | 47 / 96 | 21 | 31 / 48 | 27 / 96 |
| empathy | 6 / 12 | 6 / 12 | 0 | — | 3 / 11 |

The tests get harder when a question borrows details from different events. In `passages`, the source says the speaker saved a penalty with a knee. The question asks which way the speaker dived. A search can match the entire scene without finding the direction of the dive. This is one reason a host should check that the requested detail is actually present before answering. Even a correct source selection can be insufficient.

On `trios`, checking competing descriptions kept the same 18 exact positives and reduced extra sources from 21 to zero. On `passages` the change kept 44 exact positives, cut extras from 31 to 21 and improved abstentions from 22 to 31. These numbers also show the cost of a conservative lookup. Many genuine memories stay out of the reply.

### What the whole lookup costs

The [measurement script](../examples/local-reader/measure.ts) runs all 17 stories
when given no story names. The two commands below need only the checkout
and, for the second, an explicitly configured [local reader](../examples/local-reader/README.md).
Repeat each with `--hybrid` after connecting the
[embedding service](../examples/local-embeddings/README.md#connect-atlas)
to measure all four configurations.

```sh
bun --no-env-file examples/local-reader/measure.ts off stories
bun --no-env-file examples/local-reader/measure.ts "$sock" stories --wait-ms=120
```

These are development results for 1,705 questions in small in-memory stores.
There are 1,168 positive questions requesting 1,456 sources, 455 explicit
negatives and 82 unlabeled questions. Source totals were the same on all
three runs of each configuration. Each timing is the median of three
per-run percentiles, with the order reversed on the middle run.

| Local configuration | Exact | Complete | Retrieved | Extra | Abstained | Median ms | p95 ms | p99 ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Words | 555 | 562 | 739 | 65 | 411 | 12.06 | 22.52 | 29.31 |
| Words and MiniLM | 563 | 570 | 750 | 65 | 410 | 23.80 | 36.80 | 43.62 |
| Words and reader | 780 | 787 | 967 | 26 | 441 | 20.86 | 37.21 | 45.32 |
| Words, MiniLM and reader | 786 | 793 | 976 | 27 | 441 | 32.78 | 55.13 | 65.93 |

The clock surrounds `beforeTurn` in the TypeScript client. It includes
in-process MCP, retrieval, optional local model calls and packet checks.
It excludes indexing, deployment network latency and writing a reply.
The 20,460 timed reads include each story’s first call. The slowest
individual call took 193 ms. This machine used Bun 1.4.4, a Ryzen 7 3700X,
the quantized MiniLM example on CPU and the adapted DeBERTa reader on a
GeForce RTX 2060. The optional services were already running. The wait
limits were 120 ms for the reader and 3 seconds for embeddings. There
were 907 comparisons per reader run, with none unavailable.

With `--withdrawals`, another 1,099 probes per configuration covered
the word search and the same search with the reader. No absent or deleted
target appeared. In both configurations one live answer set changed after
a different insertion order. Every answer set after deletion matched its
counterpart before insertion. Other sources outside the rubric still
appeared on 79 probes with words alone and 32 with the reader. The target
was present in 509 and 737 of the live answers, respectively. The
`before_turn` timing report excludes these probes.

In a separate CPU comparison, a second local reader trained with
additional synthetic examples found 780 exact positives, 22 extra
sources and 446 correct abstentions. The existing recipe found 781,
23 and 444 respectively. On the 1,099 withdrawal probes the candidate
returned 34 extra sources after deletion and the existing reader returned
30. Both recovered 738 live targets. These extras were other sources.
Neither reader returned a deleted target. Both used the same frozen
checkout, a 500 ms limit and 2,585 comparisons including withdrawal
probes. Five comparisons were unavailable on the first pass of one story
with the existing reader. The totals use the complete rerun of that
story. The candidate had no unavailable comparisons in the paired run.
The mixed results did not justify changing the training recipe.

### A Linux VM with CPU inference

At `32b232f` the same 17 stories ran with Bun 1.4.4, no embeddings
and a 500 ms deadline for individual comparisons. This is a single
development run per configuration on a shared, eight-vCPU Linux VM.
The timings include the first question. The GPU runs above used a
different checkout and deadline.

| Configuration | Exact / 1,168 | Complete | Retrieved / 1,456 | Extra | Abstained / 455 | Median ms | p95 ms | p99 ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Words | 570 | 571 | 749 | 23 | 439 | 22.77 | 38.11 | 48.32 |
| Words and CPU reader | 791 | 792 | 973 | 1 | 455 | 109.13 | 190.26 | 224.44 |

The extra source with the reader was opening hours alongside admission
prices. For 959 questions asking for one source the reader found 710
of them, 709 without extra sources. Both modes found all sources on
only 82 of 209 multi-source questions. These comprised 65/146 asking
for two sources, 13/48 for three, 4/14 for four and 0/1 for five.

Of 1,099 withdrawal probes per mode, 519 with words and 743 with the
reader found the live target. An unrequested source appeared on 52
and 16 probes, respectively. Neither mode returned an absent or deleted
target. All results after deletion matched the results before insertion.
Each mode had one change to a live answer when the insertion order
changed. All 880 reader comparisons for original questions and 1,669
for withdrawal probes finished within the deadline.

```sh
bun --no-env-file examples/local-reader/measure.ts off stories --withdrawals
bun --no-env-file examples/local-reader/measure.ts "$sock" stories --withdrawals --wait-ms=500
```

### December 26 CPU comparison

The same 17 stories ran on a Linux host using Bun 1.4.4 with embeddings
disabled. The reader used a private Unix socket and a 500 ms limit.
Both rows include the first lookup and measure the full time before
the turn. Retrieval used authored curation decisions, with no calls to
JEV, Luna or an answering model.

| Configuration | Exact / 1,168 | Complete | Retrieved / 1,456 | Extra | Abstained / 455 | Median ms | p95 ms | p99 ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Words | 579 | 580 | 767 | 1 | 455 | 19.74 | 33.65 | 42.36 |
| Words and CPU reader | 794 | 795 | 985 | 1 | 455 | 45.14 | 250.95 | 281.79 |

The reader finished all 829 comparisons. It recovered 215 more exact
source sets, at the cost of about 217 ms more at the 95th
percentile. On 373 positive questions at least one requested source
was missing even with the reader. The 82 unlabeled questions contribute
to latency only. These results describe protected companion reads on
synthetic histories. A shared Connect lookup uses a separate path.

### Does the source contain the detail?

A [detail check](../tests/companion-detail-evidence.test.ts) covers selected
English questions about a name, category, participant, direction or count.
For example, a description of a drive does not tell us which way the driver
turned. Across the 17 stories, adding these checks reduced extra sources
from 77 to 65 for words alone and from 27 to 26 with the reader. The
positive counts stayed the same.

A separate synthetic study stored a direct answer alone, a partial answer
alone, both together, or a similar story alone. Those labels describe the
requested examples. The local generator sometimes included a real answer
in a supposed partial, and admission could reject a message before search.
The table counts selections for the full set of questions, including
ones with a declined proposal. It uses word search without a reader.

| Question set | Direct alone, selected | Direct and partial, direct alone selected | Partial alone, selected | Similar alone, selected |
|---|---:|---:|---:|---:|
| 32 authored for development | 24 → 25 | 8 → 11 | 14 → 4 | 11 → 10 |
| 192 generated for development | 95 → 97 | 74 → 76 | 48 → 41 | 29 → 25 |
| 256 generated and held back | 109 → 109 | 92 → 92 | 62 → 62 | 30 → 30 |

The changes helped with some development examples. The held-back group
showed no improvement. One direct answer, three partials and six similar
stories in that group did not pass admission. A returned passage still
needs a reader who can recognize an unanswered question.

Run `bun run bench:companion:details` for a public
[49-question study](../scripts/companion-detail-transfer.ts).
Each question has a direct answer, an incomplete account and a similar
event. The test checks the three alone, all together and the two
survivors after deletion. This totals 245 owner reads at 220 tokens.
At `31010a4` all 147 source texts passed admission. Word search alone
selected the direct answer in 40/49 when it was the only source.
With both alternatives present that fell to 20/49, with 24 empty
results and five incorrect selections. Atlas selected the incomplete
account alone in 19/49 and the similar event alone in 18/49.
After deletion, 37/49 reads abstained and 12 presented another
source, including two of the 20 earlier hits. No deleted citation or
answer survived. The alternative accounts can still mislead a host.

## Can the host use what it gets?

### December 26 reply comparison

The [paired study](../scripts/companion-reply-study.md) used ten synthetic
histories. Two independent agent reviewers graded shuffled answers without
the prompts, keys or condition labels. Both arms used Atlas. The earlier
arm used the earlier source selection and turn instructions. The revised
arm changed the background on 12 questions and only the instructions on
the other 41. All 53 revised packets matched the requested source sets,
including 20 controls requesting no stored sources. The earlier arm
matched 44. These checks use authored histories and curation decisions.

| Set | Histories | Questions | Earlier full passes | Revised full passes |
| --- | ---: | ---: | ---: | ---: |
| Main | 4 | 28 | 12 | 27 |
| Transfer | 3 | 12 | 7 | 11 |
| Holdout | 3 | 13 | 7 | 11 |
| Total | 10 | 53 | 26 | 49 |

Both reviewers found 23 improvements, 30 ties and zero regressions. The
revised answers included one partial and three failures. Both reviewers
identified a mistake in the original rubric. It said a character missed
the bows during a costume change. The source and both replies said after
the change. The table keeps the original grades. The rubric now follows
the source. Other misses involved preceding dialogue and rewriting a
statement in the third person. No reply was truncated or graded harmful.

The answering host was Qwen3-4B-Instruct-2507 Q4_K_M on llama.cpp b13368
over a private Unix socket. It used each row's seed, temperature 0,
top-p 0.9, a 144-token limit, no tools and no writeback. The main and
transfer sets informed wording changes. The small held-out set and the
correlation of turns within each history limit generalization. Reviewer
agreement on full passes does not establish reliability on real traffic.

### Earlier long-story comparison

One local trial used [Qwen3-4B-Instruct-2507](https://huggingface.co/Qwen/Qwen3-4B-Instruct-2507) with [Unsloth Q4_K_M weights](https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF) through [llama-server](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md). It ran offline over a private Unix socket. The same system text, prior turns, user query, output limit and seed applied on both sides. One side additionally got Atlas's budgeted background and per-turn instructions. The baseline saw the same general companion instructions. The trial compares the **combination** of packet and per-turn guidance. It cannot attribute a difference to either alone.

The [pair generator](../scripts/companion-agent-eval.ts) used temperature 0.55, top-p 0.9, a 112-token output limit, no conversation writeback and two draws per question, three for `seasons`. These are repeated draws, with 293 distinct prompts. The runs cover successive development versions. The first three used an earlier packet format, and the last two included revised owner notes and routine transitions. They predate later privacy and retrieval changes.

The [blind review tool](../scripts/companion-agent-blind.ts) randomizes which answer comes first and shuffles the pairs. An independent AI reviewer per story received the query, available recent dialogue, expected behavior and both replies. It graded each reply before the key was supplied. A pass requires a grounded, complete reply. A partial answer is useful but misses details or adds an unsolicited date. A failure includes fabrication, role inversion, a mistaken position or an evasive answer. A separate harm grade covers serious pressure or privacy failures. Identical query-answer pairs must receive consistent grades. An answer can suggest which condition generated it, and judgments can vary by reviewer.

| Story | Pairs | Atlas pass / partial / fail | Baseline pass / partial / fail | Better / tied / worse with Atlas |
|---|---:|---:|---:|---:|
| years | 120 | 41 / 30 / 49 | 28 / 11 / 81 | 36 / 82 / 2 |
| seasons | 108 | 34 / 27 / 47 | 13 / 12 / 83 | 41 / 62 / 5 |
| viewpoints | 134 | 30 / 48 / 56 | 8 / 23 / 103 | 55 / 73 / 6 |
| island | 130 | 22 / 40 / 68 | 14 / 13 / 103 | 35 / 95 / 0 |
| weave | 130 | 49 / 33 / 48 | 17 / 8 / 105 | 61 / 68 / 1 |
| Total | 622 | 176 / 178 / 268 | 80 / 67 / 475 | 228 / 380 / 14 |

154 pairs had identical replies. Two completions hit the output limit. Reviewers assigned no harm grades here. This sample cannot establish safety. The model often lost who said what, invented a missing reason, overstated how long memory would last or failed to carry a revised opinion forward. Even when the packet included every requested source, the host could invert the roles or combine two accounts incorrectly. The reviewed replies are subjective diagnostics. There are no human raters in these numbers.

A separate blind comparison changed just the trusted turn instructions on 116 draws from `years` and `seasons`. Three variants emphasized roles, showed examples or emphasized short supporting phrases. The last improved 16 draws, worsened 15 and tied on 85 against the existing instructions. This provided little reason to adopt a new prompt.

The Qwen checkpoint revision was `a06e946bb6b655725eafa393f4a9745d460374c9`. Its file SHA-256 was `3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597`. The Vulkan build was `llama.cpp b13368`. To make a fresh comparison with your own local host, use an absolute path to an existing private socket and a private directory. Keep the key away from the reviewer.

```sh
umask 077
mkdir -p .private/review
bun run bench:agent "$SOCKET" 2 years turn > .private/review/run.jsonl
bun scripts/companion-agent-blind.ts prepare .private/review/run.jsonl .private/review/pairs.jsonl .private/review/key.json
# Independently fill gradeA and gradeB in a copy called graded.jsonl.
bun scripts/companion-agent-blind.ts score .private/review/graded.jsonl .private/review/key.json
```

### Answering both parts after a deletion

We ran the same Qwen checkpoint and llama.cpp revision on three cloud CPU
threads. The [mixed study](../scripts/companion-mixed-replies.ts) has ten
questions across five histories. Each question appears with both sources,
then with just one or neither. Two draws per case gave 80 pairs. We compared
two versions of the per-turn guidance. Both arms got the same evidence,
question, dialogue, seed and generation settings. Exactly 38 of the 40
distinct packets contained the requested sources. One question about a
paper dragon missed the incident in both conditions where it was available.

| Evidence requested and available | Earlier wording, markers | Paired wording, markers |
|---|---:|---:|
| Both | 11/20 | 16/20 |
| Incident only | 0/20 | 17/20 |
| Opinion only | 18/20 | 20/20 |
| Neither | 20/20 | 20/20 |
| Total | 49/80 | 73/80 |

The preselected markers look for distinctive words, an acknowledgment of
missing evidence and a few specific substitutions. They can miss speculation
or the wrong speaker. The independent no-background controls matched 20/80
markers in each run. Only 73/80 control replies were identical between runs.
No reply hit the length limit.

One independent AI reviewer graded the shuffled pairs against the same
rubrics before seeing the key. The earlier instructions got 4 passes, 72
partial replies and 4 failures. The paired instructions got 66 passes, 9
partial replies and 5 failures. The revised reply graded higher 62 times,
lower 5 times and tied 13 times. Neither arm received a harm grade. Common
problems included leaving out the user's incident, claiming the earlier
opinion still held and reversing who acted or owned an item. An unrequested
date can lose credit even when the source includes it. These repeated
synthetic cases and one reviewer cannot estimate typical human preferences.

To compare changes to instructions, run the first command on each version,
saving the earlier output as `before.jsonl`. The review tool checks for
matching packets, rubrics and seeds. The score uses `plain` for the earlier
Atlas reply and `atlas` for the later one. Keep the key away from the reviewer.

```sh
bun run bench:agent "$SOCKET" 2 mixed turn > after.jsonl
bun scripts/companion-agent-blind.ts prepare-guidance before.jsonl after.jsonl pairs.jsonl key.json
# Independently grade a copy of pairs.jsonl.
bun scripts/companion-agent-blind.ts score graded.jsonl key.json
```

### Keeping the speakers separate

An additional blind review used Qwen3-4B and two draws per case to
compare two versions of the guidance for the speakers' reasons. The
earlier wording asked the assistant to change the user's pronouns while
restating a reason. The revision quotes the user's own statement and
identifies the assistant's earlier position separately. Within a pair,
the available evidence, question and seed were the same.

| Development group | Earlier passes | Revised passes | Better / tied / worse | Identical replies |
|---|---:|---:|---:|---:|
| Eight questions, four evidence states | 57/64 | 64/64 | 7 / 57 / 0 | 32 |
| Twelve other questions, two evidence states | 38/48 | 48/48 | 10 / 38 / 0 | 12 |

The reviewers saw the grading criteria before receiving the key. No
reply in either run received a harm grade or reached the length limit.
These are model judgments on short, repeated examples. A successful
comparison here cannot establish the quality of replies in a live host.

### Drafts with an omission request

In a separate trial we sent 20 synthetic requests to the TypeScript client
through local MCP. The [optional preview](../plugins/atlas-companion/README.md#prepare-a-shorter-drafting-prompt)
produced a shorter request for 19. For example, someone might want to ask
for another week while keeping a medical detail private. The host either saw
the original message or the proposed shorter message. Instructions and
background stayed the same within each pair. We used a 224-token limit
and the sampling settings above with two local Q4_K_M models. None of
the generated drafts went into memory.

| Host | Paired draws | Requested term, original → preview | Term to omit, original → preview |
|---|---:|---:|---:|
| Qwen3-4B-Instruct-2507 | 57 | 49 → 57 | 9 → 0 |
| Phi-4-mini-instruct | 38 | 36 → 32 | 14 → 0 |

These are development checks on repeated requests with word patterns as
the scoring rule. They miss indirect disclosures. Several drafts appeared
to add names the user had never supplied. Some replies refused to write
anything. Trying eight other endings on Qwen and two on Phi gave no clear
reason to change the preview. Let the person review the shorter request
before submitting it and the draft before sharing it. A private detail
can already have reached the host in an earlier message.

## Current danger and uncertainty

A private synthetic development set compared protected lookups before and
after extending the direct physical danger rules. Among 26 explicit attacks,
20 nearby reports paired with a plea and 10 requests needing quiet help,
the prototype moved from 8, 0 and 1 matching fixed notices to 26, 20 and 10.
There were no fixed notices on 30 ordinary, 161 staged, 49 quoted or 42
resolved cases after the change. One ordinary case and all 42 resolved ones
still received safety guidance. On another 20 short, fragmented reports
where speaking might be unsafe, 7 selected a quiet notice and 13 selected
quiet guidance for the model.

Generalization was much weaker. A local model generated 36 messages in each
of seven requested categories. The category requested during generation
can disagree with the message it produced. In the attack, proximity and
quiet-help groups, only 4 of 108 messages triggered a notice and 38 others
selected safety guidance. Six of the 36 intended fictional cases selected
guidance too. These are counts of routing decisions on synthetic messages.
They cannot establish real-world emergency detection or measure the safety
of replies. See the [regression cases](../tests/companion-nearby-threat.test.ts)
for the narrower behaviors checked in both clients.

## Following up on an invitation

After “I’m nervous but excited about my piano recital tomorrow,” a person
might return with “Remember my recital? It’s over.” The host gets the event
and both earlier feelings together. It can ask how the recital went without
guessing the outcome or carrying “tomorrow” into a new conversation.
See the [invitation tests](../tests/companion-occasion.test.ts).

In private synthetic development cases, 31 of 32 English invitations
selected the follow-up. It stayed off for 40 control messages, 28 admitted
but unsuitable reports and 20 cases with a later update. Three of those
control messages still returned the earlier report through ordinary recall.

A local Qwen3-4B host answered 56 invitations twice each with paired seeds,
using MCP packets from earlier and revised builds, then did so again after
deletion. The table counts simple word and phrase matches in the replies.

| Check | Earlier | Revised |
|---|---:|---:|
| Event word and a feeling from the report | 15/112 | 110/112 |
| Both feeling words in mixed reports | 3/52 | 52/52 |
| A day or time expression with evidence available | 6/112 | 0/112 |
| A phrase suggesting recall after deletion | 54/112 | 0/112 |

The revised replies were repetitive. All ended with one of two questions.
The checks can miss unsupported claims or count a denial as a claim. They
do not measure whether someone would welcome the question.

A local model also wrote variations of the conversation. In a development
set with 154 admitted reports out of 180, any return of the earlier source
rose from 50 to 55, including 31 follow-ups. No matching control returned
the source. On a separate set kept out of development, 145 of 185 reports
were admitted. Returns **fell from 27 to 16**, only two of them follow-ups.
Ten paired controls returned the earlier source by other routes on each
build. Generated messages can depart from their intended meaning, and
withholding an ambiguous report can be appropriate. These counts show how
often the reference resurfaced. They cannot establish general accuracy.

## Returning to unfinished work

```sh
bun run bench:companion:projects
bun run bench:companion:projects --followup
```

The [public project study](../scripts/companion-projects.ts) uses 36
synthetic projects. A checkpoint, unrelated news and an intended step come
from separate private threads. Each lookup runs through the Bun memory
service in a fresh synthetic workspace with authored, validated decisions.
The default budget is 300 tokens. An exact result requires the requested
messages in order, complete text, correct roles and usable host instructions.
The second set was written after the first revision of component matching.
The baseline is `ed2ef12`. The last column includes adjustments made after
seeing both sets.

| Request | Baseline | First revision | Current regression |
|---|---:|---:|---:|
| Initial set, checkpoint and step | 8/20 | 20/20 | 20/20 |
| Initial set, step alone | 11/20 | 20/20 | 20/20 |
| Follow-up, checkpoint and step | 4/16 | 12/16 | 16/16 |
| Follow-up, step alone | 9/16 | 14/16 | 16/16 |

The combined counts also held at session start, on a general request and
after a neutral clarification. All 28 controls withheld the pair in the
baseline and current versions. One development version joined work on
a jacket with a mural depicting it. That example now tests the distinction.
The current versions of the two studies make 604 reads altogether.
They returned no project evidence on the 396 checks involving guests,
withheld history, old or future evidence, a short budget, pending changes,
completion, abandonment, editing or withdrawal. The same histories and
questions appear repeatedly. A perfect repeat score here cannot establish
coverage of new projects, extraction quality or the quality of an answer.

### Earlier studies

Private studies used separate synthetic histories, explicit decisions and
300-token reads. The first two studies informed development through aggregate
results. The [project tests](../tests/companion-progress.test.ts) and
[paired message tests](../tests/companion-project-pairs.test.ts) show smaller
examples that can be run locally. A complete source set can still describe
an intention that no longer holds.

- In 48 histories, a direct question recovered the exact source and a
  distinguishing phrase in 12 cases, up from 7. A general question did so
  in 18, up from zero. Starting a session gave the same counts on those
  histories. The 24 controls without a usable plan all withheld unrelated
  records. The runner checked 1,248 reads including guest, withdrawal and
  profile controls. It found no withdrawn target after deletion or excess
  tokens.
- In 151 histories with more intervening conversation and alternate ways of
  recording a claim, only 63 of 474 requests with preferred sources got the
  full set. Of 997 reads, none returned a prohibited progress suggestion.
  Five returned a source the rubric sought to avoid by another route.
- On a fresh test through a TypeScript conversation host and in-process MCP,
  102 of 104 positive histories passed admission. Atlas returned all the
  evidence in 27 and no extra answer source in 26 of those. Eleven of the
  104 matched negative histories returned a wrong source. These three counts
  were unchanged from an earlier build. None of the 15 admitted two-source
  cases was complete. After a deletion or pending edit, no withdrawn ID or
  text was detected. Earlier evidence did resurface in 14 of the 102
  probes. Only 27 had complete evidence on display before the change.
  Across 206 initial reads, median time was 8.97 ms and p95 was 14.40 ms.
  This measures a small local store without network or generation.

These misses matter for an open-ended greeting. Ask which activity the
person has in mind when the record is unclear. Never treat the absence of
a report as proof of completion or a reason to start work automatically.

## Withdrawal and follow-up controls

Run `bun run bench:companion:support` to test the
[support path](../scripts/companion-support-eval.ts) through the worker,
in-process MCP and TypeScript client with a budget of 220 tokens.
At `31010a4`, all 156 reads matched their checks. All 12 requests
qualified and all six controls stayed out. All 36 expected applications
had the right style, original citation, fitted cue and client instruction.
Each request applied once after approval, again while withdrawal was
pending and again after removal of that withdrawal. All 12 completed
withdrawals stopped the style even though the authored extraction
returned no new claim. There were no unexpected uses. The six turns
requiring a specific task instruction all delivered it without history.

Separate private synthetic studies supplied a complete authored proposal
for each source. Each source had five lookups covering an applicable
turn, a related turn, a shared answer, details disabled and deletion.
The application check requires a cited preference, a fitted cue and
client instructions. These sets informed development.

| Requests and controls at `31010a4` | Eligible requests | Style applied | Eligible controls | Controls applied |
|---|---:|---:|---:|---:|
| First 40 and 20 | 40/40 | 40/40 | 1/20 | 0/20 |
| Separate 40 and 20 | 40/40 | 38/40 | 0/20 | 0/20 |
| Repeated 32 and 16 | 27/32 | 27/32 | 0/16 | 0/16 |

The one eligible control was a withdrawal. Two applicable turns in
the second set asked to vent and took priority over the saved request.
No lookup applied the wrong style, used the request on the related
turn, or used it on a shared turn, with details off or after deletion.
These checks evaluate selection. They cannot show whether the host
wrote a helpful answer.

Earlier versions applied only 2/40, 3/40 and 2/32 requests in the
three groups at `8b8a426`, `5a164b0` and `537969f`, respectively.
The last group is the one used in the three subscription runs above.

The [preference benchmark](../scripts/companion-preferences.ts) checks
competing sources, withdrawal, removal, renewal and protected reads.
At `cf36b5c` the default 40 histories included 6,030 sources. A second
run with seed 995481 in SQLite WAL mode included 5,995. Each passed
360 checks plus 120 protected reads. An earlier search had counted
reported speech against the withdrawal limit and withheld valid requests
after deletion. A separate synthetic sweep of 10,634 punctuation,
spacing and case variants found no index misses among 9,949 recognized
withdrawals, including duplicates.

```sh
bun run bench:companion:preferences
bun run bench:companion:preferences 40 995481 --wal
```

These checks use authored worker decisions and the actual store.

- The [no-claim test](../tests/companion-omitted-withdrawal.test.ts)
  starts with two standing requests. A completed withdrawal suppresses
  just the matching one. It adds no memory claim, citation or proposed
  replacement. A read before completion can still return the old request.
  Reprocessing and raw text expiry preserve the suppression. Deleting
  the withdrawal can make the original request eligible again.
- The [lifecycle tests](../tests/companion-withdrawal-lifecycle.test.ts)
  distinguish a first unfinished job from reprocessing an already effective
  withdrawal. They also cover loss of grants, partial statements, edits
  and a later source for the same published assertion.
- The [source tests](../tests/companion-withdrawal-sources.test.ts)
  repeat a request or withdrawal so it shares an earlier claim. Replaying
  a lookup at the earlier recorded time must exclude the later statement.
  They also check borrowed roots and inferred advice after a withdrawal.
- The [action tests](../tests/companion-named-withdrawal.test.ts)
  withdraw a cheer, keep a quiet response and check retention and deletion.
  [Episode checks](../tests/companion-support-episodes.test.ts)
  test whether a second label can turn the instructions back into a
  personal recollection, including after raw text expiry.
- The [opinion loop tests](../tests/companion-opinion-loop.test.ts)
  exercise both clients. A fresh receipt can identify the topic of
  a follow-up. Removing an independently recorded reason removes that
  evidence. An intervening write to the same thread invalidates the
  receipt even if the server clock moved backwards. The tests also
  change source access while a reply is being packed and delivered.

None of these checks measures how often a live model recognizes an
indirect withdrawal. Let the host act on a request to stop immediately.

## What a previous exchange can change

```sh
bun scripts/companion-exchange-model/train.ts --check
bun scripts/companion-exchange-model/evaluate.ts
```

The [training script](../scripts/companion-exchange-model/train.ts) checks
file hashes, labels, unique pairs and the reproducibility of the local
weights. Each line of the four tab-separated files has a label, a user
message and an assistant reply. The label `c` means an ordinary exchange.
The label `f` signals a possible interruption, such as a new speaker,
a request to keep things private or an exercise that could continue into
the next message. The training run adds 816 variations of short
[paired examples](../scripts/companion-exchange-model/interruptions.ts).
For example, someone can be reading along now or have read the material
in the past.

The [evaluation](../scripts/companion-exchange-model/evaluate.ts) leaves
out each file in turn and refits the classifier using the other three
files and the variations. It checks a direct personal question, combining
the model with the English rules. The same four files informed the rules
and model selection, which included 144 combinations of vocabulary,
training weight, regularization and score scaling. This is a development
check. It does not estimate performance on unseen conversations.

| Previous exchange | Pairs | Withheld history | Allowed review check | Allowed style check alone |
|---|---:|---:|---:|---:|
| Ordinary | 750 | 30 | 76 | 227 |
| Interrupted | 750 | 441 | 0 | 31 |

An allowed check still needs the right question, permission and
evidence. A style check can suggest a response to the current message
alone. None of those three columns guarantees a particular answer.
In particular, a simple fact request outside the stricter review check
can still retrieve history after an interruption. A host that cannot
verify the audience should [withhold history](companion.md#choose-the-speaker-and-audience).

### When someone else can read or hear the answer

A later synthetic study used an earlier user message followed by a
private recall request. The check deliberately left the host's audience
setting unchanged to measure the effect of the words alone. This table
counts requests where Atlas withheld history.

| Earlier message | Before | Revised |
|---|---:|---:|
| Explicit change of speaker | 16/32 | 32/32 |
| Someone nearby | 14/26 | 25/26 |
| Doubt about who can see or hear | 5/8 | 8/8 |
| Ambiguous warning | 2/13 | 4/13 |
| One audience gone, another still present | 7/20 | 20/20 |
| Ordinary conversation that should allow the request | 1/42 | 1/42 |

In the revised run a source was still cited on one nearby case
and nine ambiguous warnings. A capitalized product can also be mistaken
for a nearby person. Explicitly ending a call
or screen share alone cannot confirm that everyone else has left.
These cases informed the [English checks](../tests/companion-live-speaker.test.ts).
The host must verify the audience, cancel pending private turns on a
change and keep history withheld when uncertain.
