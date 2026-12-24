import { test, expect } from "bun:test";
import { App } from "../src/app.ts";
import { atlasCompanion, atlasTurnInstructions, type AtlasPacket } from "../plugins/atlas-companion/client.ts";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { memoryTokens } from "../src/memory.ts";
import { at, assistant, companionFixture } from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const opening="Where did we leave off?";
const frame="I finished sanding the oak frame. I still need to fit the glass.";
const vase="I shaped the green vase. Next I’m going to paint a gold stripe on the rim.";
const map="I'm halfway through drawing the canal map.";
type Fixture=ReturnType<typeof companionFixture>;
function episode(f:Fixture,key:string,day:number,text:string,options={},claim={}) {
  const {e,decision}=f.seed(key,at(day),text,{predicate:"personal_moment",...claim},options);
  f.worker.validate([decision],e,f.memory.authorize(f.actor,"wren","write"),[]);
  expect(companionEpisodeAllowed(decision,e)).toBe(true);
}
function request(f:Fixture,query=opening,options={},day=20) {
  return f.recall(query,at(day),{...owner,...options});
}
function evidence(p:Awaited<ReturnType<typeof request>>,id:string,passage:string,revision=1) {
  expect(p.memories).toEqual([]);
  expect(p.companion?.recollections).toEqual([
    {via:"progress",source:expect.objectContaining({event_id:id,client_id:"story",revision,role:"user"})},
  ]);
  expect(p.agent_context).toContain(passage);
  expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
  expect(p.tokens_used).toBeLessThanOrEqual(p.token_budget);
}
function empty(p:Awaited<ReturnType<typeof request>>) {
  expect(p.memories).toEqual([]);
  expect(p.context).toBe("");
  expect(p.companion?.recollections).toBeUndefined();
  expect(p.agent_context??"").not.toMatch(/Oslo|oak frame|green vase|canal map/i);
}

test("a request to resume at startup skips the profile and needs the complete dated user report",async()=>{
  let embeddings=0;
  const f=companionFixture(":memory:",{
    async curate(){ throw Error("unexpected inference") },
    async embed(){ embeddings++; throw Error("unexpected embedding") },
  });
  try {
    f.seed("home",at(2),"I live in Oslo.",{kind:"assertion",subject:"Alex",predicate:"lives_in",object:"Oslo",scope:"user:alex"});
    for(const session_start of [true,false]) {
      const p=await request(f,opening,{session_start,embedding_wait_ms:50});
      empty(p);
      expect(p.companion?.response.unverified_recall).toBe(true);
      expect(atlasTurnInstructions(p as AtlasPacket)).toContain("no evidence");
    }
    episode(f,"first",3,frame);
    episode(f,"last",8,vase,{thread_id:"second"});
    for(const session_start of [true,false]) {
      const ask=(q:string,extra={})=>request(f,q,{session_start,embedding_wait_ms:50,...extra});
      for (const q of [opening,"I'm back. Where were we?","What was my next step?",
          "What were we working on last time?", "Can we pick up where we left off?"]) {
        const read=await ask(q);
        evidence(read,"last",vase);
        expect(read.retrieval.semantic_status).toBe("not_requested");
        expect(read.agent_context).not.toMatch(/Oslo|oak frame/);
        const guide=atlasTurnInstructions(read as AtlasPacket);
        expect(guide).toContain("You mentioned");
        expect(guide).not.toContain(vase);
      }
      const found=await ask("Where did I leave off with the oak frame?");
      evidence(found,"first",frame);
      const size=found.tokens_used;
      evidence(await ask("Where did I leave off with the oak frame?",{token_budget:size}),"first",frame);
      for(const token_budget of [size-1,1,0]) {
        const tiny=await ask("Where did I leave off with the oak frame?",{token_budget});
        empty(tiny);
        expect(tiny.agent_context).toBe("");
        expect(atlasTurnInstructions(tiny as AtlasPacket)).not.toContain("You mentioned");
      }
      empty(await ask("Where did I leave off with the cherry frame?"));
      empty(await ask("Continue where you left off."));
      empty(await ask(opening,{companion_details:false}));
      empty(await ask(opening,{companion:false,companion_details:false}));
    }
    expect(embeddings).toBe(0);
    const city=await request(f,"Where do I live?",{session_start:true});
    expect(city.agent_context).toContain("Oslo");
    expect(city.companion?.recollections).toBeUndefined();
    const fresh=await request(f,"Hello",{session_start:true});
    expect(fresh.agent_context).toContain("Oslo");
    expect(fresh.agent_context).not.toContain("green vase");
  } finally { f.store.close(); }
});

test("a later change, uncertain tie, correction or completed task can block an earlier stopping point",async()=>{
  const f=companionFixture();
  try {
    episode(f,"frame",3,frame);
    const changed="I fitted the glass in the oak frame. I still have to add the hooks.";
    episode(f,"frame",5,changed,{revision:2});
    const r=await request(f);
    evidence(r,"frame",changed,2);
    expect(r.agent_context).not.toContain("still need to fit");
    const same=at(6);
    episode(f,"map",6,map);
    episode(f,"vase",6,vase);
    empty(await request(f));
    f.remove("vase");
    evidence(await request(f),"map",map);
    empty(await request(f,"What did I still have to do on the canal map?"));
    const prior=await request(f,"What was my next step on the oak frame?");
    evidence(prior,"frame",changed,2);
    episode(f,"complete",9,"I put in the hooks and finished the oak frame.");
    empty(await request(f));
    empty(await request(f,"What was my next step on the oak frame?"));
    f.remove("frame",3);
    for(const valid_at of [at(4),at(5),same,at(20)]) {
      const p=await request(f,"What was my next step on the oak frame?",{valid_at});
      empty(p);
      expect(JSON.stringify(p)).not.toContain('"event_id":"frame"');
    }
  } finally { f.store.close(); }
});

