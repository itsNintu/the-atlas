import { expect, test } from "bun:test";
import { readTurn } from "../src/companion-cues.ts";
import { historyFor } from "../src/companion-evidence.ts";
import { companionState } from "../src/companion-state.ts";
import { memoryTokens } from "../src/memory.ts";
import { assistant, at, companionFixture } from "./companion-fixture.ts";

const topic = "night trains";
const current = "What do you think about night trains?";
const timeline = "How has your view of night trains changed over time?";
const reason = (f: ReturnType<typeof companionFixture>, id: string, day: number, side: "favor" | "oppose",
    object: string, previous?: string, confidence = 0.9) =>
  f.seed(id, at(day), "I " + side + " night trains because " + object + ".", {
    subject: topic, predicate: "agent_" + side + "s", object, confidence,
    ...(previous ? { change: { type: "state_change", target_ids: [previous] } } : {}),
  }, assistant);

test("a change of mind cites the explicit replacement even when a stronger reason supports the same side", async () => {
  const f = companionFixture();
  try {
    const old = reason(f, "first", 1, "oppose", "the shared cabins lack privacy");
    const linked = reason(f, "changed", 3, "favor", "the new private cabins are quiet", old.id);
    const extra = reason(f, "other", 6, "favor", "we save a night of lodging", undefined, 0.99);
    const ordinary = (await f.state(current)).opinions[0];
    expect(ordinary.basis[0].source.memory_id).toBe(extra.id);
    for (const query of [timeline, "Have you changed your mind about night trains?"]) {
      const packet = await f.recall(query);
      const view = packet.companion!.opinions[0];
      expect(view.basis[0].source.memory_id).toBe(linked.id);
      expect(packet.companion?.earlier_opinions?.[0].replaced_by).toEqual(view.basis[0].source);
      expect(view.evidence).toEqual(ordinary.evidence);
      expect(view.lean).toBe(ordinary.lean);
      expect(packet.agent_context).toContain(linked.decision.object!);
      expect(packet.agent_context).not.toContain(extra.decision.object!);
    }
    f.remove("changed");
    const after = await f.recall(timeline);
    expect(after.companion?.earlier_opinions).toBeUndefined();
    expect(after.agent_context).not.toContain(linked.decision.object!);
  } finally { f.store.close(); }
});

test("two independent changes on one side cannot detach a past reason from its own replacement", async () => {
  const f = companionFixture();
  try {
    const a = reason(f, "a", 1, "oppose", "the stations close early");
    reason(f, "b", 2, "favor", "the station now stays open", a.id);
    const c = reason(f, "c", 3, "oppose", "there is no room for bikes");
    const d = reason(f, "d", 4, "favor", "a bike carriage is available", c.id);
    const packet = await f.recall(timeline);
    const { opinions, earlier_opinions } = packet.companion!;
    expect(opinions[0].basis.map(b => b.source.memory_id)).toEqual([d.id]);
    expect(earlier_opinions?.map(p => p.source.memory_id)).toEqual([c.id]);
    expect(packet.agent_context).not.toContain(a.decision.object!);
    expect(packet.agent_context).toContain(c.decision.object!);
  } finally { f.store.close(); }
});

// Present-day requests can ask for two reasons. Retrospectives normally
// request one. Exercise the combined projection explicitly.
test("a required successor leaves room for the strongest distinct argument on its side", () => {
  const f = companionFixture();
  try {
    const a = reason(f, "first", 1, "oppose", "the cabins lack privacy");
    const b = reason(f, "changed", 2, "favor", "private cabins are available", a.id, 0.6);
    const c = reason(f, "best", 3, "favor", "travelers avoid a hotel bill", undefined, 1);
    const d = reason(f, "against", 4, "oppose", "the station is far from town");
    const history = () => historyFor(f.memory, f.actor, {workspace:f.actor.workspace_id, agent:"wren",
      thread:"home", validAt:at(20), recordedAt:"9999-12-31T23:59:59.999Z", query:timeline}, true);
    const project = () => {
      const rows = history();
      const two = companionState(rows, readTurn(timeline), at(20), 2);
      const ordinary = companionState({...rows, earlier:undefined}, readTurn(current), at(20));
      const view = two.opinions[0];
      expect(view.basis.filter(p=>p.side==="for").map(p=>p.source.memory_id)).toEqual([b.id,c.id]);
      expect(view.basis.filter(p=>p.side==="against").map(p=>p.source.memory_id)).toEqual([d.id]);
      expect(two.earlier_opinions?.[0].replaced_by).toEqual(view.basis[0].source);
      expect(view.evidence).toEqual(ordinary.opinions[0].evidence);
      expect(view.lean).toEqual(ordinary.opinions[0].lean);
      return view.evidence;
    };
    const initial = project();
    reason(f, "repeat", 1, "favor", "Private cabins are available", undefined, 0.5);
    expect(project()).toEqual(initial);
    reason(f, "third", 5, "favor", "the crew can rest", undefined, 0.7);
    expect(project().for).toBeGreaterThan(initial.for);
    // A more confident repeat can affect the weight once. Its wording
    // cannot take a second slot or replace the witness of the change.
    reason(f, "newer", 7, "favor", "Private cabins are available", undefined, 1);
    project();
  } finally { f.store.close(); }
});

