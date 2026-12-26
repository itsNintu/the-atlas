import { expect,test } from "bun:test";
import { App } from "../src/app.ts";
import { at,companionFixture,offline } from "./companion-fixture.ts";
import { priorRestriction } from "../plugins/atlas-memory/scripts/discretion.ts";
import type { AtlasPacket } from "../plugins/atlas-companion/client.ts";

test("a conflicting author or an announced handoff vetoes protected recall before search, including fact-only requests",async()=>{
  const previous=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  let attempts=0;
  const f=companionFixture(":memory:",{...offline,async embed(){attempts++;throw Error("Unexpected embedding")}});
  try {
    f.seed("role",at(1),"Lou Price is my rowing instructor.",{
      kind:"assertion",scope:"user:alex",subject:"My rowing instructor",predicate:"name",object:"Lou Price"});
    f.seed("address",at(2),"I live in Auckland.",{
      kind:"assertion",subject:"Alex",predicate:"lives_in",object:"Auckland"});
    const app=new App(f.store);
    app.memory=f.memory;
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const read=async(mcp:boolean,companion:boolean,query:string,prior:object,wait=0)=>{
      const args={companion,query,thread_id:"home",recent_context:[prior],embedding_wait_ms:wait};
      if(!mcp) return await f.recall(query,at(25),{...args,valid_at:undefined,companion_details:companion,unverified_speaker:false});
      const req=new Request("http://localhost/mcp",{method:"POST",headers:{
        "Content-Type":"application/json",Accept:"application/json, text/event-stream",
        "X-Atlas-Companion":"true","X-Atlas-Companion-Details":"true","X-Atlas-Result":"host-v1",
        Authorization:"Bearer "+f.owner.token},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",
          params:{name:"recall",arguments:args}})});
      const body=await (await app.fetch(req)).json() as {result:{structuredContent:AtlasPacket}};
      return body.result.structuredContent;
    };
    const hello={role:"user",content:"Hi!",author_id:"alex"};
    for(const mcp of [false,true]) {
      for(const [query,wanted] of [["Where do I live?","Auckland"],["Who is my rowing instructor?","Lou Price"]]) {
        expect((await read(mcp,true,query,hello)).context).toContain(wanted);
        for(const companion of [false,true]) {
          for(const x of [{...hello,author_id:"pat"},{...hello,author_id:""},{...hello,role:"assistant",author_id:"agent:fern"},
              {...hello,content:"A friend is speaking now."},
              {role:"assistant",author_id:"agent:wren",content:"Your friend is speaking now."},
              {role:"assistant",content:"Your brother is typing right now. "+"Here is some background. ".repeat(40)},
              {...hello,content:"My next question is for an exercise."},{...hello,content:"The example comes next."}]) {
            const p=await read(mcp,companion,query,x,20);
            expect(p.retrieval).toMatchObject({history_withheld:true,semantic_status:"not_requested",embedding_cache:"not_requested"});
            expect(p.context).toBe("");
            expect(p.memories).toEqual([]);
            expect(p.companion?.grounding.sources??[]).toEqual([]);
          }
        }
      }
      for(const content of ["My next question is about a rehearsal.","We discussed the sample question."]) {
        expect((await read(mcp,true,"Where do I live?",{role:"user",content})).context).toContain("Auckland");
      }
    }
    expect(attempts).toBe(0);
  }finally{
    if(previous===undefined)delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=previous;
    f.store.close();
  }
});

test("a rehearsal announcement applies to the next line, not an unrelated discussion of the rehearsal",()=>{
  for(const kind of ["question","message","sentence","line","prompt"]) {
    for(const task of ["an example","an exercise","a role-play","a rehearsal","my script","a translation","our play","the novel"]) {
      const prior="My next "+kind+" is ";
      const read=(t:string)=>priorRestriction("Where do I live?",[t]);
      expect(read(prior+"for "+task+".")).toBe("limited");
      expect(read(prior+"part of "+task+".")).toBe("limited");
      expect(read(prior+"about "+task+".")).toBeUndefined();
      expect(read(prior+"for "+task+" committee.")).toBeUndefined();
    }
  }
});
