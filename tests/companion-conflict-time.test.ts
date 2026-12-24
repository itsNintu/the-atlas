import { expect, setSystemTime, test } from "bun:test";
import { memoryGraph } from "../src/memory-graph.ts";
import { assistant, at, companionFixture } from "./companion-fixture.ts";

const subject = "night trains";
const question = "What do you think about night trains?";
const timeline = "How has your view of night trains changed over time?";
const favor = { subject, predicate: "agent_favors", object: "we save a night of lodging" };
const oppose = { subject, predicate: "agent_opposes", object: "late boarding excludes early risers" };
const renewed = { ...favor, object: "the new carriages have reclining seats" };
const first = "I favor night trains because " + favor.object + ".";
const second = "I oppose night trains because " + oppose.object + ".";
const third = "I favor night trains because " + renewed.object + ".";

// Keep recorded times distinct even if two synchronous writes share a clock tick.
function recorded<T>(day: number, write: () => T) {
  setSystemTime(new Date(at(day)));
  try { return write(); } finally { setSystemTime(); }
}

test("a dispute needs both witnesses at the requested valid and recorded times, in either delivery order", async () => {
  for (const reverse of [false, true]) {
    const f = companionFixture();
    try {
      const prior = recorded(10, () => reverse
        ? f.seed("con", at(3), second, { ...oppose, valid_to: at(6) }, assistant)
        : f.seed("pro", at(1), first, favor, assistant));
      const change = { type: "conflict" as const, target_ids: [prior.id] };
      recorded(11, () => reverse
        ? f.seed("pro", at(1), first, { ...favor, change }, assistant)
        : f.seed("con", at(3), second, { ...oppose, change, valid_to: at(6) }, assistant));
      const view = async (day: number, known = 11) =>
        (await f.state(question, at(day), { recorded_at: at(known) })).opinions[0];
      const only = { view: "favor", disputed: false, basis: [{ source: { event_id: "pro" } }] };
      expect(await view(2)).toMatchObject(only);
      expect(await view(3, 10)).toMatchObject({ view: reverse ? "oppose" : "favor", disputed: false });
      expect(await view(3)).toMatchObject({ view: "mixed", disputed: true });
      expect(await view(6)).toMatchObject(only);
      f.remove("con");
      expect(await view(3)).toMatchObject(only);
    } finally { f.store.close(); }
  }
});

test("a corrected or withdrawn rival cannot dispute any interval, a changed rival only its former interval", async () => {
  for (const type of ["correction", "retraction", "state_change"] as const) {
    const f = companionFixture();
    try {
      const a = recorded(10, () => f.seed("pro", at(1), first, favor, assistant));
      const b = recorded(11, () => f.seed("con", at(3), second,
        { ...oppose, change: { type: "conflict", target_ids: [a.id] } }, assistant));
      recorded(12, () => f.seed("new", at(6), third,
        { ...renewed, change: { type, target_ids: [b.id] } }, assistant));
      const view = async (day: number, known = 12) =>
        (await f.state(question, at(day), { recorded_at: at(known) })).opinions[0];
      expect(await view(6, 11)).toMatchObject({ view: "mixed", disputed: true });
      expect((await view(4)).disputed).toBe(type === "state_change");
      expect(await view(6)).toMatchObject({ view: "favor", disputed: false });
      f.remove("new");
      expect(await view(6)).toMatchObject({ view: "mixed", disputed: true });
    } finally { f.store.close(); }
  }
});

test("a later retelling cannot outvote its original or count as a second stage before a change of mind", async () => {
  const f = companionFixture();
  try {
    const prior = f.seed("first", at(1), first, favor, assistant);
    const object = "we avoid paying for a hotel";
    const retold = f.seed("retold", at(3), "I favor night trains because " + object + ".",
      { ...favor, object, valid_from: at(1) }, assistant);
    f.worker.applyReconciliation({ id: retold.receipt.job_id }, retold.e, retold.id,
      { index: 0, duplicate_ids: [prior.id] }, [{ id: prior.id, ...prior.decision }]);
    f.seed("changed", at(6), second, { ...oppose,
      change: { type: "state_change", target_ids: [prior.id, retold.id] } }, assistant);
    const priorEvents = async () => (await f.state(timeline)).earlier_opinions?.map(p => p.source.event_id);
    expect((await f.state(question, at(2))).opinions[0].basis[0].source.event_id).toBe("first");
    expect(await priorEvents()).toEqual(["retold"]);
    f.remove("retold");
    expect(await priorEvents()).toEqual(["first"]);
  } finally { f.store.close(); }
});

test("a dispute still open immediately before a handover cannot be narrated as a settled predecessor", async () => {
  const f = companionFixture();
  try {
    const a = f.seed("pro", at(1), first, favor, assistant);
    const b = f.seed("con", at(3), second, { ...oppose, change: { type: "conflict", target_ids: [a.id] } }, assistant);
    f.seed("new", at(6), third, { ...renewed, change: { type: "state_change", target_ids: [a.id, b.id] } }, assistant);
    const p = await f.recall(timeline, at(6));
    expect(p.companion?.earlier_opinions).toBeUndefined();
    expect(p.agent_context).not.toContain(favor.object);
    expect(p.agent_context).not.toContain(oppose.object);
    f.remove("con");
    expect((await f.state(timeline, at(6))).earlier_opinions?.map(p => p.source.memory_id)).toEqual([a.id]);
  } finally { f.store.close(); }
});

