import { expect, test } from "bun:test";
import { assistant, at, companionFixture, offline } from "./companion-fixture.ts";

const guest = { thread_id: "loft", author_id: "visitor" };
const loft = { thread_id: guest.thread_id };
const question = "Where is the brass key?";
const fact = (object: string, subject = "Brass key", predicate = "stored_in") =>
  ({ kind: "assertion" as const, subject, predicate, object });

test("guest requests stay in their thread across flags, packet formats and pending work", async () => {
  const f = companionFixture();
  try {
    f.seed("home-key", at(1), "The brass key is in the mattress.", fact("mattress"));
    f.seed("away-key", at(1), "The brass key is in the freezer.", fact("freezer"), { ...guest, thread_id: "away" });
    const local = f.seed("loft-key", at(2), "The brass key is in the flower pot.", fact("flower pot"), guest);
    f.event("loft-pending", "My evening appointment is at dusk.", at(3), guest);
    f.event("loft-future", "My next appointment is at dawn.", at(26), guest);
    f.event("home-pending", "My appointment is in an hour.", at(3));
    f.event("away-pending", "My appointment is tomorrow.", at(3), { ...guest, thread_id: "away" });
    for (const response_format of ["full", "native-v1"]) {
      for (const conversation_scope of [undefined, "agent", "thread"]) {
        const p = await f.recall(question, at(20), { ...loft, response_format, conversation_scope });
        expect(p.retrieval.conversation_scope).toBe("thread");
        expect(p.context).toContain("flower pot");
        expect(p.memories.map(m => m.id)).toEqual([local.id]);
        expect(p.freshness).toMatchObject({ pending_count: 1, pending_omitted: 1, pending_included: 0 });
        expect(p.pending_events).toEqual([]);
        expect(JSON.stringify(p)).not.toMatch(/mattress|freezer|appointment|home-key|away-key/);
      }
    }
    const ordinary = await f.recall(question, at(20), { ...loft, companion: false });
    expect(ordinary.context).toContain("mattress");
    const narrow = await f.recall(question, at(20), { ...loft, companion: false, conversation_scope: "thread" });
    expect(narrow.memories.map(m => m.id)).toEqual([local.id]);
  } finally { f.store.close(); }
});

test("a guest greeting cannot inherit the owner's location, personal history or a different guest's views", async () => {
  const f = companionFixture();
  try {
    f.seed("owner-home", at(1), "I live in Meadowvale.", { ...fact("Meadowvale", "Alex", "lives_in"), scope: "user:alex" });
    f.seed("owner-history", at(2), "I am grateful.");
    f.seed("loft-history", at(3), "I trust you.", {}, guest);
    f.seed("other-history", at(4), "I feel angry.", {}, { ...guest, thread_id: "away" });
    f.seed("loft-view", at(5), "I favor early starts because buses run reliably.", {
      subject: "early starts", predicate: "agent_favors", object: "buses run reliably",
    }, { ...assistant, ...loft });
    f.seed("loft-fact", at(6), "The brass key is in the spice rack.", fact("spice rack"), { ...assistant, ...loft });
    const owner = await f.recall("Hello", at(20), { session_start: true });
    expect(owner.context).toContain("Meadowvale");
    expect(owner.companion?.grounding.sources.map(s => s.event_id)).toEqual(["owner-history"]);
    const hello = await f.recall("Hello", at(20), { ...loft, session_start: true });
    expect(hello.companion?.grounding.sources.map(s => s.event_id)).toEqual(["loft-history"]);
    expect(JSON.stringify(hello)).not.toMatch(/Meadowvale|owner-home|owner-history|other-history/);
    const opinion = "What do you think of early starts?";
    expect((await f.recall(opinion, at(20), loft)).agent_context).toContain("buses run reliably");
    expect((await f.recall(question, at(20), loft)).agent_context).toContain("spice rack");
    for (const thread_id of ["home", "away"]) {
      for (const q of [opinion, question]) {
        const p = await f.recall(q, at(20), { thread_id });
        expect(JSON.stringify(p)).not.toMatch(/loft-history|loft-fact|loft-view|buses run reliably|spice rack/);
      }
    }
  } finally { f.store.close(); }
});

test("even a forgotten guest keeps historical requests for that thread separate", async () => {
  const f = companionFixture();
  try {
    f.seed("owner-key", at(1), "The brass key is in the mattress.", fact("mattress"));
    f.seed("owner-trust", at(2), "I trust you.");
    const before = await f.recall(question, at(3));
    expect(before.context).toContain("mattress");
    f.event("visitor", "I am a visitor.", at(4), { author_id: "visitor" });
    f.remove("visitor");
    for (const recorded_at of [before.recorded_at, undefined]) {
      const p = await f.recall(question, at(3), { recorded_at, conversation_scope: "agent" });
      expect(p.retrieval.conversation_scope).toBe("thread");
      expect(p.memories).toEqual([]);
      expect(p.companion?.grounding.sources).toEqual([]);
    }
  } finally { f.store.close(); }
});

