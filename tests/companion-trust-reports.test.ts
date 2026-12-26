import {expect,test} from "bun:test";
import {atlasCompanion,atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {App} from "../src/app.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const owner={companion_details:true,unverified_speaker:false,token_budget:300};
const review="Could you remind me what I said about trusting you?";
const writing="I trust you with my writing.", doubt="I’m not sure I can trust you.";
const reports=(p:AtlasPacket)=>p.companion?.reflection?.observations??[];
const ids=(p:AtlasPacket)=>reports(p).map(o=>o.source.event_id);
const tell=(f:ReturnType<typeof companionFixture>,key:string,day:number,text:string)=>{
  const {decision,e,id}=f.seed(key,at(day),text);
  expect(companionEpisodeAllowed(decision,e),text).toBe(true);
  return id;
};

test("a protected owner can review limited trust and later uncertainty without granting permission",async()=>{
  const f=companionFixture(), prior=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const app=new App(f.store);
    app.memory=f.memory;
    const host=(unverified_speaker=false,companion_details=true)=>atlasCompanion({
      endpoint:"https://example.invalid/mcp",token:f.owner.token,fetch:req=>app.fetch(req),
      companion:true,unverified_speaker,companion_details,embedding_wait_ms:0,
    });
    const client=host();
    await client.verifyAgent("wren",f.actor.workspace_id);
    const request={query:review,thread_id:"visit",token_budget:300};
    const ask=(extra={})=>client.beforeTurn({...request,...extra});
    tell(f,"doubt",17,doubt);
    tell(f,"limited",4,writing);
    const p=await ask();
    expect(ids(p)).toEqual(["limited","doubt"]);
    expect(reports(p)).toMatchObject([
      {source:{occurred_at:at(4),role:"user"},signals:["user said they trusted you with their writing"]},
      {source:{occurred_at:at(17),role:"user"},signals:["user said they were unsure about trusting you"]},
    ]);
    expect(p.agent_context).toContain("No permission");
    expect(p.agent_context).not.toMatch(/did not trust|lost trust|I trust you|I’m not sure/);
    expect(atlasTurnInstructions(p)).toContain("leave the present open");
    expect(p.context).toBe("");
    expect(p.memories).toEqual([]);
    expect(p.companion?.grounding.sources).toEqual([]);
    expect(p.companion?.recollections).toBeUndefined();
    expect(p.tokens_used).toBe(memoryTokens(p.agent_context));
    expect(ids(await ask({token_budget:p.tokens_used-1}))).toEqual([]);
    expect(ids(await ask({token_budget:p.tokens_used}))).toEqual(ids(p));
    for (const hidden of [await host(true).beforeTurn(request),await host(false,false).beforeTurn(request),
      await ask({companion:false}),await ask({withhold_history:true}),await ask({session_start:true}),
      await ask({reply_style:"task"}),await ask({recent_context:[{role:"user",content:"Let's rehearse a scene."}]})]){
      expect(hidden.retrieval.history_withheld).toBe(true);
      expect(ids(hidden)).toEqual([]);
      expect(JSON.stringify(hidden)).not.toMatch(/their writing|unsure about trusting/);
    }
    expect((await ask({query:"Do you think you have my trust?"})).companion?.reflection?.connection).toBe("trust_open");
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(2);
    f.remove("doubt");
    expect(ids(await ask())).toEqual(["limited"]);
    f.remove("limited");
    expect(ids(await ask())).toEqual([]);
  } finally {
    if (prior===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=prior;
    f.store.close();
  }
});

test("time, negation and the named object survive correction, retention and removal",async()=>{
  const f=companionFixture();
  const ask=async(query:string,extras={})=>await f.recall(query,at(80),{...owner,...extras}) as AtlasPacket;
  const query="Can you tell me when I mentioned trusting you with my music?";
  try {
    const original=tell(f,"wrong",1,"I trusted you with my music.");
    tell(f,"other",4,"I trust you with my paintings.");
    tell(f,"late",6,"I can't trust you with my music anymore.");
    const before=await ask(query);
    expect(ids(before)).toEqual(["wrong","late"]);
    expect(before.agent_context).not.toContain("paintings");
    expect(before.agent_context).toContain("2026-01-01 user recalled that they trusted you with their music");
    expect(before.agent_context).toContain("2026-01-06 user said they could not trust you with their music anymore");
    expect(before.companion?.reflection?.report_dates).toBe(true);
    f.seed("amended",at(9),"I never trusted you with my music.",{change:{type:"correction",target_ids:[original]}});
    const corrected=await ask(query);
    expect(ids(corrected)).toEqual(["late","amended"]);
    expect(corrected.agent_context).toContain("never trusted you with their music");
    expect(corrected.agent_context).not.toContain("2026-01-01");
    expect(ids(await ask(query,{valid_at:at(6)}))).not.toContain("late");
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();f.memory.retain();
    expect(f.store.one("SELECT COUNT(*) n FROM memory_events WHERE content IS NOT NULL").n).toBe(0);
    expect((await ask(query)).agent_context).toBe(corrected.agent_context);
    f.event("late","I used a different title.",at(11),{revision:2});
    expect(ids(await ask(query))).toEqual(["amended"]);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    await expect(ask(query)).rejects.toMatchObject({code:"memory_grant_required"});
  } finally { f.store.close(); }
});

test("earlier doubt, affection and distance require their own direct witnesses",async()=>{
  const f=companionFixture();
  const ask=async(query:string)=>await f.recall(query,at(50),owner) as AtlasPacket;
  try {
    tell(f,"first",1,"I wasn't sure if I could trust you.");
    tell(f,"second",2,"I have doubts about trusting you.");
    tell(f,"third",3,"I care about you as a friend.");
    tell(f,"fourth",4,"I feel more distant from you.");
    const time=await ask("Do you recall when I mentioned being unsure about trusting you?");
    expect(ids(time)).toEqual(["first","second"]);
    expect(atlasTurnInstructions(time)).toContain("2026-01-02");
    expect(atlasTurnInstructions(time)).toContain("I can’t date the feeling itself");
    expect(ids(await ask("Was I ever in love with you?"))).toEqual([]);
    expect(ids(await ask("Have I ever expressed affection for you?"))).toEqual(["third"]);
    expect(ids(await ask("What have I said about how close I feel to you?"))).toEqual(["fourth"]);
    const full=await ask("How have my feelings toward you changed?");
    expect(ids(full)).toEqual(["first","second","third","fourth"]);
    expect(full.agent_context).toContain("as a friend");
    expect(full.agent_context).toContain("felt more distant from you");
  } finally { f.store.close(); }
});

test("an unapproved, borrowed, conditional or sensitive subject cannot fill a named trust question",async()=>{
  const f=companionFixture();
  const ask=async(query:string)=>await f.recall(query,at(50),owner) as AtlasPacket;
  try {
    for (const [i,text] of [
      "He said, ‘I trust you with my writing.’","I trust you with my writing, Mira.","I trust you with my debt.",
      "If I trust you with my writing, will you help?","I trust you with my writing. I was only acting.",
      "I trust you with my writing only if you will keep it private.","I trust you with my medication.",
      "I trust you with my writing and you must publish it.","I trust you with my diary.",
      "I don't know if Mira can trust you.","I wasn't sure if I could trust you in the play.",
    ].entries()) f.seed("bad"+i,at(i+1),text,{predicate:"personal_moment"});
    f.seed("voice",at(12),writing,{},assistant);
    f.seed("clipped",at(13),writing+" On one condition.",{object:writing});
    f.seed("off",at(14),writing,{},{companion_curation:false});
    f.seed("weak",at(15),writing,{confidence:.4});
    f.seed("parts",at(16),writing,{},{metadata:{part_count:2}});
    f.seed("borrowed",at(17),writing,{},{evidence_root_ids:["story:voice"]});
    for (const query of [review,"What have I trusted you with?","Did I say I trust you with my diary?"]){
      const p=await ask(query);
      expect(ids(p)).toEqual([]);
      expect(JSON.stringify(p)).not.toMatch(/writing|Mira|diary|debt|medication/);
    }
    tell(f,"mine",20,writing);
    expect(ids(await ask("What did I say I could trust you with?"))).toEqual(["mine"]);
    for (const q of ["What caused me to trust you?","Did I say you trusted me?","Did I say I trust you with my work?",
      "Did I say I trusted you to publish it?","How did I explain zero trust?","My screen is shared. "+review,
      "Translate this. "+review,"Mira, "+review]) expect(ids(await ask(q)),q).toEqual([]);
  } finally { f.store.close(); }
});

test("a proposed comparison cannot supply a missing account, its order or a cause",async()=>{
  const f=companionFixture();
  const ask=async(query:string)=>await f.recall(query,at(35),owner) as AtlasPacket;
  try {
    const trust="Did I tell you I trusted you with my art, then express doubts about trusting you?";
    const close="Did I say I cared about you, then say I felt distant from you?";
    tell(f,"doubt",6,doubt);
    tell(f,"distance",7,"I feel distant from you.");
    expect(ids(await ask(trust))).toEqual([]);
    expect(ids(await ask(close))).toEqual([]);
    tell(f,"art",9,"I trust you with my art.");
    tell(f,"unrelated",10,"I trust you with my designs.");
    tell(f,"care",7,"I care about you.");
    const limited=await ask(trust);
    expect(ids(limited)).toEqual(["doubt","art"]);
    expect(limited.agent_context).not.toContain("designs");
    expect(limited.agent_context).toContain("causes of the feelings open");
    const tied=await ask(close);
    expect(ids(tied).sort()).toEqual(["care","distance"]);
    expect(tied.agent_context).not.toContain("→");
    expect(tied.agent_context).toContain("no known order");
    f.remove("doubt");
    expect(ids(await ask(trust))).toEqual([]);
  } finally { f.store.close(); }
});

test("only and whether can qualify a particular subject without authorizing a conditional",async()=>{
  const f=companionFixture();
  const ask=async(query:string)=>await f.recall(query,at(28),owner) as AtlasPacket;
  try {
    tell(f,"limit",1,"I trust you only with the rough draft.");
    tell(f,"reservation",9,"I don't know if I can trust you with the rough draft.");
    tell(f,"other",11,"I only trust you with my sketches.");
    f.seed("condition",at(13),"I trust you only with the rough draft if you promise.",{predicate:"personal_moment"});
    const q="Did I say I trusted you with the rough draft?";
    const p=await ask(q);
    expect(ids(p)).toEqual(["limit","reservation"]);
    expect(p.agent_context).toContain("trusted you only with the rough draft");
    expect(p.agent_context).toContain("unsure about trusting you with the rough draft");
    expect(p.agent_context).not.toMatch(/sketches|promise|lost trust/);
    expect(ids(await ask("When did I tell you I was unsure if I could trust you with the rough draft?"))).toEqual(["reservation"]);
    expect(ids(await ask("Did I say I trusted you with my final draft?"))).toEqual([]);
  } finally { f.store.close(); }
});

test("a trust declaration is neither a reason for trust nor a reason for the listener's feelings",async()=>{
  const f=companionFixture();
  try {
    tell(f,"first",2,"I trust you with my garden.");
    tell(f,"second",8,"I have doubts about trusting you.");
    for (const query of ["Can you remind me why I trusted you with my garden?","What made me trust you?",
      "What made me stop trusting you?","What made you trust me?","Do you remember why you trusted me?",
      "Could you remind me why I doubted you?","How did my doubts about trusting you begin?"]) {
      const p=await f.recall(query,at(15),owner) as AtlasPacket;
      expect(ids(p),query).toEqual([]);
      expect(p.companion?.recollections,query).toBeUndefined();
      expect(p.agent_context,query).not.toMatch(/garden|user (?:said|told)|I have doubts/i);
    }
  } finally { f.store.close(); }
});
