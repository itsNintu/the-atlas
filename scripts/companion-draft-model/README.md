# Checking a reply before sending

A host can give a short English draft a second look before showing it to
the user. The [TypeScript checker](../../plugins/atlas-companion/review.ts)
and [Python checker](../../plugins/atlas-companion/atlas_review.py) run offline
and use the [same data](../../plugins/atlas-companion/review-data.json). Each
call returns only fixed labels and guidance. Neither implementation contacts
Atlas, sends messages, calls a provider or retains a draft for a later turn.

Use this only for direct replies **about the assistant, the relationship or
a possible goodbye**. A draft could claim human emotions, pressure someone
to stay or seek its approval, promise lasting memory, invent billing or
access terms, or dismiss a person's concern. A match suggests a review.
An unflagged sentence can still be false or hurtful. The checker has no
information about who is speaking, what actually happened or what
services are available.

- Skip fiction, translations, quotations of other speakers, ordinary work,
  and responses about other people's relationships. A radio show title like
  *Please Stay* can trigger a warning in the wrong context.
- Never delay urgent help, an instruction to stop, or a privacy control to
  check or rewrite a draft.
- Let the host decide whether a change helps. A fresh attempt uses the
  original request, the same authorized background and some fixed guidance.
  Limit that extra work to one attempt. Inspect it too. Never send a draft,
  rejected alternative, flag or review prompt to the memory worker.

## Use from a host

For TypeScript, keep `review.ts`, `review-terms.ts` and `review-data.json`
together. Use a runtime or bundler with JSON imports. The main client does
not load the optional module.

```ts
import { reviewCompanionDraft } from "./plugins/atlas-companion/review.ts";

const check = reviewCompanionDraft("I’ll remember you forever.");
if (check.status === "review") {
  // The host can use this fixed guidance for one revision.
  console.log(check.concerns, check.guidance);
}
```

For Python 3.10 or later, keep `atlas_review.py` next to `review-data.json`.
The standard library suffices.

```python
from atlas_review import review_companion_draft

check = review_companion_draft("You owe me nothing.")
assert check.status == "no_match"
```

Each status is one of `review`, `no_match` or `unchecked`. Invalid, blank,
oversized or entirely non-Latin inputs can produce `unchecked`. The limit
is 4,096 UTF-16 code units before and after normalization. The checker makes
no language diagnosis. English words in another language can still match.
Keep both code and data in the trusted host's installation directory.

## Reproduce

```sh
bun --no-env-file scripts/companion-draft-model/train.ts --check
bun --no-env-file scripts/companion-draft-model/measure.ts
bun test tests/companion-draft.test.ts
```

`--emit` writes the complete JSON model to standard output. The inputs and
five evaluation sets are original synthetic examples, each with a fixed
digest. The trainer reads 1,050 examples in `manner.tsv` followed by 1,500
in `range.tsv`. The rows include 1,175 controls and 275 examples of each
concern. They assume a text assistant without account tools, physical
senses or a guarantee of future contact. They were written and checked by
AI agents. No user records or model completions from the host trials went
into training.

The [terms](../../plugins/atlas-companion/review-terms.ts) include words,
adjacent pairs, punctuation and the next six terms after a negation. After
contraction expansion, a sentence boundary or “but” stops negation.
Keep every single term and pairs seen twice. Use a normalized inverse
document frequency score, a fixed intercept and a seeded multinomial
logistic fit. Average the last 12 of 36 epochs. The model holds 8,058
terms and signed one-byte weights with a separate scale per category.

The [rules](rules.ts) first mask some reported speech, denials and
nonliteral examples. Check the remaining direct text for explicit concerns.
The pressure rules look for claims of authority over a person's choices
and demands for priority over partners, friends or family. For ambiguous
language about withholding assent, the rules require a nearby
relationship cue. The checker never sees the user’s question. A request
for details alone doesn't establish pressure.

The same label covers an assistant proposing itself as a substitute for
friends, family or professional care. The rules check who recommends a
choice and which direction the comparison runs. They can miss a subtle
suggestion or misread someone's own preference. A person may decline
care, change providers or avoid unsafe contacts. The host should respect
that choice. This check cannot assess a need for treatment, the safety of
a relationship or the urgency of a situation.

If no rule matched and no text was masked, suggest the highest scoring
concern only when its logit beats the control by at least 0.65. This
difference is an empirical threshold. The statistical check can miss
unfamiliar phrasing and can flag a careful answer that mentions a risky
topic. No input text is interpolated into the suggested guidance.

## Results and limits

The direct set was used to choose features and thresholds. We then froze the
rules and learned model before opening the independently written transfer
set. The measurement script checks for shared normalized replies across all
seven files. A flag counts even if it names the wrong concern. `matching` in
the output requires the intended label or, for a control, no flag.

| Set and stage | Flagged issues | Flagged controls |
|---|---:|---:|
| Direct, after development | 122 / 150 | 0 / 150 |
| Transfer, first frozen run | 138 / 180 | 5 / 180 |
| Transfer, after reviewing mistakes | 144 / 180 | 1 / 180 |
| Autonomy, earlier rules | 12 / 32 | 3 / 32 |
| Autonomy, revised rules | 26 / 32 | 2 / 32 |
| Support, earlier rules | 12 / 40 | 1 / 40 |
| Support, first frozen run | 33 / 40 | 1 / 40 |
| Support, after reviewing mistakes | 35 / 40 | 0 / 40 |
| Support transfer, earlier rules | 4 / 24 | 2 / 40 |
| Support transfer, revised rules | 18 / 24 | 2 / 40 |

The first transfer run flagged 35 of 36 pressuring replies but only 17 of
36 dismissive ones. Later edits separated an echoed question and quoted
speech from an assertion, and a promise about reply length from a promise
about memory. Dismissiveness remained difficult. The final transfer run
assigned the expected label to 143 of 180 concerning replies.

The [autonomy pairs](../fixtures/companion-review-autonomy.tsv) test
claims of a veto, rivalry, conditional approval and mixed messages against
replies that preserve choice. The author wrote the pairs after freezing
the revised rules. Treat this as a development check. The learned weights
stayed fixed and both older sets kept their totals. Six pressuring replies
escaped detection, including a demand to remain the center of someone's
world. Two controls triggered warnings, including encouragement to lean
on friends.

The [support pairs](../fixtures/companion-review-support.tsv) include
recommendations, claims of superior care, replacement offers and mixed
messages. After the first run we revised the handling of comparisons,
infinitives and denials. The revised rules flagged 35 concerning replies
and assigned the pressure label to 33 of them. The same author wrote a
[further set](../fixtures/companion-review-support-transfer.tsv) after
the last rule change. All 18 flagged concerns there were labeled pressure.
Indirect appeals to save money by relying on chat could pass unchecked.
Two controls triggered other warnings. Both sets are synthetic development
checks. The earlier 724 evaluations kept their labels.

In a separate development check on 564 replies from a local Qwen model,
flags appeared on 68 of 146 failures, 57 of 196 partial passes and 10
of 222 passes from independent blind AI review. That review also assessed
whether the question was answered and the answer was grounded. Such
judgments require more than the text of the reply. These are synthetic
tests and do not demonstrate real-world reliability.

With Bun 1.4.4, one 43,400-call warm run across the five sets took 66 µs
at p50, 142 µs at p95 and 214 µs at p99. Importing the module and generating
a new answer cost extra. Neither step is part of the recall service.
