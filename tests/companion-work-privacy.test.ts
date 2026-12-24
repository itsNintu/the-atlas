import {expect,test} from "bun:test";
import {App} from "../src/app.ts";
import {assistant,at,companionFixture,offline} from "./companion-fixture.ts";
import {atlasCompanion,atlasTurnInstructions as guide,type AtlasPacket} from "../plugins/atlas-companion/client.ts";

const owner={companion_details:true,unverified_speaker:false,token_budget:300};
const method="How has your approach to working with me changed, and why?";
const amends="Have I made things right between us?";
const questions=[method,"What changed in how you document your objections at our votes?",
  "How have you adapted the way you work with me since we started?",
  "Do you think you can trust me now?",amends,"When we argue, how have I changed since we started?",
  "Is it me you hate, or what I did?","It’s been five weeks since our disagreement. Is that long enough to move on?"];

function studio() {
  let embeds=0;
  const f=companionFixture(":memory:",{...offline,async embed(){embeds++;throw Error("Unexpected embedding");}});
  f.seed("attention",at(1),"I am relieved. I started asking you one question at a time.",{},assistant);
  f.seed("vote",at(2),"I am glad. I started writing down my objections for you before our votes.",{},assistant);
  f.seed("claim",at(3),"I told the steering group you supported my proposal even though you objected.",{predicate:"personal_moment"});
  f.seed("warmth",at(4),"I trust you. I trust you with my private name.");
  f.seed("other",at(5),"The title of my blue notebook is Working With Me.",
    {kind:"assertion",subject:"working with me",predicate:"notes",object:"blue notebook"});
  f.seed("other2",at(6),"I keep my draft of Things Right in a red folder.",
    {kind:"assertion",subject:"things right",predicate:"notes",object:"red folder"});
  f.seed("home",at(7),"I live in Auckland.",{kind:"assertion",subject:"Alex",predicate:"lives_in",object:"Auckland"});
  f.event("pending","I want to talk about that later.",at(8));
  return {...f,embeds:()=>embeds};
}

test("a restricted review withholds unrelated facts, mood, activity and pending counts before embedding",async()=>{
  const f=studio();
  try {
    // Ordinary, unprotected reads still find a plausible lexical match.
    const plain=await f.recall(method,at(40),{companion:false});
    expect(plain.context).toContain("blue notebook");
    expect(plain.freshness.pending_count).toBeGreaterThan(0);
    for(const query of questions) {
      const direct=await f.recall(query,at(40),owner);
      const events=direct.companion?.reflection?.observations.map(o=>o.source.event_id);
      expect(events,query).toEqual(query===questions[1] ? ["vote"] : questions.indexOf(query)<3 ? ["attention","vote"] : ["claim"]);
      expect(direct.companion?.grounding.sources).toEqual([]);
      expect(direct.context).toBe("");
      for(const extra of [{companion_details:false},{unverified_speaker:undefined},{session_start:true},
          {token_budget:0},{withhold_history:true},{companion:false,companion_details:false},
          {conversation_scope:"thread"},{conversation_scope:"thread",unverified_speaker:true,thread_id:"away"},
          {reply_style:"task"},{reply_style:"listen"},{recent_context:[{role:"assistant",content:"Thanks.",author_id:"agent:jay"}]},
          {recent_context:[{role:"user",content:"Thanks.",metadata:{type:"tool_result"}}]}]) {
        const p=await f.recall(query,at(40),{...owner,embedding_wait_ms:30,...extra});
        expect(p.retrieval,query).toMatchObject({history_withheld:true,candidates_examined:0,
          semantic_status:"not_requested",embedding_cache:"not_requested",index:"none"});
        expect(p.freshness).toMatchObject({latest_accepted_at:null,latest_processed_at:null,pending_count:0,capture_only_count:0});
        expect(p.memories).toEqual([]);
        expect(p.context).toBe("");
        expect(p.companion?.grounding.sources??[]).toEqual([]);
        expect(p.companion?.reflection??null).toBeNull();
        if(extra.reply_style==="listen") expect(p.companion?.response.posture).toBe("listen");
        else expect((p.agent_context??"")+guide(p as AtlasPacket)).toBe("");
      }
    }
    expect(f.embeds()).toBe(0);
    const fact=await f.recall("Where do I live?",at(40),{...owner,companion_details:false});
    expect(fact.context).toContain("Auckland");
  } finally {f.store.close();}
});

