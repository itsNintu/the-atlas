import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const passage="I showed you the maple guitar I was using in my session. I kept the quiet notes of a simple tune for the final version.";
const topic="the tune on the guitar", reason="maple gives it a warm timbre";
const view="I favor "+topic+" because "+reason+".";
const prompt="Which way would you go on those quiet notes, Wren, and why?";
const options={companion_details:true,unverified_speaker:false,token_budget:220,
  recent_context:[{role:"user",content:"I’m thinking again about my session."}]};

function studio(){
  const f=companionFixture();
  const account=(content=passage,object=passage,extras={})=>{
    const {e,decision}=f.seed("story",at(2),content,{predicate:"personal_moment",object},extras);
    return companionEpisodeAllowed(decision,e);
  };
  const reply=(day=4,words=view,subject=topic,object=reason,extras={},id="stance")=>{
    const {e,decision}=f.seed(id,at(day),words,{subject,object,predicate:"agent_favors"},{...assistant,...extras});
    return companionEpisodeAllowed(decision,e);
  };
  const read=(query=prompt,extra={})=>f.recall(query,at(12),{...options,...extra});
  return {...f,account,reply,read};
}

test("a demonstrative can connect an approved story to one adjacent assistant position",async()=>{
  const f=studio();
  try{
    expect(f.account()).toBe(true);
    expect(f.reply()).toBe(true);
    const p=await f.read();
    expect(p.companion?.recollections).toMatchObject([{source:{event_id:"story",role:"user"}}]);
    expect(p.companion?.opinions).toMatchObject([{topic,related:true,basis:[{reason,source:{event_id:"stance",role:"assistant"}}]}]);
    expect(p.agent_context).toContain("Possibly related assistant stance");
    expect(p.agent_context).toContain(passage);
    expect(atlasTurnInstructions(p as AtlasPacket)).not.toMatch(/guitar|maple|notes|timbre/);
    for (let token_budget=0;token_budget<=p.tokens_used+1;token_budget++){
      const item=await f.read(prompt,{token_budget});
      expect(item.tokens_used).toBe(memoryTokens(item.agent_context??""));
      expect(item.tokens_used).toBeLessThanOrEqual(token_budget);
      if(item.companion?.opinions.length || item.agent_context?.includes(reason)){
        expect(item.agent_context).toContain(passage);
        expect(item.agent_context).toContain(reason);
        expect(item.companion?.recollections?.[0].source.event_id).toBe("story");
      }
    }
    for(const options of [{token_budget:0},{companion_details:false},{withhold_history:true},
      {reply_style:"task"},{session_start:true},{conversation_scope:"thread"},
      {conversation_scope:"thread",thread_id:"other",companion_details:false,unverified_speaker:true}]){
      const item=await f.read(prompt,options);
      expect(item.agent_context??"").not.toContain(reason);
    }
    for(const query of [prompt.replace("quiet","loud"),"Repeat this line. "+prompt,
        prompt.replace("Wren","Sarah"),"Is it true that you supported those quiet notes?"])
      expect((await f.read(query)).agent_context,query).not.toContain(reason);
    f.remove("story");
    expect(JSON.stringify(await f.read())).not.toContain(reason);
  }finally{f.store.close();}
});

test("a nearby opinion needs the complete, original exchange and both sides of the link",async()=>{
  for (const mode of ["other","interrupted","withdrawn","late","earlier","tied","recited","short","trimmed",
      "edited","wrong subject","wrong reason","competing","ambiguous","expired","delete","backfill","after"]) {
    const f=studio();
    try{
      if(mode==="backfill")f.reply();
      f.account(mode==="short"?passage+" I meant the flute.":passage);
      if(["interrupted","withdrawn","recited","after"].includes(mode)){
        f.seed("aside",mode==="after"?at(9):at(3),mode==="recited"?"Please repeat my next line.":"I am testing the amp.");
        if(mode==="withdrawn")f.remove("aside");
      }
      if(mode!=="backfill"){
        const name=mode==="wrong subject"?"the tune on the violin":topic;
        const because=mode==="wrong reason"?"the recording has no hiss":reason;
        const line="I favor "+name+" because "+because+".";
        const words=mode==="trimmed"?"In our play. "+line:line;
        f.reply(mode==="late"?5:mode==="earlier"?1:mode==="tied"?2:4,words,name,because,
          mode==="other"?{thread_id:"elsewhere"}:{});
      }
      if(mode==="edited")f.reply(4,view,topic,reason,{revision:2});
      if(mode==="expired")f.store.run("UPDATE memory_events SET content=NULL,metadata_json='{}' WHERE event_id='story'");
      if(mode==="delete")f.remove("stance");
      if(mode==="competing")f.seed("con",at(8),"I oppose "+topic+" because it is too slow.",
        {subject:topic,predicate:"agent_opposes",object:"it is too slow"},assistant);
      if(mode==="ambiguous")f.reply(4,"I favor the second take on the guitar because "+reason+".",
        "the second take on the guitar",reason,{},"other");
      const p=await f.read();
      expect(p.companion?.opinions,mode).toEqual([]);
      expect(p.agent_context,mode).not.toContain(reason);
    }finally{f.store.close();}
  }
});

test("an indirect opinion needs adjacent arrivals in its own thread even when the server clock moves",async()=>{
  for (const [mode,linked] of [
    ["backfill",false],["earlier aside",false],["later aside",false],["withdrawn aside",false],
    ["reversed pair",false],["later write",true],["other thread",true],["tied",true],
  ] as const) {
    const f=studio();
    try {
      const aside=(other=false)=>f.seed("aside",at(3),"I am testing the amp.",{},other?{thread_id:"studio"}:{});
      if (mode==="backfill") f.reply();
      f.account();
      if (mode.endsWith("aside") || mode==="other thread") aside(mode==="other thread");
      if (mode!=="backfill") f.reply();
      if (mode==="later write") aside();
      if (mode==="withdrawn aside") f.remove("aside");
      f.store.run("UPDATE memory_events SET accepted_at=occurred_at");
      if (mode.endsWith("aside"))
        f.store.run("UPDATE memory_events SET accepted_at=? WHERE event_id='aside'",at(mode==="later aside"?6:1));
      if (mode==="reversed pair" || mode==="tied")
        f.store.run("UPDATE memory_events SET accepted_at=? WHERE event_id='stance'",at(mode==="tied"?2:1));
      if (mode==="other thread") f.store.db.exec("VACUUM");
      const result=await f.read();
      expect(result.companion?.recollections,mode).toMatchObject([{source:{event_id:"story"}}]);
      expect(result.companion?.opinions,mode).toHaveLength(Number(linked));
      expect((await f.read("What do you think of "+topic+"?")).companion?.opinions,mode)
        .toMatchObject([{topic,basis:[{source:{event_id:"stance"}}]}]);
    } finally {f.store.close();}
  }
});
