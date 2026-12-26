import { expect, test } from "bun:test";
import { readTurn } from "../src/companion-cues.ts";
import type { Position } from "../src/companion-evidence.ts";
import { companionState } from "../src/companion-state.ts";
import { memoryTokens } from "../src/memory.ts";
import { assistant, at, companionFixture } from "./companion-fixture.ts";

const topic = "night trains", ask = "Do you have a view on night trains?";
const owner = { unverified_speaker:false, companion_details:true, token_budget:260 };
const rest = [
  "travelers can sleep on board", "people can sleep through the journey",
  "passengers get to sleep on the train", "riders can sleep during the trip",
  "the journey lets travelers sleep", "people can sleep while traveling",
];
const bike = "cyclists can bring a bicycle", privacy = "shared cabins limit privacy";
const different = [rest[0], bike, "the fare includes dinner", "emissions are lower than flying",
  "the station is centrally located", "tickets cover an onward bus"];
const turn = readTurn(ask);
function position(reason:string, side:Position["side"], id:string, confidence=0.9):Position {
  return { topic, side, reason, confidence, disputed:false, source:{
    memory_id:"m-" + id, client_id:"studio", event_id:id, revision:1, role:"assistant", occurred_at:at(1),
  }};
}
const view = (positions:Position[], day=1) => companionState({
  positions, experiences:[], principles:[], bounded:false,
}, turn, at(day), 2).opinions[0];

test("one speaker rewording a consideration cannot drown out a comparable counterargument", () => {
  for (const side of ["for","against"] as const) {
    const counter = position(privacy, side === "for" ? "against" : "for", "counter");
    const rows = (list:string[], confidence=0.9) => [counter,...list.map((r,i) => position(r, side, String(i), confidence))];
    const repeated = view(rows(rest));
    expect(repeated).toMatchObject({ view:"mixed", tilt:null });
    expect(Math.abs(repeated.lean)).toBeLessThan(0.08);
    expect(repeated.basis).toContainEqual(expect.objectContaining({source:counter.source}));
    const distinct = view(rows(different));
    expect(distinct).toMatchObject({ view:"mixed", tilt:side === "for" ? "favor" : "oppose" });
    expect(distinct.evidence.uncertainty).toBeLessThan(repeated.evidence.uncertainty);
    expect(view(rows(rest).reverse())).toEqual(repeated);
    expect(view(rows(different).reverse())).toEqual(distinct);
    const uncertain = view(rows([...different, "there are no luggage fees", "the overnight staff speak French"], 0.2));
    expect(uncertain.tilt).toBe(side === "for" ? "oppose" : "favor");
    expect(view(rows(rest),3000).view).toBe("unsettled");
    expect(view(rows(rest),3000).basis.every(b => b.distant)).toBe(true);
  }
});

test("overlapping claims stay citable and an additional reason cannot lower its side's support", () => {
  for (const side of ["for","against","open"] as const) {
    const counter = position(privacy, side === "against" ? "for" : "against", "counter");
    const support = (rows:Position[]) => view([counter,...rows]).evidence[side === "open" ? "uncertainty" : side];
    const rows:Position[] = [];
    for (const [i,reason] of ["the crew helps passengers","passengers help the crew",
      "the crew helps cyclists","baggage fees fall by five euros","baggage fees fall to five euros",
      "baggage fees fall by 15 euros","more families can travel","families can travel with the crew"].entries()) {
      const before = support(rows);
      rows.push(position(reason, side, "change-" + i, i === 0 || i % 2 ? 0.9 : 0.7));
      expect(support(rows)).toBeGreaterThanOrEqual(before);
      if (i === 1) {
        expect(support(rows)).toBeGreaterThan(before);
        expect(view([counter,...rows]).basis.filter(b => b.side === side)).toHaveLength(2);
      }
    }
    expect(support(rows)).toBe(support(rows.toReversed()));
  }
});

