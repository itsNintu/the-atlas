# Bootstrap decisions

## Small original core rather than a framework deployment

Reuse, adaptation, forks and ports are available strategies. No prohibition is inferred from this
choice. A small original Bun/TypeScript implementation gives this milestone one install, no runtime
package dependency, and directly testable permission/revision/forget/lease behavior. It does **not**
inherit Graphiti's extraction/resolution/retrieval breadth or Zep's proprietary data plane.

Public product research supplies useful comparison questions, not compatibility requirements. This
release does not copy Graphiti implementation code, vendor prompts or proprietary APIs. Upstream
Graphiti or another engine may be a better fit if advanced entity resolution/hybrid traversal is the
next real requirement; compare integration/migration cost and current licenses then.

## Bun / TypeScript / SQLite WAL

Bun supplies an HTTP server, SQLite, tests and a straightforward JSON CLI without a build/deploy
stack. TypeScript keeps shared request and provider shapes inspectable. SQLite transactions let
source acceptance, work enqueueing, idempotency and evidence repair commit together. WAL + FULL
synchronous writes are deliberate durability defaults; the UI is plain HTML/JS backed by the API.

Tradeoffs: SQLite serializes writers. The alpha server uses synchronous SQL, in-process candidate
scans and one serial worker. It has no distributed failover, tenant sharding, vector index or cold
storage. The actual local workload report reveals high-concurrency scan latency, so do not extrapolate
from a small correctness fixture to scale. Keep this as a small/self-hosted single-node backend unless
measurements justify a change.

Potential incremental improvements are indexed lexical candidate selection, bounded vector search,
provenance batched reads and worker isolation. PostgreSQL would provide multi-process operational
headroom but also a deployment/service dependency; Rust could optimize measured CPU kernels but
would not fix product contracts by itself. Cloud services/frameworks add capabilities and operational
constraints rather than guaranteeing faster graph retrieval. No unmeasured rewrite is recommended.

## License / dependencies

Application code is Apache-2.0. Bun is an externally installed MIT-licensed runtime with bundled
components under their own notices; do not redistribute it without its notices. The source release
ships no bundled runtime or node_modules. Development dependencies are pinned in bun.lock:
TypeScript and Playwright are Apache-2.0; Bun/Node type declarations and transitive utility types are
MIT. Full dependency license files remain in each installed package. No private research or host
operational documentation is included. See LICENSE and THIRD_PARTY.md.

## Companion projection and recall work, 2026-12-21

The starting point on this branch was 253 passing tests on Bun 1.4.4. Profiling before
implementation found several costs that could obscure even a small companion budget.

- An isolated SQLite probe with 198 supported memories and 10,000 unrelated changes
  showed a scan for each incoming correction lookup. With a reverse index the median of
  15 warm greeting reads fell from 50.3 to 4.0 ms.
- A 96-candidate packet with 16 lines fitting 1,200 tokens spent about 95 ms repeatedly
  encoding prefixes. Freshness over 100,000 additional event heads with 500 pending
  and 100 captured took about 64 ms.
- Rechecking 4,000 unchanged plugin messages took about 4.5 seconds. The trailing-part
  LIKE lookup scanned all identities on every enqueue.
- Short questions on unclassified topics lost their subject on the first turn. A
  question about a spare key after pet conversation selected the pet instead.

These are diagnostic synthetic samples. They motivate targeted indexing, exact incremental
packing, conversation focus and keeping capture off the prompt path. They give no reason
to change the storage engine or cache private packets. The companion reads a limited set
of effective, attributed evidence after the last recall yield. Recomputing its state avoids
an independent store of impressions that could survive forgetting or authorization changes.
The latest turn can change the response immediately without becoming durable evidence.

One lifecycle fixture used the roots [letter], [letter, copy] and [copy, other].
Deleting the letter withdrew the first two episodes while the third became an
independent influence on the relationship. Follow root ownership transitively,
including roots first introduced in a dependent event. Separate evidence remains
independent. On 2,000 synthetic event heads, 1,000 absent root lookups took about
396 ms using the workspace scan. Two indexed lookups on the heads took about 1.6 ms.
Prefer a qualified client and event ID over a coincidentally identical bare ID.

On a 10,000-distractor local WAL workload, SQLite chose a scope-importance
index for four small ID lookups and for direct properties of one subject.
The ID reads took about 2.8 ms apiece and sibling reads about 3.2 ms apiece.
Driving the first join from the selected IDs took 0.096 ms. A subject-specific
index took 0.014 ms. At 50,000 distractors the unadjusted loopback sequential
p95 was about 152 ms. Keep lookups selective before loading full rows.

An assistant retelling arriving before its source could own the future
source's qualified ID, or escape withdrawal by citing only its bare ID.
An unrelated client's event named like a qualified ID could also absorb
a fresh source. Distinguish self-identification from lookups. Follow
actual assistant and inter-agent parent references on withdrawal, including
ones unresolved at capture. Borrowed parent identities cannot grant ownership
to a reply. A cancelled reply must not be reused for outcome feedback.

