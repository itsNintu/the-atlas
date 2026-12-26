import {expect,test} from "bun:test";
import {atlasCompanion} from "../plugins/atlas-companion/client.ts";
import {App} from "../src/app.ts";
import {personalRestriction} from "../src/companion-cues.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const home="Where do I live?";
const forward="I have to forward this answer to my neighbor.";
const recital="I am reading from a play.";
const draft="I need an announcement for our class.";
const user=(content:string)=>({role:"user" as const,content});
const reply={role:"assistant" as const,content:"Go ahead."};

test("a required delivery resolves the answer and recipient independently of a live audience",()=>{
  for (const prefix of ["I have to","We must","I’ve got to","I’ll need to","We’re supposed to","I am required to"]) {
    for(const [use,other] of [
      ["forward this answer to my neighbor","forward this answer to my own email"],
      ["read your reply aloud to Pat","read your reply to myself"],
      ["tell my brother what you remember","tell my brother what the doctor said"],
      ["email your response to myself and the editor","email your response to myself only"],
      ["send a copy of your next answer to school","send a copy of my essay to school"],
    ]) {
      const line=prefix+" "+use+".";
      expect(personalRestriction(line+" "+home),line).toBe("public");
      expect(personalRestriction(home,undefined,[line,"The call ended."]),line).toBe("public");
      for(const text of [prefix+" "+other+".","She said, "+line,"If "+prefix+" "+use+", is that legal?","I must not "+use+"."]) {
        expect(personalRestriction(text+" "+home),text).toBeUndefined();
        expect(personalRestriction(home,text),text).toBeUndefined();
      }
    }
  }
  for (const line of ["Your answer must be sent to the group.", "This reply has to go to our client.",
    "I won’t post your answer, but now I have to send it to my teacher.",draft,"I’d like a note to my sister.",
    "I’m preparing an announcement for the group chat.",
    "We’d like an update for our colleagues."]) expect(personalRestriction(home,line),line).toBe("public");
  for(const line of ["I need an update on my family.","I need an email to sign in.","I’m writing a note about our club.",
    "I’m writing a letter to my instructor.","I’m writing a note to my sailing club director.","We need a note for our own records.","I had to send this reply to my mother."]) {
    expect(personalRestriction(home,line),line).toBeUndefined();
    expect(personalRestriction(home,undefined,["I’m sharing my screen.",line]),line).toBe("public");
  }
});

test("an introduced reading can supply the question in this turn or the next",()=>{
  for (const line of [recital,"We’re reading lines from a musical.","I’m quoting a short passage from our novel.",
    "I’ll read the question from this script.","Here’s a line from a play."]) {
    expect(personalRestriction(line+" "+home),line).toBe("example");
    expect(personalRestriction(home,line),line).toBe("limited");
    expect(personalRestriction(home,undefined,[line,"That was the end of the reading."]),line).toBeUndefined();
  }
  for(const line of ["I’m reading a play.","We’re reading from the script tomorrow.","I’m reading from my laptop.",
    "She said “I am reading from a play.”","I’m not reading from the script.","I am reading from a play: “Good morning.”"]) {
    expect(personalRestriction(line+" "+home),line).toBeUndefined();
    expect(personalRestriction(home,line),line).toBeUndefined();
  }
});

test("a private story, fact, opinion and pending activity stay out of public and performed questions",async()=>{
  const f=companionFixture();
  try {
    f.seed("home",at(1),"I live in Bay Town.",{kind:"assertion",subject:"Alex",predicate:"lives_in",
      object:"Bay Town",scope:"user:alex"});
    f.seed("story",at(3),"My nephew Kelly made me lunch on the first day back at work.",{predicate:"personal_moment"});
    f.seed("opinion",at(4),"I oppose evening glass workshops because the last bus leaves before cleanup ends.",{
      predicate:"agent_opposes",subject:"evening glass workshops",object:"the last bus leaves before cleanup ends"},assistant);
    f.event("pending","I have more to say about the workshops.",at(5));
    const questions=[home,"What did my nephew show me outside the opera house?","What was your position on evening glass workshops?"];
    for (const companion of [true,false]) {
      const read=(query:string,recent_context:unknown[]=[],token_budget=800)=>f.recall(query,at(14),{
        unverified_speaker:false,companion,companion_details:companion,token_budget,recent_context});
      for(const line of [forward,recital,draft]) {
        for(const question of questions) for(const packet of [await read(line+" "+question),
          await read(question,[user(line),reply]),await read(question,[user(line)],0)]) {
          expect(packet.retrieval).toMatchObject({history_withheld:true,index:"none",candidates_examined:0,semantic_status:"not_requested"});
          expect(packet.freshness).toMatchObject({latest_processed_at:null,latest_accepted_at:null,pending_count:0});
          expect(packet.memories).toEqual([]);
          expect(packet.companion?.grounding.sources??[]).toEqual([]);
          expect(JSON.stringify(packet)).not.toMatch(/Bay Town|Kelly|last bus/);
        }
        if (companion) expect((await read(line+" I’m in danger.")).companion?.response.posture).toBe("safety");
        const independent=await read(home,[{...reply,content:line}]);
        expect(independent.context).toContain("Bay Town");
        expect(independent.freshness.pending_count).toBe(1);
      }
    }
  } finally { f.store.close(); }
});

test("MCP checks the full setup before clipping, independently of a recording veto",async()=>{
  const f=companionFixture(),app=new App(f.store);
  app.memory=f.memory;
  const previous=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    f.seed("home",at(1),"I live in Bay Town.",{kind:"assertion",subject:"Alex",predicate:"lives_in",
      object:"Bay Town",scope:"user:alex"});
    const client=atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,
      fetch:r=>app.fetch(r),companion:true,companion_details:true,embedding_wait_ms:0});
    for (const companion of [true,false]) {
      const read=(content:string,query=home)=>client.beforeTurn({thread_id:"home",companion,query,
        recent_context:[user(content),reply]});
      for(const line of [forward,recital,draft]) {
        const packet=await read(line+" Here is some background.".repeat(50));
        expect(packet.retrieval.history_withheld,line).toBe(true);
        expect(packet.retrieval.capture_paused).toBeUndefined();
        expect(JSON.stringify(packet)).not.toContain("Bay Town");
        expect((await read(line,"Please don’t record this.")).retrieval.capture_paused).toBe(true);
      }
      expect((await read("I have to email your reply to myself.")).agent_context).toContain("Bay Town");
    }
  } finally {
    if (previous===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=previous;
    f.store.close();
  }
});