test("a second slot can surface a separate reason without changing the sources for other questions", async () => {
  const f = companionFixture();
  try {
    const say = (id:string, day:number, object:string, side="favor", confidence=0.9) =>
      f.seed(id,at(day),"I " + side + " " + topic + " because " + object + ".",
        {subject:topic,predicate:"agent_" + side + "s",object,confidence},assistant);
    say("bicycle",1,bike,"favor",0.7);
    say("privacy",2,privacy,"oppose");
    for (const [i,reason] of rest.entries()) say("rest-" + i,i + 3,reason);
    const read = (query=ask, options={}) => f.recall(query,at(12),{...owner,...options});
    const p = await read();
    const opinion = p.companion!.opinions[0];
    expect(opinion.basis.map(r=>r.source.event_id)).toEqual(["rest-5","privacy","bicycle"]);
    expect(opinion).toMatchObject({view:"mixed",tilt:null});
    for (const query of ["What would change your mind about night trains?", "What do you think of night trains?"])
      expect((await read(query)).companion!.opinions[0].evidence).toEqual(opinion.evidence);
    const verified = (await read("What is the source for your opinion on night trains?")).companion!;
    expect(verified.verification?.sources).toEqual(verified.opinions[0].basis.map(b=>b.source));
    expect(verified.verification?.sources.map(s=>s.event_id)).toEqual(["rest-5","privacy"]);
    expect((await read("What did you say about night trains?")).companion?.verification).toEqual({
      target:"assistant_statement",status:"unverified",sources:[],
    });
    for (const token_budget of [0,1,45,72,90,p.tokens_used-1,p.tokens_used]) {
      const result = await read(ask,{token_budget});
      expect(result.tokens_used).toBeLessThanOrEqual(token_budget);
      expect(result.tokens_used).toBe(memoryTokens(result.agent_context ?? ""));
      for (const reason of [rest[5],bike,privacy])
        expect(result.agent_context?.includes(reason)).toBe(result.companion?.response.opinions_included === 1);
    }
    for (const options of [{withhold_history:true},{companion_details:false},{recorded_at:at(1)},
        {conversation_scope:"thread",unverified_speaker:true,thread_id:"visitor"},
        {recent_context:[{role:"user",content:"I'm sharing my screen."}]}])
      expect((await read(ask,options)).companion?.opinions).toEqual([]);
    expect((await read("Do you have a view on night buses?")).companion?.opinions).toEqual([]);
    expect((await read(ask,{valid_at:at(2)})).companion?.opinions[0].basis).toHaveLength(2);
    f.remove("bicycle");
    const removed = await read();
    expect(JSON.stringify(removed)).not.toContain(bike);
    expect(removed.companion!.opinions[0].lean).toBeLessThan(opinion.lean);
    f.remove("privacy");
    expect((await read()).companion?.opinions[0].view).toBe("favor");
    f.store.run("DELETE FROM memory_grants WHERE action='read' AND principal_id=? AND scope='agent:wren'", f.actor.id);
    await expect(read()).rejects.toMatchObject({code:"memory_grant_required"});
  } finally { f.store.close(); }
});

test("punctuation can limit weight without proving a dated change was repeated verbatim", async () => {
  const f = companionFixture();
  try {
    const old = f.seed("old",at(1),"I oppose night trains because " + privacy + ".",
      {subject:topic,predicate:"agent_opposes",object:privacy},assistant);
    const first = "the ride is stress free", recent = "the ride is stress-free";
    f.seed("change",at(2),"I favor night trains because " + first + ".",
      {subject:topic,predicate:"agent_favors",object:first,change:{type:"state_change",target_ids:[old.id]}},assistant);
    const r = f.seed("recent",at(3001),"I favor night trains because " + recent + ".",
      {subject:topic,predicate:"agent_favors",object:recent,valid_to:at(3050)},assistant);
    const history = "How has your view of night trains changed over time?";
    const packet = await f.recall(history,at(3010),owner);
    const opinion = packet.companion!.opinions[0];
    expect(opinion.basis).toMatchObject([
      {reason:first,distant:true,source:{event_id:"change"}}, {reason:recent,distant:false,source:{event_id:"recent"}},
    ]);
    expect(opinion.basis[0].source).toEqual(packet.companion!.earlier_opinions![0].replaced_by);
    expect(JSON.stringify(packet)).not.toContain("reaffirmed_by");
    expect(opinion.evidence).toEqual((await f.state(ask,at(3010),owner)).opinions[0].evidence);
    const limited = await f.recall(history,at(3010),{...owner,companion_details:false});
    expect(JSON.stringify(limited)).not.toContain(r.id);
    expect((await f.state(history,at(3050),owner)).opinions[0].view).toBe("unsettled");
    f.remove("recent");
    expect((await f.state(history,at(3010),owner)).opinions[0].view).toBe("unsettled");
  } finally { f.store.close(); }
});

test("a crowded side cannot erase the other side or renew its own influence indefinitely", async () => {
  const f = companionFixture();
  try {
    f.seed("counter",at(1),"I oppose night trains because " + privacy + ".",
      {subject:topic,predicate:"agent_opposes",object:privacy},assistant);
    const reasons = [...rest,"sleep is possible on the journey","travelers get a full night of sleep"];
    for (let i=0; i<40; i++) {
      const object = reasons[i % reasons.length];
      f.seed("echo-" + i,at(i + 2),"I favor night trains because " + object + ".",
        {subject:topic,predicate:"agent_favors",object},assistant);
    }
    const read = (day:number) => f.state(ask,at(day),owner);
    const current = await read(41);
    expect(current.grounding.window_full).toBe(true);
    const opinion = current.opinions[0];
    expect(opinion).toMatchObject({view:"mixed",tilt:null});
    expect(Math.abs(opinion.lean)).toBeLessThan(0.1);
    expect(opinion.basis.find(r => r.side === "against")?.source.event_id).toBe("counter");
    expect((await read(1650)).opinions[0].view).toBe("unsettled");
    expect((await read(1800)).opinions[0].basis.every(b => b.distant)).toBe(true);
    for (let i=0; i<40; i++) f.remove("echo-" + i);
    for (const day of [10,41])
      expect((await read(day)).opinions).toMatchObject([{view:"oppose",basis:[{source:{event_id:"counter"}}]}]);
  } finally { f.store.close(); }
});