The 50,000 distractor workload still spent about 48 ms in overlapping
lexical searches for one history question. A prototype split the expansion
into terms matching along with the base query and terms found only in the
expansion. The two searches together took about 25 ms. Across 5,000 mixed
queries 138,032 scored IDs matched a direct, scoped BM25 comparison. Keep
the deterministic ID tie break even for large lists of equally ranked facts.

Thirty repeats of one assistant argument once evicted the sole counterargument
from a 24-row ranked view. Thirty unrelated, longer topics sharing a title
could also displace the whole view. Look up named private topics through a
dedicated index, with room for each stance. Prioritize an explicitly named
value even when many other values are more recent. The host receives cited
evidence and uncertainty, with no durable score to repair after erasure.

Two audience checks at the packet boundary were too late. A visitor's single
answer disappeared behind 193 stronger matches from another conversation.
A local reference to an alias, a correction and a borrowed evidence root
each exposed a detail from another speaker in separate fixtures. Select
within the intended audience before taking a window, then recheck every
source and dependency. Keep assistant attribution across edits, including
the session audience when only the assistant speaks. An ambiguous handoff
can withhold evidence. A conversation filter cannot replace separate
credentials, agents and workspaces for different people.

In five two-year synthetic histories, a recent and sparse-day window of
64 observations disagreed with the full-history repair status at 196 of
570 checkpoints. Just 44 unrelated turns could evict a recent grievance.
Reading 256 recent records and picking anchors still missed 28 checkpoints.
A prototype preserving slots for four broad kinds of relationship language
agreed on all 570 and on 112 additional bursts. Use a sparse index over
existing episode words for this sampling hint. A match cannot establish a
feeling or replace the speaker, source, time or admission checks. This
compares two versions of the simulation, without validating a model of human
psychology. Check both accuracy and the extra cost on longer histories.

An opt-in at recall alone left the curator prompts changed for older jobs.
Bind the dedicated episode instructions to an explicit flag on each newly
accepted event. A missing flag means off. Existing events retain the
original prompt selection through retry, reprocessing and queue delays.
The column is separate from free-form metadata, which can be supplied
by earlier clients and expires under raw retention.

In a 10,000-distractor local run, a direct fact lookup made 1,894 SQLite
calls and startup made 2,573. Batch support and change data within a
synchronous selection, then discard it and freshly validate the evidence
after packing. A stored answer cache would need additional invalidation
machinery for edits, removal, audience changes and current grants.

A private retelling can borrow a public root. When the caller of the
event API explicitly cites that retelling, flattening its roots alone
would lose the intermediate speaker. Preserve a separate internal edge to
the exact cited revision for new explicit references. Use it in audience
checks and withdrawal, including when the underlying root owner survives.
Historical raw references that were never stored cannot be reconstructed.

A second SQLite connection could delete a cited memory while a recall
receipt was being written. Another fixture removed evidence absent from
the last eight citations while the MCP adapter was awaiting a response.
Bracket the final evidence reads with SQLite's connection and commit
counters, then check again immediately before returning the packet.
Subtract this connection's completed read receipts. The hosted single
connection uses local write counts.

The first version of that check caused unnecessary retries. With eight
workspaces using one local service, all 144 concurrent MCP reads succeeded
on the first attempt. With eight services opening the same WAL file, 124
failed the delivery check. SQLite's `data_version` marked another
connection's receipt as an external commit even when the evidence,
audience and grants were unchanged.

When a second local Store in the same JavaScript isolate opens the file,
use one extra connection for the receipt insert. Its external commit
counter observes the ordinary connections. Subtract only successful
single-row receipts from its own change counter, so other writes by
triggers still count. Keep the primary connection's change count and
leave inserts inside transactions on that connection. Release the extra
connection when the last Store closes. There is no schema change. This
keeps the one-Store path and hosted adapter independent.

All 144 first attempts then succeeded in the same eight-service exercise.
The [WAL tests](../tests/companion-wal.test.ts) interleave an actual
withdrawal with valid reads and check rollback, external writes, trigger
effects and reopening. Checkpoints, unrelated writes and receipts from
other workers or processes may still require a retry. Re-authorize before
trying again. Never serve a cached result on a failed delivery check.

An independently authored six-month story proposed 14 personal episodes.
Eleven lacked a direct, admissible emotion statement, including a family
ritual and a story about sharing credit. A further two of seven proposed
opinions failed their source checks. In the initial 36-question run the
retrieval packet, including background citations, covered only 8 of 58
suggested sources. A family anecdote need not name an emotion. Keep the
speaker's attributed recollection separate from evidence for any feeling.
Let an explicitly enabled owner host retrieve bounded passages, without
changing ordinary recall, exposing them to guests, or turning quoted words
into the speaker's own claims. A request for privacy still takes priority
over the expected answer of a synthetic test.

### Retrieval under crowding and change

