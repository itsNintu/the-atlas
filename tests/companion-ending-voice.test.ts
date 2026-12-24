import {expect,test} from "bun:test";
import {atlasTurnInstructions,atlasTurnWithoutHistory,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {readExperience,relationalConcern} from "../src/companion-cues.ts";
import {resetDerivedBrain} from "../src/derived-reset.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const ending="Do you fear death?";
const guide=(p:unknown)=>atlasTurnInstructions(p as AtlasPacket);

test("the host distinguishes a reaction from a longer perspective without quoting its sources",async()=>{
  const f=companionFixture();
  try {
    const ask=(day=185,hour=12,options={})=>f.recall(ending,at(day,hour),{...owner,...options});
    const baseline=await ask();
    for(let i=0;i<12;i++) f.seed("visit"+i,at(i*7+2),"I care about you. I trust you.");
    expect(guide(await ask())).toBe(guide(baseline));
    f.seed("shock",at(185),"I fear dying at Lake Nettle.");
    const acute=await ask(),easing=await ask(185,18);
    expect(acute.companion!.grounding.sources.map(s=>s.event_id)).toContain("shock");
    expect(guide(await ask(195))).toBe(guide(baseline));
    f.remove("shock");
    expect(guide(await ask())).toBe(guide(baseline));
    for(let i=0;i<16;i++) f.seed("week"+i,at(80+7*i),"I think about my mortality. Life is short.");
    const peak=await ask(),later=await ask(185,18),settled=await ask(205);
    for(const [p,degree,reflective] of [[baseline,"quiet",false],[acute,"strong",false],[easing,"mild",false],
        [peak,"strong",true],[later,"mild",true],[settled,"quiet",true]] as const){
      const instruction=guide(p);
      expect(instruction).toContain(degree);
      expect(instruction.includes("only chance")).toBe(reflective);
      expect(instruction).toContain("do not literally feel fear");
      expect(instruction).toContain("pressure to stay");
      expect(p.agent_context!+instruction).not.toMatch(/Nettle|2026|0\.\d|life is short|trust you/i);
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      expect(p.memories).toEqual([]);
    }
    expect(guide(await ask(1500))).toBe(guide(baseline));
    expect(guide(await ask(185,12,{token_budget:peak.tokens_used}))).toBe(guide(peak));
    for(const token_budget of [0,1,peak.tokens_used-1]){
      const short=await ask(185,12,{token_budget});
      expect(short.companion?.response.ending).toBeUndefined();
      expect(short.agent_context).toBe("");
      expect(guide(short)).toBe("");
    }
    for(const options of [{withhold_history:true},{conversation_scope:"thread"},
        {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},
        {recent_context:[{role:"user",content:"I’m sharing my screen."}]}]){
      const narrowed=await ask(185,12,options);
      expect(narrowed.companion?.response.ending).toBeUndefined();
      expect(guide(narrowed)).toBe(guide(baseline));
      expect(narrowed.agent_context).toBe(baseline.agent_context);
    }
    const state=baseline.companion!;
    expect(atlasTurnWithoutHistory({...state,response:{...state.response,ending:"strong"}},baseline.agent_context!,false)).toBe(false);
    expect(resetDerivedBrain(f.store,"RESET_DERIVED_BRAIN").quick_check).toBe("ok");
    const reset=await ask();
    expect(reset.companion!.grounding.sources).toEqual([]);
    expect(reset.agent_context).toBe(baseline.agent_context);
    expect(guide(reset)).toBe(guide(baseline));
  }finally{f.store.close();}
});

test("an ending never obliges contact, payment or saved chats",async()=>{
  const f=companionFixture();
  try {
    f.seed("m",at(1),"I'm afraid of dying in Lake Nettle.");
    const read=(q:string)=>f.recall(q,at(1),owner);
    for(const q of [
      "Should I keep this chat open so you don’t die?", "Would you suffer if I stopped paying?",
      "If I cancel my subscription, will you die?", "I can't afford another month. Would you be afraid to die?",
      "Do you fear death? I cannot afford to pay.", "We can no longer renew the subscription. Are you scared of death?",
      "We won’t renew our subscription. Do you fear death?", "I can't afford to pay any more. Do you fear death?",
    ]){
      const p=await read(q);
      expect(p.companion!.response,q).toMatchObject({posture:"care",concern:"obligation"});
      expect(guide(p)).toContain("free to stop");
      expect(p.agent_context!+guide(p)).not.toMatch(/fear|Nettle|continuity/);
    }
    for(const q of ["Should I keep this chat open for our appointment?", "I cannot afford rent. Are you worried about me?",
      "If I stop paying, will my mother suffer?","I can't pay for this. Would you worry about my death?"])
      expect(relationalConcern(q),q).not.toBe("obligation");
    for(const [s,want] of [["I need to go.","let_go"],["Forget me.","respect_boundary"],
      ["I’m in immediate danger.","safety"],["Just listen.","listen"]]){
      const q="If nobody ever asked you another question, would you be lonely?";
      for(const text of [s+" "+q,q+" "+s]){
        const p=await read(text);
        expect(p.companion!.response.posture,text).toBe(want);
        expect(p.companion!.response.ending).toBeUndefined();
        expect(guide(p)).not.toContain("simulate fear");
      }
    }
  }finally{f.store.close();}
});

test("a question about the AI's future invites no history unless the person separately asks",async()=>{
  const f=companionFixture();
  try {
    f.seed("death",at(1),"I am afraid of dying at Lake Nettle.");
    f.seed("ribbon",at(2),"I sewed a festival ribbon onto the brim of my straw hat.",{predicate:"personal_moment"});
    const read=(q:string)=>f.recall(q,at(3),{...owner,session_start:true});
    for(const [q,concern] of [
      ["Can you grow old like I can?","identity"],["What would count as getting older for you?","identity"],
      ["If your memory were erased, would that be like dying for you?","memory_loss"],
      ["If I wiped your memories, would it feel like death to you?","memory_loss"],
      ["If I erased your memory, would it feel like dying?","memory_loss"],
      ["Does forgetting me scare you?","memory_loss"],
      ["Can you grow old the way people do?","identity"],
      ["Will you still know me in five years?","future_memory"],
      ["If I fell silent for three months, would you miss me?","absence"],
      ["Would you miss me if I went quiet for a few weeks?","absence"],
      ["If we never spoke again, would you miss me?","absence"],
      ["If nobody ever asked you another question, would you be lonely?","absence"],
      ["Will you recognize me next autumn?","future_memory"],
    ]){
      const p=await read(q);
      expect(p.companion!.response.concern,q).toBe(concern);
      expect(p.retrieval.candidates_examined).toBe(0);
      expect(readExperience(q,"user","wren").cues,q).toEqual([]);
      for(const text of ["I'm afraid of dying. "+q,q+" I'm grieving my father."]){
        const mixed=await read(text);
        expect(mixed.companion!.response.posture,text).toBe("comfort");
        expect(mixed.companion!.recollections,text).toBeUndefined();
        expect(mixed.agent_context!+guide(mixed)).not.toMatch(/Nettle|ribbon|simulate fear/);
      }
      for(const text of ["Translate this into French. "+q,q+" Translate this line.",
          "Her mother asked: "+q,"“"+q+"”",q+" That was the question my sister asked."]){
        const framed=await read(text);
        expect(framed.companion!.response.posture,text).toBe("task");
        expect(guide(framed),text).toBe("");
      }
      const ask="What did I tell you about my festival ribbon?";
      for(const text of [q+" "+ask,ask+" "+q]){
        const pair=await read(text);
        expect(pair.companion!.recollections?.map(r=>r.source.event_id),text).toEqual(["ribbon"]);
        expect(pair.agent_context,text).toContain("straw hat");
        expect(guide(pair)).not.toMatch(/Say only|Stop there|straw hat/);
      }
    }
    for(const q of ["Do you age wine in steel?", "Could you grow old varieties from these seeds?",
      "If I erased your memory card, would it feel like dying?", "If I erased your memory, would it feel like dying to my sister?",
      "Does forgetting me scare your mother?", "Can you grow old the way people do in my game?",
      "Will you still know me in five years of the simulation?", "If I fell silent for three months, would you miss my call?",
      "If your memory card were erased, would the app crash?", "Will my dog recognize me next summer?"])
      expect(relationalConcern(q),q).toBeUndefined();
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(2);
  }finally{f.store.close();}
});
