import {expect,test} from "bun:test";
import {atlasCompanion} from "../plugins/atlas-companion/client.ts";
import {readRestriction,priorRestriction} from "../plugins/atlas-memory/scripts/discretion.ts";
import {App} from "../src/app.ts";
import {uncertainSpeaker} from "../src/companion-context.ts";
import {at,assistant,companionFixture} from "./companion-fixture.ts";

const topic="adding a night bus";
const question="Why did you oppose "+topic+"?";
const withdrawals=[
  "Don't look it up.", "Please don’t look that up.", "Never mind.", "Actually, never mind, please.",
  "Do not look this up, thanks.", "Never mind. Thank you.", "Wait, no!", "Wait — no.", "Wait. Don't answer.", "Please don't tell me.", "Don’t check that.",
  "Cancel that.", "Ignore my request.", "Actually, cancel those questions!", "Please ignore both questions.",
  "Never mind, cancel that.", "I withdraw my question.", "Please disregard what I just asked.",
];

test("a short cancellation after a question only vetoes this read",()=>{
  for(const ending of withdrawals) {
    const query=question+" "+ending;
    expect(readRestriction(query),query).toBe("boundary");
    expect(priorRestriction("Where do I live?",[query]),query).toBeUndefined();
    expect(readRestriction("She wrote “"+query+"” Where do I live?"),query).toBeUndefined();
  }
  for(const text of [
    "Never mind. Where do I live?", "She asked “Where do I live?” Never mind.",
    "Did he say ‘never mind’?", "Don't look it up in the index. Where do I live?",
    "Cancel that reservation. Where do I live?", "Ignore my request to move. Where do I live?",
    "I asked “Don't look it up.” Where do I live?", "Don't check that box. Where do I live?",
    ...["Never mind the exact words.", "Wait, no, tell me.", "Don’t look it up online.",
       "Don't answer in French.", "My sister said, never mind.", "She wrote “Don’t look it up.”",
       "Please cancel that order.", "She said ignore my request.", "If I say cancel that, what do I mean?",
       "Did you cancel that?", "Ignore my request for a table.", "The sign reads ‘Ignore my request.’",
       "Wait, no need to hurry.", "I wouldn't say never mind."].map(s=>question+" "+s),
  ]) expect(readRestriction(text),text).toBeUndefined();
  for(const rule of ["Don't look it up.","Do not check that!","Please don't look this up, thanks.","Don't look it up —"])
    expect(readRestriction(rule+" Where do I live?"),rule).toBe("boundary");
});

test("a name can address a question about my choice as well as yours",()=>{
  for(const ask of [question,"Why did I back "+topic+"?","What were my reasons for "+topic+"?",
    "What did you and I see in "+topic+"?", "What is your opinion on "+topic+"?",
    "What did I tell you about "+topic+"?", "Did you support "+topic+" for the same reason as Lee?"]) {
    for(const name of ["Mara","Kelly","@jo"]) {
      expect(uncertainSpeaker([],name+", "+ask,"wren"),ask).toBe(true);
      expect(uncertainSpeaker([],ask.slice(0,-1)+", "+name+"?","wren"),ask).toBe(true);
    }
    for(const prefix of ["Wren","Earlier","Today","Honestly","Personally","Unfortunately","Usually",
      "In my view","Yesterday","Actually","Please","Wait","Recently","So"])
      expect(uncertainSpeaker([],prefix+", "+ask,"wren"),prefix).toBe(false);
    expect(uncertainSpeaker([],"She wrote “Mara, "+ask+"”","wren")).toBe(false);
  }
});

test("protected MCP keeps ordinary lookup closed after cancellation and when addressed elsewhere",async()=>{
  const f=companionFixture(),app=new App(f.store);
  app.memory=f.memory;
  const owners=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    f.seed("mine",at(2),"I backed adding a night bus on Fridays because I visit my cousin.",{predicate:"personal_moment"});
    f.seed("view",at(3),"I oppose "+topic+" because the council is short of funds.",{
      predicate:"agent_opposes",subject:topic,object:"the council is short of funds"},assistant);
    f.seed("home",at(4),"I live in Gray Cove.",{
      kind:"assertion",subject:"Alex",predicate:"lives_in",object:"Gray Cove",scope:"user:alex"});
    const client=atlasCompanion({endpoint:"http://127.0.0.1/mcp",token:f.owner.token,fetch:r=>app.fetch(r),
      unverified_speaker:false,companion:true,companion_details:true,embedding_wait_ms:0});
    const ask=(query:string,companion=true)=>client.beforeTurn({thread_id:"home",query,companion,token_budget:220});
    expect((await ask(question)).agent_context).toContain("council");
    expect((await ask("Where do I live?",false)).context).toContain("Gray Cove");
    for(const companion of [true,false]) {
      for(const query of [
        ...withdrawals.map(s=>question+" "+s),
        "Where do I live? Never mind.", "What was my reason for "+topic+"? Don't look it up.",
        "Why did you oppose "+topic+" while Lee backed it? Never mind.",
        "Mara, why did I back "+topic+"?", "What was my reason for "+topic+", Kelly?",
      ]) {
        const p=await ask(query,companion);
        expect(p.retrieval,query).toMatchObject({history_withheld:true,semantic_status:"not_requested"});
        expect(p.retrieval.capture_paused,query).toBeUndefined();
        expect(p.memories,query).toEqual([]);
        expect(p.companion?.grounding.sources??[],query).toEqual([]);
        expect(JSON.stringify(p),query).not.toMatch(/Gray Cove|council|cousin/);
      }
      expect((await ask("Where do I live?",companion)).context).toContain("Gray Cove");
    }
    expect((await ask("Wren, why did you oppose "+topic+"?")).agent_context).toContain("council");
    for(const query of [question+" Wait, no!", "Mara, what did I tell you about "+topic+"?"]) {
      const p=await f.recall(query,at(9),{companion:false,unverified_speaker:false,token_budget:0,session_start:true});
      expect(p.retrieval,query).toMatchObject({history_withheld:true,index:"none",candidates_examined:0});
      expect(p.freshness,query).toMatchObject({latest_accepted_at:null,latest_processed_at:null,pending_count:0});
    }
    const urgent=await ask("I am in danger. "+question+" Never mind.");
    expect(urgent.companion?.response.posture).toBe("safety");
    expect(urgent.retrieval.history_withheld).toBe(true);
  } finally {
    if(owners===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=owners;
    f.store.close();
  }
});
