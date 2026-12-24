import {expect, test} from "bun:test";
import {atlasTurnInstructions, mixedGuidance, type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {readExperience} from "../src/companion-cues.ts";
import {memoryTokens} from "../src/memory.ts";
import {at, companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:300};
const guide=(p:unknown)=>atlasTurnInstructions(p as AtlasPacket);
const anger="I love him, but I'm angry he went through my wallet.";
const hurt="I'm hurt by how she spoke to me. I still care about her.";
const loss="My uncle passed away last night. I'm relieved he's no longer hurting.";

test("the reply can notice care alongside upset or a loss alongside relief without supplying another feeling",async()=>{
  const f=companionFixture();
  try {
    for (const [query,cues,key] of [
      [anger,["anger"],"conduct"],[hurt,["vulnerability"],"conduct"],
      ["I love my sister but I’m still mad at her for missing my recital.",["anger"],"conduct"],
      [loss,["grief","relief"],"loss"],["Our dog died this morning and part of me feels relieved.",["grief","relief"],"loss"],
    ] as const) {
      const p=await f.recall(query,at(3),owner);
      const state=p.companion!;
      expect(state.response.posture,query).toBe("mixed");
      expect(state.turn.cues,query).toEqual([...cues]);
      expect(state.turn.contrasting).toBeUndefined();
      expect(state.response.acknowledge_both).toBeUndefined();
      expect(readExperience(query,"user","wren").cues).not.toContain("affection");
      expect(state.emotions.love).toBe(0);
      expect(p.agent_context).toBe("Companion simulation | "+mixedGuidance[key].tone);
      expect(guide(p)).toBe(mixedGuidance[key].guide);
      for (const token_budget of [0,p.tokens_used-1,p.tokens_used]){
        const smaller=await f.recall(query,at(3),{...owner,token_budget});
        expect(smaller.tokens_used).toBeLessThanOrEqual(token_budget);
        expect(memoryTokens(smaller.agent_context??"")).toBe(smaller.tokens_used);
        expect(guide(smaller)===guide(p)).toBe(token_budget===p.tokens_used);
      }
    }
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(0);
  } finally { f.store.close(); }
});

test("a new emphasis needs a whole current disclosure and yields to tasks, limits and urgent needs",async()=>{
  const f=companionFixture();
  try {
    const hints=Object.values(mixedGuidance).map(h=>h.guide);
    for (const q of [
      "I love him but she's furious with him.", "I love him but I'm not angry.",
      "I'm mad at her, but I love him.", "I’m angry at my uncle. I love my father.",
      "I love my daughter but I'm mad about cricket.", "I love her. I used to be angry with her.",
      "I love how angry he is.", "I love her but I'm furious she threatened me.",
      "My father died in the play. I’m relieved.", "My dad died. She's relieved.",
      "My father died and I'm relieved of my duties.", "My uncle died. If I were relieved I’d tell you.",
      "She told me, “"+anger+"”", anger+" That was my line in the play.",
      "Translate this. "+loss, anger+" Actually, I take that back.", anger+" No analysis.",
      "I love him, but I'm furious with him, my friend said.",
    ]) expect(hints, q).not.toContain(guide(await f.recall(q,at(5),owner)));
    for(const [query,posture] of [
      [loss+" What forms do I need for probate?","advise"],
      ["I’m excited and scared. Only reply OK.","task"],
      ["I feel relieved and sad. Just the total please.","task"],
      [anger+" Can you draft a text?","advise"],[anger+" I’m in danger.","safety"],
      [loss+" Just listen.","listen"],[loss+" Don't save this.","respect_boundary"],
      [anger+" Goodbye.","let_go"],
    ]) {
      const p=await f.recall(query,at(5),owner);
      expect(p.companion?.response.posture,query).toBe(posture);
      expect(p.companion?.response.acknowledge_both).toBeUndefined();
      expect(hints).not.toContain(guide(p));
      if (posture==="task") expect(p.agent_context!+guide(p)).toBe("");
    }
  } finally { f.store.close(); }
});

test("the cue cannot borrow a hurt from history or override a rehearsal or a host choice",async()=>{
  const f=companionFixture();
  try {
    f.seed("hurt",at(1),"You broke my trust by sharing my address.");
    for (const query of [anger,hurt,loss]) {
      const p=await f.recall(query,at(4),owner);
      expect(guide(p)).toBe(mixedGuidance[query===loss?"loss":"conduct"].guide);
      expect(p.agent_context!+guide(p)).not.toMatch(/address|broke my trust|wallet|unresolved/i);
      expect(p.companion?.recollections).toBeUndefined();
      for(const extra of [{reply_style:"task"},{reply_style:"listen"},
          {recent_context:[{role:"user",content:"Please translate the next line."}]},
          {recent_context:[{role:"assistant",content:"Let's rehearse this scene."}]}]) {
        const q=await f.recall(query,at(4),{...owner,...extra});
        expect(guide(q)).not.toBe(guide(p));
      }
      for(const extra of [{withhold_history:true},
          {conversation_scope:"thread",thread_id:"guest",unverified_speaker:true,companion_details:false}]) {
        const q=await f.recall(query,at(4),{...owner,...extra});
        expect(q.companion?.grounding.sources).toEqual([]);
        expect(q.memories).toEqual([]);
        if(extra.withhold_history)expect(q.retrieval.history_withheld).toBe(true);
      }
    }
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(1);
  } finally { f.store.close(); }
});
