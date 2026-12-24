import {expect,test} from "bun:test";
import {atlasCompanion,atlasTurnInstructions,atlasTurnWithoutHistory} from "../plugins/atlas-companion/client.ts";
import {App} from "../src/app.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const conditional="If I disagree with you, will you hold that against me?";

test("a conditional question still respects a host request for a task or listening",async()=>{
  const f=companionFixture();
  try {
    for(const reply_style of ["task","listen","let_go","safety"]){
      const p=await f.recall(conditional,at(4),{unverified_speaker:false,companion_details:true,reply_style});
      expect(p.companion?.response).toMatchObject({posture:reply_style,style_source:"host"});
      expect(p.companion?.response.current_request).toBeUndefined();
      expect(p.retrieval.history_withheld).toBe(true);
    }
  } finally {f.store.close();}
});

test("MCP drops prior text but keeps the veto of an earlier rehearsal or editing task",async()=>{
  const f=companionFixture(),app=new App(f.store),previous=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  app.memory=f.memory;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    f.seed("work",at(1),"I work at Mint Vale.",{kind:"assertion",subject:"Alex",predicate:"works_at",object:"Mint Vale"});
    const config={endpoint:"https://example.invalid/mcp",token:f.owner.token,fetch:(r:Request)=>app.fetch(r),
      companion:true,embedding_wait_ms:0};
    const clients=[atlasCompanion({...config,companion_details:true}),atlasCompanion({...config,unverified_speaker:true})];
    for(const [i,client] of clients.entries()){
      const thread_id=i?"guest":"home";
      expect((await client.verifyAgent("wren",f.actor.workspace_id)).guest).toBe(!!i);
      for(const query of ["Can I say no to you?",conditional,"Do I owe you a reply?"]){
        const ask=(content:string,prefix="")=>client.beforeTurn({thread_id,query:prefix+query,recent_context:[{role:"user",content}]});
        const direct=await ask("Okay.");
        expect(direct.companion?.response.current_request).toBeDefined();
        for(const p of [direct,await ask("I'm sharing my screen."),await ask("Please don’t use my history.")]){
          expect(p.retrieval).toMatchObject({history_withheld:true,conversation_scope:i?"thread":"agent"});
          expect(p.companion?.response.current_request).toBe(direct.companion?.response.current_request);
          expect(atlasTurnWithoutHistory(p.companion,p.agent_context,false)).toBe(true);
        }
        for(const content of ["Please proofread my next question.","Let's rehearse a scene."]){
          for(const prefix of ["","Please don’t use my history. "]){
            const p=await ask(content,prefix);
            expect(p.retrieval.history_withheld).toBe(true);
            expect(p.companion?.response.current_request).toBeUndefined();
            expect(p.memories).toEqual([]);
            expect(atlasTurnWithoutHistory(p.companion,p.agent_context,false)).toBe(true);
            expect(atlasTurnInstructions(p)+p.agent_context).not.toMatch(/Mint Vale|proofread|rehearse|owe me|grudge|change their mind/);
            if (!prefix) expect(atlasTurnInstructions(p)).toBe("");
          }
        }
      }
      const veto=await client.beforeTurn({thread_id,query:"Do not record this. May I still say no to you?"});
      expect(veto.retrieval).toMatchObject({capture_paused:true,history_withheld:true});
      expect(veto.companion?.response.current_request).toBeUndefined();
    }
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    for(const client of clients)
      await expect(client.beforeTurn({query:conditional,thread_id:"denied"})).rejects.toMatchObject({code:"tool"});
  } finally {
    if (previous===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=previous;
    f.store.close();
  }
});
