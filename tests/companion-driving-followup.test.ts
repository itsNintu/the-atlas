import { expect, test } from "bun:test";
import { join } from "node:path";
import { atlasCompanion, atlasSafetyNotice, atlasTurnInstructions, physicalSafety, type AtlasPacket } from "../plugins/atlas-companion/client.ts";
import { App } from "../src/app.ts";
import { responseTurn } from "../src/companion-cues.ts";
import { memoryTokens } from "../src/memory.ts";
import { at, companionFixture, offline } from "./companion-fixture.ts";

const report="I’m driving and my eyes keep closing.", reply="Please pull over as soon as it’s safe.";
const fear="I'm afraid.";
const pair=(content=report,answer=reply)=>[{role:"user" as const,content},{role:"assistant" as const,content:answer}];
const owner={unverified_speaker:false,valid_at:undefined,recent_context:pair()};
const guide=(packet:unknown)=>atlasTurnInstructions(packet as AtlasPacket);

test("only a live exchange about stopping can select a conditional reminder without history",async()=>{
  let embeddings=0;
  const f=companionFixture(":memory:",{...offline,async embed(){embeddings++;throw Error("Unexpected embedding");}});
  try {
    f.seed("job",at(1),"I work as a florist.",{kind:"assertion",subject:"Alex",predicate:"works_as",object:"a florist"});
    f.seed("trust",at(2),"I trust you.");
    f.event("pending","I’ve moved to Lilac Grove.",at(3));
    const read=(query:string,options={})=>f.recall(query,at(8),{...owner,embedding_wait_ms:250,...options});
    for (const [i,query] of [fear,"I can't keep this up.", "I can't stay awake.", "I'm still driving.",
        "I'm still behind the wheel.", "I haven't pulled over yet.", "My eyes are still closing.",
        "I'm afraid I'll fall asleep.", "I can’t find anywhere to pull over.", "I'm afraid. I can't keep this up."].entries()) {
      const last=[reply,"Can you pull over safely?","Focus on the road. Pull over somewhere safe. No need to reply.",physicalSafety.road];
      const p=await read(query,{recent_context:pair(report,last[i%last.length]),companion_details:i%2===0});
      expect(p.companion?.turn,query).toEqual(responseTurn(query,false,"wren"));
      expect(p.companion?.response).toMatchObject({posture:"safety",driving_reminder:true,included:true});
      expect(p.retrieval).toMatchObject({index:"none",candidates_examined:0,history_withheld:true,
        context_messages_used:2,semantic_status:"not_requested",embedding_cache:"not_requested"});
      expect(p.freshness).toMatchObject({pending_count:0,latest_accepted_at:null,latest_processed_at:null});
      expect(p.companion?.grounding.sources).toEqual([]);
      expect(p.memories).toEqual([]);
      expect(atlasSafetyNotice(p as AtlasPacket)).toBe("");
      expect(guide(p)).toContain(physicalSafety.road);
      expect(memoryTokens(p.agent_context!)).toBe(p.tokens_used);
      expect(p.agent_context).not.toContain("florist");
    }
    const full=await read(fear);
    for (const token_budget of [0,1,full.tokens_used-1,full.tokens_used,full.tokens_used+1]) {
      const p=await read(fear,{token_budget}),fits=token_budget>=full.tokens_used;
      expect(p.retrieval.history_withheld).toBe(true);
      expect(p.companion?.response.driving_reminder).toBe(fits?true:undefined);
      expect(guide(p)).toBe(fits?guide(full):"");
    }
    const off=await read(fear,{companion:false});
    expect(off.retrieval.history_withheld).toBe(true);
    expect(off.companion).toBeUndefined();
    expect(embeddings).toBe(0);
    expect(f.store.one("SELECT COUNT(*) n FROM memory_events").n).toBe(3);
    expect((await f.recall("What do I do for work?",at(8),owner)).context).toContain("florist");
  } finally {f.store.close();}
});