test("ordinary recall and graph mark only overlapping claims disputed and retain the recorded change audit", async () => {
  const f = companionFixture();
  try {
    const claim = { kind: "assertion" as const, subject: "Brass key", predicate: "stored_in" };
    const a = f.seed("desk", at(1), "The brass key is in the desk.", { ...claim, object: "desk" });
    f.seed("pocket", at(3), "The brass key is in the pocket.", { ...claim, object: "pocket", valid_to: at(6),
      change: { type: "conflict", target_ids: [a.id] } });
    for (const day of [2, 3, 6]) {
      const disputed = day === 3;
      const graph = memoryGraph(f.memory, f.actor, { agent_id: "wren", valid_at: at(day) });
      expect(graph.edges.map(e => e.status)).toEqual(disputed ? ["conflict", "conflict"] : ["active"]);
      expect(graph.changes.some(c => c.target_id === a.id && c.type === "conflict")).toBe(true);
      for (const response_format of ["full", "native-v1"]) {
        const packet = await f.recall("Where is the brass key?", at(day), { response_format });
        expect(packet.memories.map(m => m.conflict)).toEqual(disputed ? [true, true] : [false]);
        expect(packet.context.includes("conflicts with another record")).toBe(disputed);
      }
    }
  } finally { f.store.close(); }
});

test("a later witness with backdated validity cannot imply an earlier or off-thread disagreement", async () => {
  const f = companionFixture();
  try {
    const a = f.seed("pro", at(1), first, favor, assistant);
    const b = f.seed("con", at(3), second, { ...oppose, valid_from: at(1),
      change: { type: "conflict", target_ids: [a.id] } }, { ...assistant, thread_id: "elsewhere" });
    expect((await f.state(question, at(2))).opinions[0]).toMatchObject({ view: "favor", disputed: false });
    expect((await f.state(question, at(3))).opinions[0]).toMatchObject({ view: "mixed", disputed: true });
    for (const thread_id of ["home", "elsewhere"]) {
      const p = await f.recall(question, at(3), { conversation_scope: "thread", thread_id });
      expect(p.companion?.opinions[0]).toMatchObject({ view: thread_id === "home" ? "favor" : "oppose", disputed: false });
      expect(JSON.stringify(p)).not.toContain(thread_id === "home" ? b.id : a.id);
      expect(p.agent_context).not.toContain(thread_id === "home" ? oppose.object : favor.object);
    }
  } finally { f.store.close(); }
});

test("a handover before the original observation keeps an unknown start and cannot manufacture an earlier view", async () => {
  const f = companionFixture();
  try {
    const claim = { kind: "assertion" as const, subject: "Brass key", predicate: "stored_in" };
    const a = f.seed("desk", at(9), "The brass key was kept in the desk.", { ...claim, object: "desk" });
    f.seed("pocket", at(10), "The brass key moved to the pocket on the fifth.", { ...claim, object: "pocket",
      valid_from: at(5), change: { type: "state_change", target_ids: [a.id] } });
    const p = await f.recall("Where was the brass key before?", at(11));
    expect(p.memories.find(m => m.id === a.id)).toMatchObject({
      valid_from: at(9), valid_to: at(5), historical_start_unknown: true, historical: true,
    });
    expect(p.context).toContain("unknown start");
    const old = f.seed("pro", at(9), first, favor, assistant);
    f.seed("con", at(10), second, { ...oppose, valid_from: at(5),
      change: { type: "state_change", target_ids: [old.id] } }, assistant);
    expect((await f.state(timeline, at(11))).earlier_opinions).toBeUndefined();
  } finally { f.store.close(); }
});

test("a restricted packet cannot identify an opponent from another thread", async () => {
  const f = companionFixture();
  try {
    const claim = { kind: "assertion" as const, subject: "Brass key", predicate: "stored_in" };
    const a = f.seed("elsewhere", at(1), "The brass key is in the pocket.", { ...claim, object: "pocket" },
      { thread_id: "away" });
    f.seed("local", at(3), "The brass key is in the desk.", { ...claim, object: "desk",
      change: { type: "conflict", target_ids: [a.id] } });
    const p = await f.recall("Where is the brass key?", at(5), { conversation_scope: "thread" });
    expect(p.memories).toMatchObject([{ object: "desk", conflict: false }]);
    expect(JSON.stringify(p)).not.toContain(a.id);
    expect(JSON.stringify(p)).not.toContain("pocket");
  } finally { f.store.close(); }
});

test("retiring a duplicate representation cannot settle an unresolved disagreement", async () => {
  const f = companionFixture();
  try {
    const a = f.seed("pro", at(1), first, favor, assistant);
    const b = f.seed("con", at(3), second, { ...oppose, change: { type: "conflict", target_ids: [a.id] } }, assistant);
    const object = "early risers miss the late boarding window";
    const retold = f.seed("retold", at(5), "I oppose night trains because " + object + ".",
      { ...oppose, object, valid_from: at(3) }, assistant);
    f.worker.applyReconciliation({ id: retold.receipt.job_id }, retold.e, retold.id,
      { index: 0, duplicate_ids: [b.id] }, [{ id: b.id, ...b.decision }]);
    const graph = memoryGraph(f.memory, f.actor, { agent_id: "wren", valid_at: at(6) });
    expect(graph.edges.map(e => e.status)).toEqual(["conflict", "conflict"]);
    expect((await f.state(question, at(6))).opinions[0]).toMatchObject({ view: "mixed", disputed: true });
    f.remove("retold");
    expect((await f.state(question, at(6))).opinions[0]).toMatchObject({ view: "mixed", disputed: true });
  } finally { f.store.close(); }
});
