import { expect, test } from "bun:test";
import type { Verification } from "../src/companion-provenance.ts";
import { sourceConversation } from "../src/recall-conversation.ts";
import { assistant, at, companionFixture } from "./companion-fixture.ts";

const guest = { conversation_scope: "thread", unverified_speaker: true };
const owner = { unverified_speaker: false };
const visitor = { author_id: "visitor" };
const relay = { role: "inter_agent", author_id: "agent:lark" };
const question = "Where is the briefcase?";
const fact = (object: string) => ({ kind: "assertion" as const, subject: "Briefcase", predicate: "stored_in", object });
const empty = { latest_accepted_at: null, latest_processed_at: null, pending_count: 0, capture_only_count: 0 };

test("a visitor cannot inherit earlier unmarked replies or their timestamps by arriving late or backdating", async () => {
  const f = companionFixture();
  try {
    f.event("elsewhere", "I am visiting.", at(1), { ...visitor, thread_id: "lounge" });
    const original = f.seed("case", at(4), "The briefcase is in the cellar.", fact("cellar"), assistant);
    f.event("pending", "Let me check.", at(5), assistant);
    const note = f.event("note", "The cellar has a window.", at(6), relay);
    f.store.run("UPDATE memory_events SET status='captured' WHERE job_id=?", note.job_id);
    const before = await f.recall(question, at(10), owner);
    expect(before.memories.map(m => m.id)).toEqual([original.id]);
    expect(before.freshness).toMatchObject({ pending_count: 1, capture_only_count: 1 });
    expect(before.freshness.latest_processed_at).toBeTruthy();
    for (const companion of [false, true]) {
      const packet = await f.recall(question, at(10), { ...guest, companion });
      expect(packet.memories).toEqual([]);
      expect(packet.freshness).toMatchObject(empty);
      expect(packet.context).toBe("");
    }

    f.event("arrival", "Hello.", at(2), visitor);
    // Simulate an entire batch accepted in one millisecond. Its send
    // dates are deliberately in a different order from its arrival.
    f.store.run("UPDATE memory_events SET accepted_at=? WHERE thread_id='home'", original.e.accepted_at);
    const check = async () => {
      for (const response_format of ["full", "native-v1"]) {
        const p = await f.recall(question, at(10), { ...guest, response_format });
        expect(p.memories).toEqual([]);
        expect(p.freshness).toMatchObject({ ...empty, pending_count: 1, latest_accepted_at: original.e.accepted_at });
        expect(JSON.stringify(p)).not.toMatch(/cellar|vault/);
      }
    };
    await check();
    f.seed("case", at(7), "The briefcase is in the vault.", fact("vault"), { ...assistant, revision: 2 });
    await check();
    expect((await f.recall(question, at(10), owner)).memories).toEqual([]);
    expect((await f.recall(question, at(10), { companion: false })).context).toContain("vault");
    f.remove("arrival");
    expect((await f.recall(question, at(10), { ...guest, recorded_at: before.recorded_at })).memories).toEqual([]);
  } finally { f.store.close(); }
});

test("an earlier guest can use legacy assistant and inter-agent evidence until an owner joins", async () => {
  const f = companionFixture();
  try {
    f.event("visitor", "Hello.", at(1), visitor);
    const response = f.seed("answer", at(2), "The briefcase is in the study.", fact("study"), assistant);
    const message = f.seed("relay", at(3), "The briefcase is in the library.", fact("library"), relay);
    f.seed("agent-only", at(4), "The briefcase is on the porch.", fact("porch"),
      { ...assistant, metadata: { conversation_audience: "agent" } });
    f.store.run("UPDATE memory_events SET accepted_at=?", response.e.accepted_at);
    const before = await f.recall(question, at(10), guest);
    expect(before.memories.map(m => m.id).sort()).toEqual([response.id, message.id].sort());
    expect(before.freshness.latest_processed_at).toBeTruthy();
    f.event("owner", "Hello.", at(5));
    f.remove("owner");
    const after = await f.recall(question, at(10), { ...guest, recorded_at: before.recorded_at });
    expect(after.memories).toEqual([]);
    expect(after.freshness).toMatchObject({ ...empty, latest_accepted_at: response.e.accepted_at, pending_count: 1 });
  } finally { f.store.close(); }
});

