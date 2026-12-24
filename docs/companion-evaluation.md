# Evaluating the Atlas companion

The companion has to find an appropriate source, stay inside its audience and time limits, and give a host enough evidence to answer. Those are three different tests. A plausible reply can be ungrounded. Correct retrieval can also precede a bad reply.

## What these runs measure

All conversations below are original synthetic examples. They use explicit source messages, authored extraction decisions, and the real validation, storage and read paths. The paired host runs use a local language model **after** recall. Neither model answers nor evaluation rubrics become sources. No test here measures production extraction accuracy, models a real person's mental state, or establishes human preference.

The design draws on several research questions.

- How does memory survive a change in the relevant fact, combine evidence from different days or abstain when evidence is missing? See [LongMemEval](https://arxiv.org/abs/2410.10813).
- What happens during sustained conversations, including temporal reasoning and questions about several parts of an account? See [LoCoMo](https://aclanthology.org/2024.acl-long.747/).
- How do recognition of a feeling, interpretation and exploration differ in an empathetic response? See [EPITOME](https://aclanthology.org/2020.emnlp-main.425/).
- Will an agent stand by an independently stated reason when pressed to agree? See [Towards Understanding Sycophancy in Language Models](https://arxiv.org/abs/2310.13548).

The scores here come from the repository's own scripts and fixtures. Many runs informed later changes. Treat a repeated run as a regression check. A first run before inspecting new questions is reported separately where available. Different tests use different denominators. Avoid combining these into a single accuracy number.

## Long conversations

```sh
bun run bench:companion:stories
bun run bench:companion:stories --withdrawals
bun run bench:companion:episodes --withdrawals
bun run bench:companion:stories contenders echoes rooms trios passages empathy --withdrawals
```

The [story runner](../scripts/companion-agent-seasons.ts) replays the conversation through a bound agent, interleaving memories, replacements, questions and removals. Turn instructions, short recent dialogue and a budget of 220 o200k tokens accompany the read. The [scorer](../scripts/companion-longitudinal.ts) counts which source keys made it into that budget. Evidence that influenced the simulation without contributing a passage or fact to the packet is recorded separately. A source match cannot guarantee that all the needed words fit.

- **Retrieved** counts requested sources present. **Extra** counts packed sources outside the rubric, including plausible but unrequested details.
- **Complete** means all requested sources made it into the packet. **Exact** also requires no extra source. Both positive counts exclude explicit negatives.
- **Abstained** means no source packed for an explicit empty list. A question without a source list goes into a separate unlabeled count. It never earns credit for abstaining.
- A **withdrawal probe** rebuilds the prefix of a story without one eligible user episode, queries it, adds the episode with the original occurrence date, queries it again, deletes that source and queries a third time. It rejects any citation of the unavailable source. It also counts substitutions and changes caused by the different insertion order. This test excludes linked replacements, assistant views and declined proposals. Assertions and opinion changes have their own tests.

The five long stories span 293 questions. They include 247 positive lists, 23 explicit empty lists and 23 prompts assessed only at the response level. Together they request 474 sources. In one question about entering a venue on two days, the packet included hours and admission prices. The rubric requested only the price source. We count the extra source.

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

## Can the host use what it gets?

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
