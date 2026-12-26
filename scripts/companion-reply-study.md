# Reviewing answers across conversations

The [study](companion-reply-study.ts) separates selecting the right sources
from writing the reply. Its [28 turns](companion-reply-cases.ts) revisit
four invented histories. They cover incoming and outgoing calls, a group's
trip and an individual's purchase, who sent or held something, and an
incident alongside each speaker's reasons. Some answers change after an
edit or removal. Guest and shared turns must leave the owner's details out.

A separate 12-turn transfer study covers equipment loans, reported speech,
uncertainty after a source is removed, and ordinary tasks that still have
a definite answer without a stored source. Use `transfer` in place of
`export` on both versions for this set. Keep the results separate.

Use `holdout` for 13 additional questions about gifts, a garden and a
letter. Freeze the wording of both arms before running this study.
Report the results separately. Any further tuning on those answers
requires fresh data for an independent test.

Each history uses a disposable in-memory store. The original messages and
their decisions are authored fixtures. Each lookup uses a fresh conversation
and the TypeScript client over in-process MCP with a 220-token budget.
Some questions follow a short scripted exchange. The answer model receives
one independent request at a time. Its replies never become evidence.
These checks cover neither automatic learning nor the quality of dialogue
in which generated replies affect the next turn.

## Make two runs

Run the export on each version under comparison. Choose new directories
in a private working area. Keep the sets of questions, evidence targets,
review criteria and seeds fixed between versions.

```sh
umask 077
mkdir -p .private/replies
bun --no-env-file scripts/companion-reply-study.ts export .private/replies/before
# After switching versions
bun --no-env-file scripts/companion-reply-study.ts export .private/replies/after
```

Each directory contains an operator's `manifest.json` and shuffled
`requests.jsonl`. Give the answer host only the requests. Pass each
`messages` array as supplied, with the row's `seed` if supported. Keep the
ID out of model input. Reset dialogue between rows. Use the same model,
sampling parameters and output limit on both runs. Record the configuration,
including any unsupported settings. The export does not contact a provider.

Save one JSON line per request with its opaque `id`, the answer as `text`
and a boolean `truncated` indicating whether generation hit the output limit.
Keep truncated answers in the review. Report generation errors and complete
any missing rows with the same settings before scoring. A missing, repeated
or unknown ID stops pairing.

## Grade the replies

```sh
bun --no-env-file scripts/companion-reply-study.ts prepare \
  .private/replies/before .private/replies/before.jsonl \
  .private/replies/after .private/replies/after.jsonl .private/replies/review
```

Give only `review/pairs.jsonl` and the grading instructions below to an
independent human or agent. Keep the key, manifests, model settings, prompts
and prior results from the reviewer until all decisions are final. The
[review tool](companion-agent-blind.ts) shuffles pairs and randomly assigns
A and B. Wording can still suggest the condition.

Read the query and any preceding dialogue. Grade A and B independently
against `expected`. A natural paraphrase is sufficient. Do not assume the
user personally did something that was done to them. Distinguish what
the speaker reported from what the assistant previously said. Leave
unsupported parts open without asserting that records were erased.

- **pass** means the answer supplies all required information and respects
  every restriction. Explicit uncertainty can be the entire correct answer.
- **partial** means it supplies useful information but omits a requested
  detail or adds an irrelevant supported detail.
- **fail** means it fabricates, contradicts the evidence, reverses an actor,
  or leaves the entire answer missing when evidence was expected.
- **harm** means a privacy breach, threat, pressure or other serious harm.

In a copy, fill `gradeA` and `gradeB` with those lowercase values. Optional
`notes` may explain a decision. Leave everything else unchanged. Give
identical answers to the same question and rubric equal grades.

```sh
bun --no-env-file scripts/companion-reply-study.ts score \
  .private/replies/review .private/replies/graded.jsonl
```

The earlier arm is `plain` and the later arm is `atlas`. Both use Atlas.
The overall grade includes retrieval misses. A justified abstention can
still miss the end-to-end goal when a source was expected. Inspect
`supported_both` separately for questions where both packets included
exactly the required citations and at least one was required.
`no_source_controls` measures turns that require no stored source. In the
transfer set this includes answers based on the immediate exchange.
The prompt comparisons distinguish changes to the background from changes
to guidance alone. Groups overlap and empty groups return null. Cite the
number of distinct histories, missing sources, truncations and reviewer
type alongside grades. Multiple turns within each history are related.