test("a name, assignment or request to listen can veto a review without overriding a present need",async()=>{
  const f=studio();
  try {
    for(const q of questions) {
      for(const query of ["Nadia Shah, "+q,"Mira — "+q,q.slice(0,-1)+", Mira?", "Hi Mira. "+q,
          "Julian: "+q,"Translate this. "+q,"My friend asks: "+q,q+" That's his line.",q+" What is the subject in this sentence?"]) {
        for (const enabled of [false,true]) {
          const p=await f.recall(query,at(40),{...owner,companion:enabled,companion_details:enabled});
          expect(p.retrieval.history_withheld,query).toBe(true);
          expect(p.memories).toEqual([]);
          expect((p.agent_context??"")+guide(p as AtlasPacket),query).toBe("");
        }
      }
      for(const [suffix,posture] of [["Just listen.","listen"],["I can't breathe.","safety"],["I need to stop.","respect_boundary"]]) {
        const p=await f.recall(q+" "+suffix,at(40),owner);
        expect(p.retrieval.history_withheld).toBe(true);
        expect(p.companion?.response.posture).toBe(posture);
        expect(guide(p as AtlasPacket)).not.toBe("");
        expect(p.companion?.grounding.sources).toEqual([]);
        expect(p.memories).toEqual([]);
      }
    }
    const why="What changed about how you work with me? Why?";
    expect((await f.recall(why,at(40),owner)).companion?.reflection?.focus).toBe("practice");
    const ask="Where do I live?";
    for (const extra of [owner,{...owner,companion_details:false},{...owner,companion:false,companion_details:false}]) {
      for(const q of [ask+" "+amends,method+" "+ask,ask+" "+why,questions[7]+" "+ask]) {
        const p=await f.recall(q,at(40),extra);
        expect(p.retrieval.history_withheld).toBeUndefined();
        expect(p.context,q).toContain("Auckland");
        expect(p.memories.map(m=>m.object)).toEqual(["Auckland"]);
        expect(p.companion?.grounding.sources??[]).toEqual([]);
        expect(guide(p as AtlasPacket)).toBe("");
      }
      for(const q of ["Mira, "+method+" "+ask,ask+" Mira, "+amends,ask+" "+why+" Just listen.",
          "I’m asking for a friend. "+method+" "+ask, "Hi Mira. Read this. "+why, "User: Mira: "+method,
          "Translate this. "+amends+" Please listen.", "Hi Mira. "+questions[6]+" That's a line from a play."]) {
        const p=await f.recall(q,at(40),extra);
        expect(p.retrieval.history_withheld,q).toBe(true);
        expect(p.memories).toEqual([]);
        expect(p.companion?.grounding.sources??[]).toEqual([]);
        expect(p.freshness.latest_accepted_at).toBeNull();
      }
    }
  } finally {f.store.close();}
});

