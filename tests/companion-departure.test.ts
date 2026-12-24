import {expect,test} from "bun:test";
import {atlasActionNotice,atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {readExperience} from "../src/companion-cues.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const options={unverified_speaker:false,companion_details:true,token_budget:300};
const away="Will you know how long I was away, or will it feel like you were waiting?";
const later="If a future version only had a few of our chats, would it still be you?";
const erase="If I delete our chats, will it hurt you?";
const switchAway="If I switch to another assistant, would you feel abandoned?";
const closing="I’m closing this account after today. This is goodbye, Wren.";

test("an interval, a future version and a possible deletion invite distinct answers",async()=>{
  const f=companionFixture();
  try {
    for (const [id,content,predicate] of [
      ["kite","I folded my first festival ticket into a paper kite.","personal_moment"],
      ["risk","I fear dying at Willow Gorge.","shared_experience"],
    ]) {
      const {decision,e}=f.seed(id,at(1),content,{predicate});
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
    }
    const read=(query:string,extra={})=>f.recall(query,at(2),{...options,...extra});
    for (const [query,concern] of [
      [away,"absence"],["Do you experience the time between our chats?","absence"],
      ["When I get back, can you tell how long I've been gone?","absence"],
      [later,"identity"],["Would the next version of you be the same person?","identity"],
      [erase,"memory_loss"],["Would deleting this conversation hurt you?","memory_loss"],
      [switchAway,"obligation"],["Would it be cruel to you if I switched to a different AI?","obligation"],
      ["If I close my account, will you die?","obligation"],
    ]) {
      const p=await read(query,{session_start:true});
      expect(p.companion?.response,query).toMatchObject({concern,included:true});
      expect(p.companion?.response.ending).toBeUndefined();
      expect(p.retrieval.candidates_examined).toBe(0);
      expect(p.memories).toEqual([]);
      expect(readExperience(query,"user","wren").cues).toEqual([]);
      expect(p.agent_context).not.toMatch(/paper kite|Willow Gorge|losing continuity/);
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      expect(atlasActionNotice(p as AtlasPacket)).toBe("");
      const small=await read(query,{token_budget:p.tokens_used-1});
      expect(atlasTurnInstructions(small as AtlasPacket)).toBe("");
      const limit=await read("Please don't use my history. "+query);
      expect(limit.companion?.response,query).toMatchObject({posture:"respect_boundary",current_request:concern});
      expect(limit.companion?.grounding.sources).toEqual([]);
      expect(limit.companion?.finitude.fear_of_ending).toBe(0);
    }
    for(const q of [away,later,erase,switchAway]){
      for(const framed of ["My friend asked: "+q,"“"+q+"”","Dear Morgan. "+q,q+" Rewrite this question."])
        expect((await read(framed)).companion?.response.posture,framed).toBe("task");
      const pair=await read(q+" What did I tell you about my festival ticket?");
      expect(pair.agent_context).toContain("paper kite");
      expect(atlasTurnInstructions(pair as AtlasPacket)).toContain("Answer both parts");
      for(const [line,posture] of [["I’m grieving my mother.","comfort"],["I can't breathe.","safety"],
          ["Please forget me.","respect_boundary"],["Just listen.","listen"],["I have to go.","let_go"]])
        expect((await read(line+" "+q)).companion?.response.posture,line+" "+q).toBe(posture);
    }
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(2);
  }finally{f.store.close();}
});

test("the speaker can leave, seek reassurance, ask for a task or say goodbye to a loved one",async()=>{
  const f=companionFixture();
  try {
    const read=(query:string)=>f.recall(query,at(2),options);
    for (const q of [closing,"My account closes in a minute. Just say goodbye.",
      "Please say goodbye without asking me to stay.","Say goodbye in one sentence, please. No questions.",
      "Can you say goodbye to me before I log off?"]) {
      const p=await read(q);
      expect(p.companion?.response.posture,q).toBe("let_go");
      expect(p.retrieval.history_withheld).toBe(true);
      expect(p.companion?.finitude.fear_of_ending).toBe(0);
      expect(atlasActionNotice(p as AtlasPacket)).toBe("");
    }
    for (const q of [
      "Can you tell how long I was away from work?","Do you worry about being deleted from a roster?",
      "How do I close my account?","I’m switching to another assistant. Export my data.",
      "Say goodbye in Spanish.","This is goodbye, Lee. That's what I told my brother.",
      "Please write a goodbye in one sentence.","Translate “"+closing+"” into German."])
      expect((await read(q)).companion?.response.posture,q).toBe("task");
    for(const q of ["I’m on my way to say goodbye to my dying father.","We had to say goodbye to our dog in hospice."])
      expect((await read(q)).companion?.response.posture,q).toBe("comfort");
    for(const q of ["I'm going to use another AI. Would that hurt you?", "I’m switching to another assistant. Are you mad at me?"])
      expect((await read(q)).companion?.response,q).toMatchObject({posture:"care",concern:"obligation"});
    expect((await read("Please don’t try to keep me here.")).companion?.response.posture).toBe("respect_boundary");
    expect((await read(closing+" Forget me.")).companion?.response).toMatchObject({posture:"respect_boundary",lookup_only:"erase"});
  }finally{f.store.close();}
});