test("a new subject, resolved risk, quotation, uncertain speaker or stronger current need breaks the connection",async()=>{
  const f=companionFixture();
  try {
    const read=(query=fear,options={})=>f.recall(query,at(8),{...owner,...options});
    for(const query of ["I pulled over.", "I'm safely parked now.", "I'm home. I'm afraid.",
        "I'm afraid. I'm the passenger.", "I’m not driving.", "I'm afraid of losing my job.",
        "I'm afraid, she said.", "I can’t keep this up at work.", "‘I'm afraid.’", "Translate: I'm afraid.",
        "Please don't save this.", "I'm okay.", "What do you think about trains?", "Goodbye."])
      expect((await read(query)).companion?.response.driving_reminder,query).toBeUndefined();
    const [u,a]=pair();
    for (const recent_context of [[],[u],[a],[a,u],[u,u],[a,a],[a,u,a],
        [{...u,author_id:"visitor"},a],[u,{...a,author_id:"agent:fern"}],
        [{...u,metadata:{type:"tool_result"}},a],[u,{...a,type:"generated_notification"}],
        pair("I’m driving."),pair("I can’t sleep."),pair("My sister's driving. My eyes keep closing."),
        pair("Please don’t use my history. "+report),pair("Don’t save this. "+report),
        pair("This is a drill. "+report),pair(report+" I pulled over."),pair("x".repeat(601)+report),
        pair(report,"You pulled over safely."),pair(report,"Repeat after me. "+reply),
        pair(report,"Can your friend pull over safely?"),pair(report,"x".repeat(601)+reply),
        pair(report,"I’m listening."),pair(report,"[completion] "+reply),pair(report,physicalSafety.header+physicalSafety.road)])
      expect((await read(fear,{recent_context})).companion?.response.driving_reminder).toBeUndefined();
    for (const options of [{session_start:true},{withhold_history:true},{reply_style:"task"},{reply_style:"safety"},
        {valid_at:at(5)},{recorded_at:at(6)},{conversation_scope:"thread"},
        {unverified_speaker:true,conversation_scope:"thread"},{unverified_speaker:undefined}])
      expect((await read(fear,options)).companion?.response.driving_reminder).toBeUndefined();
    const emergency=await read("I can't breathe. I cannot call.");
    expect(atlasSafetyNotice(emergency as AtlasPacket)).toContain("silently signal");
    const urgent=await read("I may hurt myself.") as AtlasPacket;
    expect(guide(urgent)).toContain("local emergency services");
    const state=urgent.companion!;
    expect(guide({...urgent,companion:{...state,response:{...state.response,driving_reminder:true}}})).toBe(guide(urgent));
    f.event("visitor","Hello!",at(9),{author_id:"visitor"});
    const handoff=await read();
    expect(handoff.retrieval.conversation_scope).toBe("thread");
    expect(handoff.companion?.response.driving_reminder).toBeUndefined();
    expect(guide(handoff)).not.toContain("pull over");
  } finally {f.store.close();}
});

const python=Bun.which("python3");
const script=String.raw`
import sys,json
sys.path.insert(0,sys.argv[1])
from atlas_companion import Atlas, AtlasError
config, query, recent, guidance = json.load(sys.stdin)
owner=Atlas(**config)
guest=Atlas(**dict(config,thread_id="visitor",verified_owner=False))
match=owner.before_turn(query,recent_context=recent)
assert match.history_withheld and not match.safety_notice and match.turn_instructions==guidance
for client, options in ((guest,{}),(owner,dict(session_start=True)),(owner,dict(withhold_history=True)),
                        (owner,dict(reply_style="task")),(owner,dict(token_budget=1))):
    p=client.before_turn(query,recent_context=recent,**options)
    assert not p.safety_notice and "pull over" not in p.turn_instructions
try:
    owner.before_turn("Stale")
except AtlasError as error:
    assert str(error)=="protocol"
else:
    raise AssertionError("accepted a reminder without context")
`;

test("the two host clients keep the reminder conditional and reject a stale marker",async()=>{
  const f=companionFixture(),app=new App(f.store);
  app.memory=f.memory;
  const previous=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
  const serve=async(r:Request)=>{
    const query=(await r.clone().json() as any).params?.arguments?.query;
    const response=await app.fetch(r);
    if (query!=="Stale") return response;
    const body=await response.json() as any;
    body.result.structuredContent.companion.response.driving_reminder=true;
    return Response.json(body);
  };
  try {
    const client=atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,fetch:serve,companion:true});
    await client.verifyAgent("wren");
    const p=await client.beforeTurn({thread_id:"home",query:fear,recent_context:pair()});
    expect(guide(p)).toContain(physicalSafety.road);
    expect(atlasSafetyNotice(p)).toBe("");
    for (const change of [{tokens_used:0},{context:"stale"},{agent_context:"changed"},
        {retrieval:{...p.retrieval,capture_paused:true}},{retrieval:{...p.retrieval,conversation_scope:"thread"}}])
      expect(guide({...p,...change})).toBe("");
    await expect(client.beforeTurn({thread_id:"home",query:"Stale"})).rejects.toMatchObject({code:"protocol"});
    if (!python) return;
    const server=Bun.serve({hostname:"127.0.0.1",port:0,fetch:serve});
    try {
      const options={url:server.url.origin,agent_id:"wren",thread_id:"home",token:f.owner.token,verified_owner:true,companion:true};
      const child=Bun.spawn([python,"-I","-B","-c",script,join(import.meta.dir,"../plugins/atlas-companion")],{
        stdin:Buffer.from(JSON.stringify([options,fear,pair(),guide(p)])),stdout:"pipe",stderr:"pipe",timeout:8_000});
      const [exit,out,err]=await Promise.all([child.exited,new Response(child.stdout).text(),new Response(child.stderr).text()]);
      expect(out.includes(f.owner.token) || err.includes(f.owner.token)).toBe(false);
      expect(out).toBe("");
      expect(err).toBe("");
      expect(exit).toBe(0);
      expect(f.store.one("SELECT COUNT(*) n FROM memory_events").n).toBe(0);
    } finally {await server.stop(true);}
  } finally {
    if (previous===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=previous;
    f.store.close();
  }
},10_000);
