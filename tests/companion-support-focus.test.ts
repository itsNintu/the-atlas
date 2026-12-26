import {expect,test} from "bun:test";
import {atlasCompanion} from "../plugins/atlas-companion/client.ts";
import {App} from "../src/app.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true};
const mood="I’m discouraged.";
function studio() {
  const f=companionFixture();
  f.seed("pref",at(1),"When I feel down, please listen first.",{predicate:"support_preference"});
  f.seed("story",at(2),"I felt discouraged at my first violin recital. I kept the sheet music.",{predicate:"personal_moment"});
  f.seed("painting",at(3),"My painting depicts the discouraged sailor.",
    {kind:"assertion",subject:"Alex",predicate:"painting",object:"the discouraged sailor"});
  f.seed("tea",at(4),"I take my tea black with honey.",
    {kind:"assertion",subject:"Alex",predicate:"takes_tea",object:"black with honey"});
  f.seed("practice",at(5),"My usual practice session for viola is in the library before tea.",
    {kind:"assertion",subject:"Alex",predicate:"viola_practice_routine",object:"the library before tea"});
  return f;
}

test("a present disclosure can use a standing request without searching for facts",async()=>{
  const f=studio();
  try {
    for (const query of [mood,mood+" The invitation came back in the mail."]) {
      const p=await f.recall(query,at(8),{...owner,recent_context:[{role:"user",content:"My painting of the sailor."}]});
      expect(p.companion?.response.preference?.source.event_id).toBe("pref");
      expect(p.retrieval).toMatchObject({semantic_status:"not_requested",context_messages_used:0});
      expect(p.memories).toEqual([]);
      expect(p.companion?.recollections).toBeUndefined();
      expect(p.agent_context).not.toMatch(/sailor|violin|sheet music/i);
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
    }
    f.remove("pref");
    const empty=await f.recall(mood,at(8),owner);
    expect(empty.companion?.response.preference).toBeUndefined();
    expect(empty.memories).toEqual([]);
    expect(empty.agent_context).not.toMatch(/sailor|violin|sheet music/i);
  } finally {f.store.close();}
});

test("a complete request stays local to this reply through owner MCP and budget cutoffs",async()=>{
  const f=studio(),app=new App(f.store),old=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  app.memory=f.memory;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const client=atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,
      companion:true,companion_details:true,embedding_wait_ms:0,fetch:request=>app.fetch(request)});
    const read=(query:string,token_budget=300)=>client.beforeTurn({query,token_budget,thread_id:"home"});
    for(const [q,posture] of [
      [mood+" Could I have one tip?","advise"],[mood+" Please hear me out.","listen"],
      [mood+" No advice, please.","listen"],["I’m discouraged and I do want advice today.","advise"],
    ]) {
      const full=await read(q);
      expect(full.companion?.response.posture,q).toBe(posture);
      for(const budget of [1,full.tokens_used-1,full.tokens_used,full.tokens_used+1]) {
        const p=await read(q,budget);
        expect(p.retrieval,q).toMatchObject({history_withheld:true,semantic_status:"not_requested"});
        expect(p.companion?.response.preference).toBeUndefined();
        expect(p.companion?.grounding.sources??[]).toEqual([]);
        expect(p.memories).toEqual([]);
        expect(p.agent_context).not.toMatch(/sailor|violin|sheet music|standing preference/i);
        expect(p.tokens_used).toBe(memoryTokens(p.agent_context));
        expect(p.tokens_used).toBeLessThanOrEqual(budget);
      }
    }
    expect((await read(mood)).companion?.response.preference?.style).toBe("listen");
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(5);
  } finally {
    if (old===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=old;
    f.store.close();
  }
});

test("a distinct question or an invitation to use earlier experience keeps its own evidence",async()=>{
  const f=studio();
  try {
    for(const [query,id] of [
      [mood+" What does my painting depict?","painting"],
      [mood+" Where do I practice viola?","practice"],
      [mood+" I remember my viola practice routine. What’s one thing to try?","practice"],
      [mood+" We discussed my painting before. Can I get a tip?","painting"],
      ["I’m discouraged and I want advice and I need my tea preference.","tea"],
      [mood+" I wonder how I take my tea.","tea"],
    ]) {
      const p=await f.recall(query,at(8),owner);
      expect(p.retrieval.history_withheld,query).toBeUndefined();
      expect(p.companion?.response.preference,query).toBeUndefined();
      expect(p.memories.flatMap(m=>m.supports.map((s:{event_id:string})=>s.event_id)),query).toEqual([id]);
    }
    const ask=mood+" Given what happened at my violin recital, what should I do?";
    const p=await f.recall(ask,at(8),owner);
    expect(p.companion?.response.posture).toBe("advise");
    expect(p.companion?.recollections?.map(r=>r.source.event_id)).toEqual(["story"]);
    expect(p.agent_context).toContain("sheet music");
    expect((await f.recall(ask,at(8),{...owner,withhold_history:true})).agent_context).not.toContain("sheet music");
    f.remove("story");
    expect((await f.recall(ask,at(8),owner)).agent_context).not.toContain("sheet music");
  } finally {f.store.close();}
});