test("a distant successor keeps its own age alongside a current argument and counterargument", async () => {
  const f = companionFixture();
  try {
    const prior = reason(f, "prior", 1, "favor", "travelers can sleep on board");
    const old = reason(f, "change", 2, "oppose", "the old cabins are noisy", prior.id);
    const live = reason(f, "live", 3000, "oppose", "the station has no lift");
    const counter = reason(f, "counter", 3001, "favor", "people can travel after work");
    const packet = await f.recall(timeline, at(3010));
    const ordinary = await f.state(current, at(3010));
    const view = packet.companion!.opinions[0];
    expect(view.view).toBe("mixed");
    expect(view.evidence).toEqual(ordinary.opinions[0].evidence);
    expect(view.basis.filter(p=>p.side==="against")).toMatchObject([
      {source:{memory_id:old.id}, distant:true}, {source:{memory_id:live.id}, distant:false}]);
    expect(view.basis.find(p=>p.side==="for")?.source.memory_id).toBe(counter.id);
    expect(packet.agent_context).toContain('"older_against":"'+old.decision.object+'"');
    expect(packet.agent_context).toContain('"against":"'+live.decision.object+'"');
    for (const token_budget of [0,1,40,72,90,packet.tokens_used-1,packet.tokens_used]) {
      const p = await f.recall(timeline,at(3010),{token_budget});
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      expect(p.tokens_used).toBeLessThanOrEqual(token_budget);
      for (const row of [prior,old,live,counter])
        expect(p.agent_context!.includes(row.decision.object!)).toBe(p.companion?.response.opinions_included===1);
    }
    f.remove("live");
    const next = await f.state(timeline, at(3010));
    expect(next.opinions[0]).toMatchObject({view:"favor"});
    expect(next.opinions[0].basis.find(p=>p.side==="against")?.distant).toBe(true);
    expect(JSON.stringify(next)).not.toContain(live.id);
  } finally { f.store.close(); }
});

test("a later witness of the same memory cannot take credit for a change from another thread", async () => {
  const f = companionFixture();
  try {
    const first = reason(f,"prior",1,"oppose","the cabins lack privacy");
    const object = "the new cabins have doors";
    const speech = "I favor night trains because "+object+".";
    const claim = {subject:topic, predicate:"agent_favors", object, valid_from:at(2)};
    const change = f.seed("change",at(2),speech,{...claim,change:{type:"state_change",target_ids:[first.id]}},
      {...assistant,thread_id:"away"});
    const repeat = f.seed("repeat",at(3),speech,claim,assistant);
    expect(change.id).toBe(repeat.id);
    const all = await f.state(timeline);
    expect(all.earlier_opinions?.[0].replaced_by).toMatchObject({event_id:"change",revision:1});
    expect(all.opinions[0].basis.map(b=>b.source)).toEqual([all.earlier_opinions![0].replaced_by]);
    const thread = await f.recall(timeline,at(10),{conversation_scope:"thread"});
    expect(thread.companion?.opinions[0].basis[0].source.event_id).toBe("repeat");
    expect(thread.companion?.earlier_opinions).toBeUndefined();
    expect(thread.agent_context).not.toContain(first.decision.object!);
    f.remove("change");
    expect((await f.state(timeline)).earlier_opinions).toBeUndefined();
    expect((await f.state(current)).opinions[0].view).toBe("mixed");
  } finally { f.store.close(); }
});

test("several distant reasons still carry residual weight but cannot make a side current", async () => {
  const f = companionFixture();
  try {
    reason(f,"one",1,"favor","travelers can sleep on board");
    reason(f,"two",2,"favor","cyclists can take their bikes");
    reason(f,"three",3,"favor","the cabins have a sea view");
    const read = async (day:number) => (await f.state(current,at(day))).opinions[0];
    expect((await read(10)).view).toBe("favor");
    const old = await read(1750);
    expect(old).toMatchObject({view:"unsettled",basis:[{distant:true}]});
    expect(old.lean).toBeGreaterThan(0.08);
    reason(f,"four",4,"oppose","the old station closes early");
    reason(f,"five",5,"oppose","there is no step free access");
    expect((await read(10)).view).toBe("mixed");
    expect((await read(1750)).view).toBe("unsettled");
    reason(f,"new",1749,"oppose","the train skips the capital");
    const next = await read(1750);
    expect(next.view).toBe("oppose");
    expect(next.basis.find(p=>p.side==="for")?.distant).toBe(true);
  } finally { f.store.close(); }
});