test("guest arrival while waiting for an embedding narrows the resumed request", async () => {
  const waiting = Promise.withResolvers<void>();
  const f = companionFixture(":memory:", {
    ...offline,
    async embed() { await waiting.promise; throw new Error("Synthetic unavailable transport"); },
  });
  try {
    f.seed("owner-key", at(1), "The brass key is in the mattress.", fact("mattress"));
    const pending = f.recall(question, at(3), { embedding_wait_ms: 2000 });
    f.event("arrival", "I am a visitor.", at(2), { author_id: "visitor" });
    waiting.resolve();
    const p = await pending;
    expect(p.retrieval).toMatchObject({ conversation_scope: "thread", semantic_status: "embedding_failed" });
    expect(p.memories).toEqual([]);
  } finally { f.store.close(); }
});

test("guest arrival after fact selection aborts delivery and leaves no feedback receipt", async () => {
  const f = companionFixture();
  try {
    f.seed("owner-key", at(1), "The brass key is in the mattress.", fact("mattress"));
    // Lexical-only recall first yields while packing the selected fact.
    const pending = f.recall(question, at(3));
    f.event("arrival", "I am a visitor.", at(2), { author_id: "visitor" });
    await expect(pending).rejects.toMatchObject({ code: "memory_context_changed", retryable: true });
    expect(f.store.one("SELECT count(*) AS n FROM memory_recalls").n).toBe(0);
    expect((await f.recall(question, at(3))).memories).toEqual([]);
  } finally { f.store.close(); }
});

test("a local entity edge can retrieve local properties without following a private sibling", async () => {
  const f = companionFixture();
  try {
    f.seed("manager", at(1), "Lantern reports to Rowan.", { ...fact("Rowan", "Lantern", "reports_to"), object_entity: true }, guest);
    f.seed("private-job", at(2), "Rowan works at Twilight.", fact("Twilight", "Rowan", "works_at"));
    f.seed("kiln", at(3), "Rowan runs the kiln.", fact("the kiln", "Rowan", "runs"), guest);
    const p = await f.recall("Lantern", at(4), loft);
    expect(p.context).toContain("Rowan");
    expect(p.context).toContain("kiln");
    expect(JSON.stringify(p)).not.toMatch(/Twilight|private-job/);
  } finally { f.store.close(); }
});

test("off-thread properties cannot fill the graph expansion window ahead of local evidence", async () => {
  const f = companionFixture();
  try {
    f.seed("manager", at(1), "Lantern reports to Rowan.", { ...fact("Rowan", "Lantern", "reports_to"), object_entity: true }, guest);
    f.seed("kiln", at(2), "Rowan runs the kiln.", { ...fact("the kiln", "Rowan", "runs"), importance: 0.1 }, guest);
    const before = await f.recall("Lantern", at(4), loft);
    expect(before.context).toContain("the kiln");
    for (let i = 0; i < 15; i++) {
      f.seed("private-" + i, at(3), "Rowan runs branch " + i + ".", { ...fact("branch " + i, "Rowan", "runs"), importance: 0.9 });
    }
    expect((await f.recall("Lantern", at(4), loft)).context).toBe(before.context);
  } finally { f.store.close(); }
});

test("a private alias cannot silently replace the name in another speaker's fact", async () => {
  const f = companionFixture();
  try {
    f.seed("alias-private", at(1), "Ferna, also known as Pip, has a card.", {
      ...fact("card", "Ferna", "owns"), entity_aliases: [{ canonical: "Ferna", aliases: ["Pip"] }],
    });
    const local = f.seed("alias-loft", at(2), "Pip keeps the necklace in a piano.", fact("necklace in piano", "Pip"), guest);
    expect(f.store.one("SELECT subject FROM memories WHERE id=?",local.id).subject).toBe("Pip");
    expect((await f.recall("Ferna", at(3))).context).toContain("card");
    const p = await f.recall("Where is the necklace?", at(3), loft);
    expect(p.context).toContain("Pip");
    expect(JSON.stringify(p)).not.toMatch(/Ferna|alias-private/);
  } finally { f.store.close(); }
});

test("a local canonical name remains local even if the same alias has a guest meaning", async () => {
  const f = companionFixture();
  try {
    f.seed("visitor",at(1),"Pip is short for Joranda. She owns a card.", {
      ...fact("card","Joranda","owns"),entity_aliases:[{canonical:"Joranda",aliases:["Pip"]}],
    },guest);
    const local = f.seed("owner",at(2),"Pip keeps the necklace in a piano.",fact("necklace in piano","Pip"));
    expect(f.store.one("SELECT subject FROM memories WHERE id=?",local.id).subject).toBe("Pip");
    const p=await f.recall("Where is the necklace?",at(3));
    expect(p.context).toContain("Pip");
    expect(JSON.stringify(p)).not.toContain("Joranda");
    const sibling=f.seed("guest-again",at(3),"Pip's favorite dish is vegetable pie.",
      fact("vegetable pie","Pip","favorite_dish"),guest);
    expect(f.store.one("SELECT subject FROM memories WHERE id=?",sibling.id).subject).toBe("Joranda");
  } finally { f.store.close(); }
});