test("a source challenge cannot verify a private opinion, including through a follow-up after a handoff", async () => {
  const f = companionFixture();
  try {
    const challenge = "What is the source for your opinion on night trains?";
    const followup = "Is there a source behind that opinion of yours?";
    const recent_context = [{ role: "assistant", content: "I favor night trains because they save time." }];
    const opinion = { subject: "night trains", predicate: "agent_favors", object: "they save time" };
    f.seed("private-view", at(3), recent_context[0].content, opinion, assistant);
    expect((await f.state(challenge, at(10), owner)).verification?.sources[0].event_id).toBe("private-view");
    const withheld: Verification = { target: "agent_opinion", status: "unverified", sources: [] };
    expect((await f.state(challenge, at(10), guest)).verification).toEqual(withheld);
    f.event("visitor", "Hello.", at(1), visitor);
    expect((await f.state(followup, at(10), { ...guest, recent_context })).verification).toEqual(withheld);
    f.seed("guest-view", at(4), "I favor night trains because the cabins are quiet.",
      { ...opinion, object: "the cabins are quiet" }, assistant);
    const confirmed = await f.recall(followup, at(10), { ...guest, recent_context });
    expect(confirmed.companion?.verification?.sources.map(s => s.event_id)).toEqual(["guest-view"]);
    expect(JSON.stringify(confirmed)).not.toMatch(/private-view|they save time/);
    f.event("owner", "Hello.", at(5));
    for (const speaker of [guest, owner])
      expect((await f.state(challenge, at(10), speaker)).verification).toEqual(withheld);
  } finally { f.store.close(); }
});

test("unmarked replies cannot displace the guest's explicitly addressed evidence before ranking", async () => {
  const f = companionFixture();
  try {
    const other = f.store.authenticate(f.store.bootstrap("Separate studio").token);
    f.memory.bind(other, other.id, "wren");
    f.event("earlier", "Hello.", at(1), visitor, other);
    const addressed = { ...assistant, metadata: { conversation_audience: "thread" } };
    const place = "the red box by the window at the end of the hall";
    const local = f.seed("theirs", at(1), "The briefcase is in " + place + ".", fact(place), addressed);
    const view = { subject: "night trains", predicate: "agent_favors", object: "the cabins are quiet" };
    f.seed("theirs-view", at(1), "I favor night trains because the cabins are quiet.", view, addressed);
    f.store.transaction(() => {
      for (let i = 0; i < 100; i++)
        f.seed("case-" + i, at(2), "The briefcase is in locker " + i + ".", fact("locker " + i), assistant);
      for (let i = 0; i < 12; i++) {
        const object = "they pass station " + i;
        f.seed("view-" + i, at(2), "I favor night trains because " + object + ".", { ...view, object }, assistant);
      }
    });
    const check = async () => {
      const p = await f.recall(question, at(10), guest);
      expect(p.memories.map(m => m.id)).toEqual([local.id]);
      expect(p.context).toContain(place);
      const state = await f.state("What do you think of night trains?", at(10), guest);
      expect(state.opinions[0]?.basis.map(b => b.source.event_id)).toEqual(["theirs-view"]);
    };
    await check();
    f.event("arrival", "Hello.", at(1), visitor);
    await check();
  } finally { f.store.close(); }
});

test("an unmarked pre-visit reply cannot authorize aliases, borrowed roots, or guest curation context", async () => {
  const f = companionFixture();
  try {
    const prior = f.seed("private", at(1), "Pip is short for Pippin. The briefcase is in the attic.", {
      ...fact("attic"), subject: "Pippin", predicate: "stores_briefcase_in",
      entity_aliases: [{ canonical: "Pippin", aliases: ["Pip"] }],
    }, assistant);
    const local = f.seed("visitor", at(2), "Pip keeps a briefcase in the studio.",
      { ...fact("studio"), subject: "Pip", predicate: "stores_briefcase_in" }, visitor);
    expect(f.memory.auditPrevious(local.e, ["agent:wren"], 5)).toEqual([]);
    expect(f.store.one("SELECT subject FROM memories WHERE id=?", local.id).subject).toBe("Pip");
    f.seed("borrowed", at(3), "The briefcase is in the kitchen.", fact("kitchen"),
      { ...visitor, evidence_root_ids: ["story:private"] });
    f.seed("retelling", at(4), "The briefcase is in a drawer.", fact("drawer"),
      { ...assistant, causal_parent_ids: ["story:private"] });
    const audience = sourceConversation(f.store, local.e, ["agent:wren"]);
    const rows = f.memory.candidates(f.actor.workspace_id, ["agent:wren"], "briefcase attic", 10, undefined, audience);
    expect(rows.map(m => m.id)).toEqual([local.id]);
    // Reprocessing the first reply after the visit cannot invert the leak.
    const delayed = sourceConversation(f.store, prior.e, ["agent:wren", "user:alex"]);
    expect(delayed.guest).toBe(true);
    expect(delayed.local(local.e)).toBe(false);
    expect(f.memory.candidates(f.actor.workspace_id, ["agent:wren"], "briefcase", 10, undefined, delayed)).toEqual([]);
    const p = await f.recall(question, at(10), guest);
    expect(p.memories.map(m => m.id)).toEqual([local.id]);
    expect(JSON.stringify(p)).not.toMatch(/Pippin|attic|drawer|kitchen/);
  } finally { f.store.close(); }
});