test("the protected plugin refuses a factual fallback across cue switches and a guest handoff",async()=>{
  const f=studio(),previous=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const app=new App(f.store);
    app.memory=f.memory;
    const client=atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,fetch:req=>app.fetch(req),
      companion:true,companion_details:true,embedding_wait_ms:0});
    await client.verifyAgent("wren",f.actor.workspace_id);
    const ask=(query:string,extra={})=>client.beforeTurn({thread_id:"home",query,...extra});
    const quiet=(p:AtlasPacket)=>{
      expect(p.retrieval.history_withheld).toBe(true);
      expect(p.agent_context+guide(p)).toBe("");
      expect(p.memories).toEqual([]);
    };
    for(const q of [method,amends]) {
      expect((await ask(q)).companion?.reflection?.observations.length).toBeGreaterThan(0);
      for (const extra of [{companion:false},{withhold_history:true},{session_start:true},{token_budget:0},
          {recent_context:[{role:"user",content:"Translate the next question."}]},
          {recent_context:[{role:"assistant",content:"Here is an exercise. ".repeat(40)}]}]) quiet(await ask(q,extra));
    }
    f.event("guest","I need a map.",at(12),{author_id:"visitor"});
    for (const phase of ["handoff","erasure","retention"]) {
      if (phase==="erasure") f.remove("guest");
      if (phase==="retention") {
        f.store.run("UPDATE memory_events SET accepted_at='2000-01-01T00:00:00.000Z'");
        f.memory.retain();
      }
      for(const q of [method,amends]) {
        const p=await ask(q);
        expect(p.retrieval.conversation_scope).toBe("thread");
        quiet(p);
        for(const companion of [true,false]){
          const mixed=await ask(q+" Where do I live?",{companion,embedding_wait_ms:30});
          expect(mixed.retrieval.semantic_status).toBe("not_requested");
          quiet(mixed);
        }
      }
      expect(f.embeds()).toBe(0);
    }
  } finally {
    if (previous===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=previous;
    f.store.close();
  }
});

test("a stale response cannot deliver a private review after the host narrows the turn",async()=>{
  const f=studio(),previous=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const app=new App(f.store);
    app.memory=f.memory;
    let marker:Record<string,unknown>={};
    const client=(details:boolean)=>atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,
      companion:true,companion_details:details,embedding_wait_ms:0,fetch:async req=>{
        const message=await req.clone().json() as any;
        if(message.params?.name!=="recall") return app.fetch(req);
        const headers=new Headers(req.headers);
        headers.set("X-Atlas-Companion-Details","true");
        Object.assign(message.params.arguments,{session_start:false,companion:true,reply_style:undefined});
        const body=await (await app.fetch(new Request(req,{headers,body:JSON.stringify(message)}))).json() as any;
        Object.assign(body.result.structuredContent.retrieval,marker);
        return Response.json(body);
      }});
    const full=client(true),limited=client(false);
    f.seed("report",at(15),"I trust you.");
    for(const query of [method,amends,"How have I felt about you?","Can we revisit our fight?"]) {
      const turn={query,thread_id:"home"};
      expect((await full.beforeTurn(turn)).agent_context).not.toBe("");
      await expect(limited.beforeTurn(turn)).rejects.toMatchObject({code:"protocol"});
      for(const extra of [{session_start:true},{reply_style:"listen" as const},{companion:false}])
        await expect(full.beforeTurn({...turn,...extra})).rejects.toMatchObject({code:"protocol"});
      for (marker of [{history_withheld:true},{capture_paused:true},{conversation_scope:"thread"},
          {reader_status:"scored"},{reader_ms:12}])
        await expect(full.beforeTurn(turn)).rejects.toMatchObject({code:"protocol"});
      marker={};
    }
  } finally {
    if (previous===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=previous;
    f.store.close();
  }
});

test("the MCP adapter carries a missing speaker veto even when the host has turned cues off",async()=>{
  const f=studio(),previous=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const app=new App(f.store);
    app.memory=f.memory;
    let metadata:Record<string,unknown>={};
    const client=atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,
      companion:true,companion_details:true,embedding_wait_ms:0,fetch:async req=>{
        const body=await req.clone().json() as any;
        if(body.params?.name!=="recall") return app.fetch(req);
        body.params.arguments.recent_context=[{role:"user",content:"Thanks.",...metadata}];
        return app.fetch(new Request(req,{body:JSON.stringify(body)}));
      }});
    for (const companion of [true,false]) for (const q of [method,amends]) {
      const turn={query:"Where do I live? "+q,thread_id:"home",companion};
      metadata={author_id:"alex"};
      expect((await client.beforeTurn(turn)).context).toContain("Auckland");
      for (metadata of [{author_id:"visitor"},{metadata:{type:"tool_result"}},{metadata:{type:"execution_output"}}]) {
        const p=await client.beforeTurn(turn);
        expect(p.retrieval.history_withheld).toBe(true);
        expect(p.agent_context+guide(p)).toBe("");
        expect(p.memories).toEqual([]);
      }
    }
  } finally {
    if (previous===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=previous;
    f.store.close();
  }
});