test("a correction can return the owner's current fact without revealing the guest claim it replaced", async () => {
  const f = companionFixture();
  try {
    const old = f.seed("guest-claim", at(1), "The stained glass came from Northport.", fact("Northport", "Stained glass", "came_from"), guest);
    f.seed("owner-fix", at(2), "The stained glass came from Paris.", {
      ...fact("Paris", "Stained glass", "came_from"), change: { type: "correction", target_ids: [old.id] },
    });
    for (const response_format of ["full", "native-v1"]) {
      const p = await f.recall("What about the stained glass?", at(4), { response_format });
      expect(p.context).toContain("Paris");
      expect(JSON.stringify(p)).not.toMatch(/Northport|guest-claim/);
      expect(JSON.stringify(p)).not.toContain(old.id);
    }
  } finally { f.store.close(); }
});

test("a private root or second support cannot escape through a local source citation", async () => {
  const f = companionFixture();
  try {
    f.seed("owner-private", at(1), "The wooden chest is in the portico.", fact("portico", "Wooden chest"));
    f.seed("loft-key", at(2), "The brass key is in the loft.", fact("loft"), {
      ...guest, evidence_root_ids: ["story:owner-private"],
    });
    f.seed("copied-owner", at(3), "The brass key is in the flour tin.", fact("flour tin"));
    f.seed("copied-loft", at(3), "The brass key is in the flour tin.", fact("flour tin"), guest);
    for (const response_format of ["full", "native-v1"]) {
      const p = await f.recall(question, at(4), { ...loft, response_format });
      expect(JSON.stringify(p)).not.toMatch(/owner-private|copied-owner|portico/);
    }
  } finally { f.store.close(); }
});

test("a guest-supported consolidation cannot become an owner memory through its local child", async () => {
  const f = companionFixture();
  try {
    const parent = f.seed("loft-parent", at(1), "The brass key is kept in the drum.", fact("drum"), guest);
    const child = f.seed("home-child", at(2), "The key is stored with the percussion instruments.", {
      ...fact("percussion instruments"), derived_from: [parent.id],
    }, assistant);
    const p = await f.recall(question, at(4));
    expect(JSON.stringify(p)).not.toMatch(/loft-parent|percussion instruments|drum/);
    expect(JSON.stringify(p)).not.toContain(parent.id);
    expect(p.memories.map(m => m.id)).not.toContain(child.id);
  } finally { f.store.close(); }
});

test("an assistant's earlier replies to the owner stay private if a guest arrives in that thread", async () => {
  const f = companionFixture();
  try {
    f.seed("owner-source", at(1), "I am anxious about my old neighbor finding my brass key.");
    const reply = { ...assistant, causal_parent_ids: ["story:owner-source"] };
    f.seed("owner-reply", at(2), "The brass key is in the mattress.", fact("mattress"), reply);
    f.seed("owner-view", at(3), "I favor early starts because you can avoid your old neighbor.", {
      subject: "early starts", predicate: "agent_favors", object: "you can avoid your old neighbor",
    }, reply);
    const opinion = "What do you think of early starts?";
    expect((await f.recall(opinion, at(3))).agent_context).toContain("old neighbor");
    expect((await f.recall(question, at(3))).context).toContain("mattress");
    f.event("arrival", "A visitor is here.", at(4), { author_id: "visitor" });
    for (const q of [opinion, question]) {
      const p = await f.recall(q, at(5), { conversation_scope: "agent" });
      expect(p.retrieval.conversation_scope).toBe("thread");
      expect(JSON.stringify(p)).not.toMatch(/owner-source|owner-reply|owner-view|old neighbor|mattress/);
    }
  } finally { f.store.close(); }
});

for (const audience of ["guest", "owner"]) {
  test("an older " + audience + " fact survives more than two full windows of off-thread matches", async () => {
    const f = companionFixture();
    try {
      const place = "a red tin behind the heavy old piano in the apple orchard";
      const local = f.seed("local", at(1), "The brass key is in " + place + ".", fact(place), audience === "guest" ? guest : {});
      const read = () => f.recall(question, at(20), audience === "guest" ? loft : {});
      const before = await read();
      expect(before.context).toContain(place);
      const count = 2 * before.retrieval.candidate_limit_per_index + 1;
      for (let i = 0; i < count; i++) {
        f.seed("noise-" + i, at(2), "The brass key is in case " + i + ".", fact("case " + i), audience === "guest" ? {} : guest);
      }
      const after = await read();
      expect(after.context).toBe(before.context);
      expect(after.memories.map(m => m.id)).toEqual([local.id]);
    } finally { f.store.close(); }
  });
}