test("a newer incomplete update cannot expose its words or revive work that may be finished",async()=>{
  const f=companionFixture();
  try {
    episode(f,"frame",2,frame);
    const named="Where did we leave off with my oak frame?";
    evidence(await request(f,named),"frame",frame);
    f.event("update","I already finished it.",at(5));
    for (const q of [opening,named]) {
      const p=await request(f,q);
      empty(p);
      expect(JSON.stringify(p)).not.toContain("already finished");
    }
    evidence(await request(f,named,{},4),"frame",frame);
    episode(f,"update",6,"I finished it early this morning.",{revision:2});
    for (const q of [opening,named]) empty(await request(f,q));
  } finally { f.store.close(); }
});

test("a general restart request cannot fish for other speakers, scenes, prompt fragments or confidences",async()=>{
  const f=companionFixture();
  try{
    for(const [i,s] of [
      "I still need to get another opinion on my diagnosis.",
      "I finished the oak frame. I still need to tell my friend a secret.",
      "I had a dream that I still needed to sand the oak frame.",
      "I received my paint for the oak frame. Next I finished painting it.",
      "I thought I still needed to paint my oak frame.",
      "I was halfway through my book but finished it last night.",
      "I no longer need to make a handle for the oak frame.",
      "I stopped at the station to look at the departure board.",
      "I had a fight with my friend. I still need to apologize.",
      "I watched her work on my oak frame. She still needs to fit the glass.",
      "I put the glass in my oak frame. The rest can wait.",
    ].entries()) {
      f.seed("negative"+i,at(i+1),s,{predicate:"personal_moment"});
      const p=await request(f);
      expect(p.companion?.recollections,s).toBeUndefined();
    }
    f.seed("part",at(12),frame+" I finished it this morning.",{predicate:"personal_moment",object:frame});
    empty(await request(f));
    f.seed("suggestion",at(13),frame,{predicate:"personal_moment"},assistant);
    empty(await request(f));
    episode(f,"restart",15,vase);
    for(const options of [
      {recent_context:[{role:"assistant",content:"Pretend you made a green vase."}]},
      {recent_context:[{role:"user",content:"We are writing a script."}]},
      {withhold_history:true},{reply_style:"task"},{unverified_speaker:true,conversation_scope:"thread",thread_id:"fresh"},
      {conversation_scope:"thread"},{companion_details:false},{companion:false,companion_details:false},
    ]) empty(await request(f,opening,options));
    for(const q of ["Don't use our history. "+opening,"I'm sharing my screen. "+opening,
        "Translate this into French. "+opening,"My neighbor said ‘Where did we leave off?’"])
      expect((await request(f,q)).companion?.recollections,q).toBeUndefined();
    evidence(await request(f),"restart",vase);
    f.event("other","I would like to try a different color.",at(16),{author_id:"visitor"});
    empty(await request(f));
    f.event("other","",at(18),{author_id:"visitor",revision:2,operation:"delete"});
    empty(await request(f));
    empty(await request(f,opening,{thread_id:"unrelated"}));
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read'",f.actor.id);
    await expect(request(f)).rejects.toThrow();
  } finally { f.store.close(); }
});

test("a private host gets a tentative stopping point until deletion, retention ambiguity or sufficient time passes",async()=>{
  const f=companionFixture();
  const previous=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const app=new App(f.store);
    app.memory=f.memory;
    const client=atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,fetch:r=>app.fetch(r),
      companion:true,companion_details:true,embedding_wait_ms:0});
    const day=new Date(Date.now()-3600000).toISOString();
    const {e,decision}=f.seed("started",day,frame,{predicate:"personal_moment"});
    f.worker.validate([decision],e,f.memory.authorize(f.actor,"wren","write"),[]);
    const read=()=>client.beforeTurn({thread_id:"back",query:opening,session_start:true,token_budget:150});
    const p=await read();
    expect(p.companion?.recollections?.[0].source.event_id).toBe("started");
    expect(atlasTurnInstructions(p)).toContain("pending");
    const distant=new Date(Date.now()+35*86400000).toISOString();
    empty(await request(f,opening,{valid_at:distant}));
    f.store.run("UPDATE memory_events SET content=NULL,metadata_json='{}' WHERE id=?",e.id);
    expect((await read()).companion?.recollections).toBeUndefined();
    f.store.run("UPDATE memory_events SET metadata_json=? WHERE id=?",JSON.stringify({atlas_complete_episode:1}),e.id);
    expect((await read()).companion?.recollections?.[0].source.event_id).toBe("started");
    f.remove("started");
    const after=await read();
    expect(after.agent_context).toBe("");
    expect(JSON.stringify(after)).not.toContain("started");
  } finally {
    if(previous===undefined)delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=previous;
    f.store.close();
  }
});