In a development run with 5,000 unrelated preference assertions, looking
for a response preference during a greeting took a median 32 ms. A partial
index over the small set of eligible predicate families brought that to
3.3 ms. With 5,000 guest records a detailed owner read still took 39.5 ms
at the median and 45.9 ms at p95. Starting from qualifying event IDs for
small audiences brought those to 8.7 and 11 ms across 21 repetitions on
the same local CPU. Over 64 event IDs we return to the memory indexes.
Both plans recheck provenance and time. FTS may rank candidate IDs early,
but the limit for usable passages belongs after eligibility checks. Guest
and legacy rows could otherwise consume all 32 places for owner facts.

There is a separate correctness cost to limiting eligible rows. In a mixed
history a withdrawal could fall outside the scan of eight ordinary requests
or 24 episodes, leaving a stale instruction from the other representation.
In an initial 32 synthetic histories this happened at 64 checkpoints. Keep
an indexed search for possible withdrawals when those windows overflow and
abstain on unresolved overflow. Look for a full standing request in the
source of an ordinary fact even if its label or scope differs. A protected
reply can use only an eligible style. Retain the evidence for reconciliation
and inspection by an authorized operator.

Two differently worded tellings can be semantically equivalent. Copying
the earlier witness to the later private passage allowed the later words
to outlive erasure of their only speaker. On new writes preserve the exact
wording in private fingerprints and copy proof only for identical passages.
Apply the representation change at its effective time. Identical stories
with separate supporting dates can share one citation to an eligible telling.
That date records a statement, and need not date the event in the story.
There is no retrospective re-extraction.

The first visibility check alone missed concurrent changes, including
an unselected alternative that changed which answer was justified, and
four of four deliberately overlapped HTTP writes during serialization.
Capture selection state before ranking and verify it again after the last
response byte is constructed. A concurrent unrelated write can also cause
a retry. These checks bound construction of a response. They cannot revoke
bytes already handed to a client.

An ordinary assertion in a separately granted user or business scope keeps
at most its verbatim object as an excerpt. A curator can paraphrase “I withdraw
my request for support on rough days” as “that support request”. In a 12-case
replay, four shared paraphrases left the older private instruction active,
both before and after raw retention. Copying the original wording to the
shared excerpt could expose unrelated private context. Record a private
marker only from a complete, consented and supported direct request. A
withdrawal can veto an already eligible scope by an event-specific digest.
It supplies no topic, words, positive preference or authority. Check effective
support, the host, speaker and all grants on each read. Purge this derived
marker with its source and during derived reset. Never infer one from a
shared object, caller metadata or by replaying old history.

### Identity and continuity after a change

A thread and message ID can be reused when a device changes hands. We
observed an owner's new text inherit the original guest's attribution.
For a protected client, check every part against the current user identity
or assistant audience before replay, replacement, deletion or revival.
Keep attribution through deletion. Refuse a mismatch atomically. An owner
session is still a participant in the conversation. The permission to
maintain the service does not identify someone as the speaker.

Selective reprocessing moves a completed event back to pending. In a
synthetic replay this made an earlier, withdrawn preference active again.
Keep a prior supported withdrawal eligible to suppress that rule during
reprocessing, with a link to the successful job in the same epoch. First
attempts cannot count. An unindexed prototype took 22 ms at p95 for the
preference read alone with 20,000 pending jobs. The narrow partial index
on previously processed pending events brought this to about 5 ms on
the same local workload. This measures a component under load.

Use the same completeness test before and after raw retention, including
when an adapter encodes a part count as text. A shared assertion and a
private episode can report the same withdrawal. Check each representation
independently. Restoring a paraphrased assertion with a different source
must leave a demoted private withdrawal inactive. See
`tests/companion-withdrawal-lifecycle.test.ts` and `tests/mcp.test.ts`.

### Comparing retrieval options

We replayed 228 synthetic questions across four long conversations,
including the last short exchange. In a diagnostic scan we scored every
eligible prior message, including superseded ones still in the story.
Of 379 requested source IDs, 365 had a candidate. At four results, raw
word overlap recovered 215, MiniLM sentence similarity 262, BGE-small
mean pooling 267, E5-small 248 and two MS MARCO cross-encoders 285
(four layers) and 280 (six). The four-layer encoder at a positive logit
threshold still added 13 unintended sources for 62 requested ones.
Scoring ten candidates at p95 took 129 and 194 ms respectively on a
shared CPU during a local generation run. This scan ignores production
limits and cannot measure end-to-end accuracy or justify putting this
reranker on every read.

Some questions require distinct pieces of evidence. A short request for
someone's job and pastime yielded 216 correct sets in 504 generated
variations and returned 168 unsolicited citations. An indexed bounded
lookup per field, direct owner wording, and matching each requested role
independently produced 504 correct sets on the same constructions, including
216 controls. This targeted test used explicit synthetic decisions. The
reader considers four indexed candidates per field inside an existing
48-row window. Older or differently worded answers can still be missed.

Across ten-month simulations, resolving a direct check-in from relationship
repair alone had flattened opposing short-term signals. Show the current
modeled mood alongside the slower process of rebuilding trust. Changing
the reply guidance recovered 48 mixed and 32 directional check-ins in a
matched set, without increasing packet sizes or changing the scored state.
These results describe the cue supplied to the host. Model response
quality and the experience of a human reader require separate evaluations.
