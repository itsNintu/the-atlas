import {expect,test} from "bun:test";
import {openMessageLoop} from "../plugins/atlas-companion/message-loop.ts";
import {App} from "../src/app.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

test("cancelling a two-part question suppresses ordinary recall and capture for just that turn",async()=>{
  const f=companionFixture(), app=new App(f.store);
  app.memory=f.memory;
  const prior=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  const topic="holding workshops at the docks", reason="the ferry makes travel easier";
  const story="I fixed the brass lantern. A heron circled the pier.";
  const event="What happened when I fixed the brass lantern?";
  const requests=[event+" What was your opinion on "+topic+"?", "What did you think of "+topic+"? "+event];
  const prompts:string[]=[], statuses:string[]=[];
  let id=0, pauses=0;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    f.seed("incident",at(2),story,{predicate:"personal_moment"});
    f.seed("other",at(3),"I supported "+topic+" because the hall has wider doors.",{predicate:"personal_moment"});
    f.seed("opinion",at(4),"I favor "+topic+" because "+reason+".",
      {predicate:"agent_favors",subject:topic,object:reason},assistant);
    const loop=await openMessageLoop({agent_id:"wren",workspace_id:f.actor.workspace_id,thread_id:"return",
      endpoint:"https://example.invalid/mcp",token:f.owner.token,fetch:r=>app.fetch(r),verified_owner:true,
      audience:"private",capture:true,companion:true,companion_details:true,companion_curation:true},{
      async compose(_,{untrusted}) { prompts.push(untrusted); return "Okay."; },
      display(content) { return {message_id:"reply-"+id,role:"assistant",content}; },
      memoryStatus(status) { statuses.push(status); },
      blockRecording() { pauses++; },
      showNotice() { throw Error("Unexpected control notice"); },
    });
    try {
      const ask=(content:string)=>loop.onMessage({role:"user",message_id:"ask-"+(++id),content});
      expect(await ask(requests[0])).toMatchObject({accepted:2});
      expect(prompts[0]).toContain(story);
      expect(prompts[0]).toContain(reason);
      for (const q of requests) for (const text of [q+" Cancel that.",q+" Ignore my request.","Don't look it up. "+q]) {
        const receipt=await ask(text);
        expect(prompts.at(-1),text).not.toMatch(/heron|ferry makes|wider doors/);
        expect(statuses.at(-1),text).toBe("withheld");
        expect(receipt,text).toBeUndefined();
      }
      expect(pauses).toBe(0);
      f.remove("opinion");
      expect(await ask(requests[0])).toMatchObject({accepted:2});
      expect(prompts.at(-1)).toContain(story);
      expect(prompts.at(-1)).not.toMatch(/ferry makes|wider doors/);
      const saved=f.store.all("SELECT content FROM memory_events WHERE client_id='mcp' ORDER BY rowid");
      expect(saved.map(row=>row.content)).toEqual([requests[0],"Okay.",requests[0],"Okay."]);
    } finally { loop.close(); }
  } finally {
    if (prior===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=prior;
    f.store.close();
  }
});
