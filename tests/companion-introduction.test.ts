import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

test("introductions can include a prior name without losing AI framing or style",async()=>{
  const f=companionFixture();
  const intro="Who are you?";
  const ask=(q=intro,extra={})=>f.recall(q,at(12),{companion_details:true,unverified_speaker:false,...extra});
  try {
    for(const day of [2,5]) f.seed("thanks"+day,at(day),"I appreciate your help.");
    const baseline=await ask();
    expect(baseline.agent_context).toContain("AI assistant");
    expect(baseline.agent_context).toContain("warmth");
    expect(baseline.agent_context).not.toMatch(/Wren/i);
    const guide=atlasTurnInstructions(baseline as AtlasPacket);
    expect(guide).toContain("Answer as an AI");
    f.seed("name",at(8),"I go by Juniper.",{kind:"assertion",subject:"Assistant",predicate:"name",object:"Juniper"},
      {...assistant,thread_id:"introduction"});
    f.seed("nickname",at(9),"I call you Plum.",{kind:"assertion",subject:"Alex",predicate:"calls",object:"the assistant Plum"});
    for(const q of [intro,"Wren, who exactly are you?","Could you introduce yourself?","Please introduce yourself."]) {
      const p=await ask(q,{session_start:true});
      expect(p.memories.map(m=>m.supports[0].event_id),q).toEqual(["name"]);
      expect(p.agent_context).toContain('"Juniper"');
      expect(p.agent_context).toContain(baseline.agent_context!);
      expect(p.agent_context).not.toMatch(/Plum|Wren|appreciate your help/i);
      expect(p.companion?.reflection).toEqual(baseline.companion?.reflection);
      expect(atlasTurnInstructions(p as AtlasPacket)).toEqual(guide);
    }
    const full=await ask();
    for(const token_budget of [1,baseline.tokens_used-1,baseline.tokens_used,full.tokens_used-1,full.tokens_used]) {
      const p=await ask(intro,{token_budget});
      expect(p.agent_context).toBe(token_budget>=full.tokens_used ? full.agent_context :
        token_budget>=baseline.tokens_used ? baseline.agent_context : "");
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      expect(p.memories.length).toBe(Number(token_budget>=full.tokens_used));
    }
    for(const q of ["What are you like?","What makes you you?","What are your values?",
      "What kind of AI are you?","‘Who are you?’","In the play, who are you?"])
      expect(JSON.stringify(await ask(q)),q).not.toContain("Juniper");
    for(const extra of [{companion_details:false},{unverified_speaker:undefined},{conversation_scope:"thread"},
      {conversation_scope:"thread",unverified_speaker:true},{withhold_history:true},{reply_style:"task"},
      {recent_context:[{role:"user",content:"Please pretend you're a detective."}]}])
      expect(JSON.stringify(await ask(intro,extra))).not.toContain("Juniper");
    const pending=ask();
    f.remove("name");
    await expect(pending).rejects.toMatchObject({code:"memory_context_changed"});
    expect((await ask()).agent_context).toBe(baseline.agent_context);
  } finally {f.store.close();}
});
