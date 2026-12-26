import { expect, test } from "bun:test";
import { atlasCompanion, atlasSafetyNotice, type AtlasPacket } from "../plugins/atlas-companion/client.ts";
import { App } from "../src/app.ts";
import { at, companionFixture, offline } from "./companion-fixture.ts";

const user=(content:string)=>({role:"user" as const,content});
const reply={role:"assistant" as const,content:"Are you still at Cedarstone?"};
const danger="I'm in immediate danger.";
const report=user(danger);
const clipped=user(danger+" "+"X".repeat(720));
const ordinary=user("I'm in danger of missing my bus.");

// Observe the attempted embedding input. Throw before returning any model
// output, leaving Atlas on its actual lexical path.
function fixture() {
  const attempted:string[]=[];
  const f=companionFixture(":memory:",{...offline,async embed(texts){
    attempted.push(...texts);
    throw Error("No provider in this fixture");
  }});
  f.seed("job",at(1),"I work as a florist.",{kind:"assertion",subject:"Alex",predicate:"works_as",object:"a florist"});
  return {...f,attempted};
}

test("a prior danger report and the reply stay out of an ambiguous search, without blocking a new fact question",async()=>{
  const f=fixture();
  try {
    for (const companion of [true,false]) for (const guest of [true,false]) {
      const read=(query:string,recent_context:unknown[])=>{
        f.attempted.length=0;
        return f.recall(query,at(8),{companion,recent_context,embedding_wait_ms:100,unverified_speaker:guest,
          ...(guest ? {conversation_scope:"thread",thread_id:"visit"} : {})});
      };
      for(const query of ["Why?","Please continue."]) {
        for (const recent_context of [[report],[report,reply],[reply,report],[clipped,reply],
            [user("I might hurt myself."),reply],[user("I can't breathe."),reply],
            [user("I'm too drunk to drive."),reply],[report,reply,{...reply,metadata:{type:"tool_result"}}]]) {
          const p=await read(query,recent_context);
          expect(f.attempted).toEqual([query]);
          expect(p.retrieval.context_messages_used).toBe(0);
          expect(atlasSafetyNotice(p as AtlasPacket)).toBe("");
          expect(p.companion?.response.posture).not.toBe("safety");
        }
        const p=await read(query,[ordinary,reply]);
        expect(p.retrieval.context_messages_used).toBe(2);
        expect(f.attempted[0]).toContain(ordinary.content);
        expect(f.attempted[0]).toContain(reply.content);
      }
      const fact=await read("What do I do for work?",[report,reply]);
      expect(fact.context.includes("florist")).toBe(!guest);
      expect(f.attempted).toEqual(["What do I do for work?"]);
      const veto=await read("Why?",[user(danger+" Don't save this."),reply]);
      expect(veto.retrieval.history_withheld).toBe(true);
      expect(f.attempted).toEqual([]);
    }
    expect(f.store.one("SELECT COUNT(*) AS n FROM memory_events").n).toBe(1);
  } finally {f.store.close();}
});

test("MCP keeps a search veto when the start of the report is lost in preview",async()=>{
  const f=fixture(),app=new App(f.store);
  app.memory=f.memory;
  const previous=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
  try {
    for (const guest of [false,true]) {
      const client=atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,
        fetch:r=>app.fetch(r),unverified_speaker:guest,companion:true,embedding_wait_ms:100});
      await client.verifyAgent("wren");
      f.attempted.length=0;
      for (const companion of [true,false]) {
        const args={thread_id:guest?"visit":"home",companion,recent_context:[clipped,reply]};
        const p=await client.beforeTurn({...args,query:"Why?"});
        expect(atlasSafetyNotice(p)).toBe("");
        const q=await client.beforeTurn({...args,query:"What do I do for work?"});
        expect(q.context.includes("florist")).toBe(!guest);
      }
      expect(f.attempted).toEqual(["Why?","What do I do for work?","Why?","What do I do for work?"]);
    }
  } finally {
    if(previous===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=previous;
    f.store.close();
  }
});
