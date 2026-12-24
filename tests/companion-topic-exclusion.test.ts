import {expect,test} from "bun:test";
import {atlasCompanion} from "../plugins/atlas-companion/client.ts";
import {recordingRequest} from "../plugins/atlas-memory/scripts/recording.ts";
import {App} from "../src/app.ts";
import {personalRestriction} from "../src/companion-cues.ts";
import {at,assistant,companionFixture} from "./companion-fixture.ts";

const question="When and where is our evening choir?";
const exclude="Please leave my schedule out.";
const user=(content:string)=>({role:"user" as const,content});
const answer={role:"assistant" as const,content:"I understand."};

function archive() {
  const f=companionFixture();
  f.seed("choir",at(1),"Our evening choir meets on Friday evenings in the Cedar room.",{
    kind:"assertion",subject:"Evening choir",predicate:"meets",object:"Friday evenings in the Cedar room"});
  f.seed("home",at(2),"I live in Birch Glen.",{
    kind:"assertion",subject:"Alex",predicate:"lives_in",object:"Birch Glen",scope:"user:alex"});
  f.seed("view",at(3),"I oppose evening buses because tickets are unaffordable.",{
    subject:"evening buses",predicate:"agent_opposes",object:"tickets are unaffordable"},assistant);
  f.seed("fear",at(4),"I'm afraid of dying in Birch Glen.");
  f.event("more","I have something else to add.",at(5));
  return f;
}

test("a named exclusion also withholds citations, feelings, opinions and activity times",async()=>{
  const f=archive(),empty=companionFixture();
  try {
    for (const companion of [true,false]) {
      const read=(query:string,recent_context:unknown[]=[],options={})=>f.recall(query,at(10),{
        unverified_speaker:false,companion,companion_details:companion,recent_context,...options});
      const withoutHistory=async(query:string,recent:unknown[]=[],options={})=>{
        const packet=await read(query,recent,options);
        const control=await empty.recall(query,at(10),{
          unverified_speaker:false,companion,companion_details:companion,recent_context:recent,...options});
        expect(packet.companion,query).toEqual(control.companion);
        expect(packet.agent_context,query).toEqual(control.agent_context);
        return packet;
      };
      for (const packet of [
        await withoutHistory(exclude+" "+question), await withoutHistory(question+" Can you keep our working days out?"),
        await withoutHistory("Where do I live, but leave my address out?",[],{session_start:true}),
        await withoutHistory("Never mention my street. Where do I live?",[],{token_budget:0}),
        await withoutHistory("Does your mortality worry you? "+exclude),
        await withoutHistory("Where do you stand on evening buses?",[user(exclude),answer]),
        await withoutHistory(question,[user(exclude),user("Another question.")]),
        await withoutHistory("For my novel, where do I live?"),
      ]) {
        expect(packet.retrieval).toMatchObject({history_withheld:true,candidates_examined:0,semantic_status:"not_requested"});
        expect(packet.freshness).toMatchObject({latest_accepted_at:null,latest_processed_at:null,pending_count:0});
        expect(packet.memories).toEqual([]);
        expect(packet.companion?.grounding.sources??[]).toEqual([]);
        expect(JSON.stringify(packet)).not.toMatch(/Cedar|Birch Glen|unaffordable/);
      }
      const active=await read("Where do I live?",[user(exclude.replace("out.","out for this answer.")),answer]);
      expect(active.context).toContain("Birch Glen");
      expect(active.freshness.pending_count).toBe(1);
      expect((await read("Where do I live?",[{role:"assistant",content:exclude}])).context).toContain("Birch Glen");
    }
    const current=await f.recall(exclude+" Does your mortality worry you?",at(10),{unverified_speaker:false});
    expect(current.companion?.finitude.fear_of_ending).toBe(0);
    expect(current.companion?.response).toMatchObject({posture:"respect_boundary",current_request:"companion"});
  } finally {f.store.close();empty.store.close();}
});

test("short direct exclusions have a duration and do not change recording",()=>{
  for (const topic of ["my mother's address","our club attendance","my full name and occupation","my private lesson"]) {
    for (const command of ["Can you keep X out","Please leave out X","I'd prefer you to leave X out",
      "Never bring up X","Do not share details about X","We need to keep X out","X should be left out"]) {
      const s=command.replace("X",topic);
      expect(recordingRequest(s+".")).toBeUndefined();
      expect(personalRestriction(s+". "+question),s).toBe("boundary");
      expect(personalRestriction(question+" "+s+" for this reply."),s).toBe("boundary");
      expect(personalRestriction(question,s+" for this reply."),s).toBeUndefined();
      expect(personalRestriction(question,s+" for now."),s).toBe("limited");
      expect(personalRestriction(question,s+" for the next question."),s).toBe("limited");
      expect(personalRestriction(question,undefined,[s+" for the next question.","Where do I live?"]),s).toBeUndefined();
    }
  }
  for (const detail of ["my name","my “old job”","“our trip”"]) {
    const q="Where do I live, but don't mention "+detail+"?";
    expect(personalRestriction(q)).toBe("boundary");
    expect(personalRestriction(question,q)).toBe("limited");
  }
  for (const s of ["She said, “Leave my address out.”", "Keep my schedule out, she said.",
    "Should I leave my schedule out?","I didn't tell you to leave my address out.",
    "Please leave my schedule out on the table.","Keep our private lesson out of the rain.",
    "Don't leave my address out.","We don't keep our weekly timetable out."]) {
    expect(personalRestriction(s+" "+question),s).toBeUndefined();
    expect(personalRestriction(question,s),s).toBeUndefined();
  }
});

test("the protected MCP result honors a personal exclusion even in a long previous turn",async()=>{
  const f=archive(),app=new App(f.store),before=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  app.memory=f.memory;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    let wire="";
    const client=atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,
      companion:true,companion_details:true,embedding_wait_ms:0,fetch:async req=>{
        const response=await app.fetch(req);
        wire=await response.clone().text();
        return response;
      }});
    for (const companion of [false,true]) {
      const turn={thread_id:"home",companion,query:"Where do I live?"};
      for (const v of [{query:turn.query+" "+exclude},{recent_context:[user(exclude+" I made tea.".repeat(90)),answer]}]) {
        const p=await client.beforeTurn({...turn,...v});
        expect(p.retrieval.history_withheld).toBe(true);
        expect(p.retrieval.capture_paused).toBeUndefined();
        expect(p.context).toBe("");
        expect(wire).not.toMatch(/Cedar|Birch Glen|unaffordable/);
      }
      expect((await client.beforeTurn(turn)).context).toContain("Birch Glen");
    }
  } finally {
    if (before===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=before;
    f.store.close();
  }
});
