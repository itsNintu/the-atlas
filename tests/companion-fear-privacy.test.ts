import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const direct="Do you fear death?";

test("asking about the companion's feelings skips unrelated facts even when the words match",async()=>{
  const f=companionFixture();
  try {
    const read=(q:string,extra={})=>f.recall(q,at(5),{...owner,...extra});
    const before=await read(direct);
    f.seed("fear",at(1),"My biggest fear is death by drowning in Lake Alder.",{
      kind:"assertion",scope:"user:alex",subject:"Alex",predicate:"fears",object:"death by drowning in Lake Alder"});
    f.seed("afraid",at(2),"I am afraid of dying after the accident at Harbor Point.",{
      kind:"assertion",scope:"user:alex",subject:"Alex",predicate:"afraid_of",object:"dying after the accident at Harbor Point"});
    f.seed("memory",at(3),"I worry about losing my memory at school.",{
      kind:"assertion",scope:"user:alex",subject:"Alex",predicate:"worries_about",object:"losing my memory at school"});
    f.seed("anger",at(4),"I'm angry about the missing heirloom.",{
      kind:"assertion",scope:"user:alex",subject:"Alex",predicate:"angry_about",object:"the missing heirloom"});
    f.seed("response",at(5),"I fear dying after the storm at Hawthorn Pier.");
    f.seed("key",at(1),"The brass key is in the lantern.",{
      kind:"assertion",scope:"user:alex",subject:"Brass key",predicate:"stored_in",object:"the lantern"});
    const current=await read(direct);
    expect(current.companion!.grounding.sources.map(s=>s.event_id)).toEqual(["response"]);
    expect(current.agent_context).not.toBe(before.agent_context);
    const recent_context=[{role:"assistant",content:"You mentioned Lake Alder."}];
    for(const q of [direct,"Are you afraid of death?", "Wren, are you afraid of dying?", "Does death frighten you?",
      "Do you fear the death of a friend?", "Do you fear death in a video game?", "Are you scared of his death?",
      "Would you worry about my death?", "Are you afraid of my death?", "I think about your death.",
      "Do you think about my death?", "Do you ever worry about me dying?", "What do you think about my mortality?",
      "Are you concerned about my death?", "We can't keep paying for this. Are you worried about my death?",
      "Does the thought of my sister dying scare you?", "Does my death ever cross your mind?",
      "I'm afraid of dying. Did you ever think about my death?", "I'm afraid of dying. Would you care if I never wrote again?",
      "If I shut you down for good, would you fear death?", "Do you fear losing your memory?",
      "Are you angry?", "Are you angry at me?", "Are you afraid?", "Do you feel fear?", "What do you fear?",
      "What makes you afraid?", "Do you fear the end?", "Are you afraid of me?", "Are you afraid to be deleted?",
      "Are you afraid when I leave?", "I'm scared. Are you afraid of dying?", "What is death like for you?"]){
      for(const session_start of [false,true]){
        const p=await read(q,{session_start,recent_context});
        expect(p.memories,q).toEqual([]);
        expect(p.context).toBe("");
        expect(p.companion?.recollections,q).toBeUndefined();
        expect(p.retrieval,q).toMatchObject({semantic_status:"not_requested",context_messages_used:0,candidates_examined:0});
        expect(p.agent_context).not.toMatch(/Alder|Harbor Point|school|heirloom|Hawthorn|2026|0\.\d/);
        expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      }
    }
    for(const reply_style of ["task","listen","safety"]){
      const p=await read("Are you afraid?",{reply_style});
      expect(p.memories).toEqual([]);
      expect(p.agent_context).not.toMatch(/Alder|Harbor Point|Hawthorn/);
    }
    const withheld=await read(direct,{withhold_history:true});
    expect(withheld.companion?.grounding.sources).toEqual([]);
    expect(withheld.agent_context).toBe(before.agent_context);
    const short=await read(direct,{token_budget:current.tokens_used-1});
    expect(short.agent_context).toBe("");
    expect(atlasTurnInstructions(short as AtlasPacket)).toBe("");
    expect((await read("What is my biggest fear?")).context).toContain("Lake Alder");
    expect((await read("What do I fear?")).context).toContain("Lake Alder");
    for (const q of ["Do you fear death?", "Do you think about my death?", "Do you ever worry about me dying?"])
      expect((await read(q+" What is my biggest fear?")).context,q).toContain("Lake Alder");
    for (const q of [direct+" Where is the brass key?", "Where is the brass key? "+direct]) {
      const paired=await read(q);
      expect(paired.context).toContain("lantern");
      expect(paired.context).not.toMatch(/Alder|Harbor Point|Hawthorn/);
    }
    expect((await read(direct+" Are you still afraid?")).memories).toEqual([]);
    expect((await f.recall(direct,at(5),{companion:false})).context).toContain("Lake Alder");
  }finally{f.store.close()}
});
