import {expect,test} from "bun:test";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {atlasCompanion,atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {App} from "../src/app.ts";
import type {Decision} from "../src/inference.ts";
import {Store,now} from "../src/store.ts";
import {at,assistant,companionFixture} from "./companion-fixture.ts";

const details={token_budget:160,unverified_speaker:false,companion_details:true};
const duration="How long have we been talking?";
const history="How has our relationship changed?";
const returning="Do you remember me?";
const known="I wrote my cousin's initials on my first kite.";
const moment={predicate:"personal_moment"};
type Fixture=ReturnType<typeof companionFixture>;
const endpoints=(p:Awaited<ReturnType<Fixture["recall"]>>)=>p.companion?.reflection?.observations.map(o=>o.source.event_id);

test("earlier messages establish contact across years without implying closeness or an emotional history",async()=>{
  const f=companionFixture();
  try {
    const now=at(2924);
    const initial=await f.state("Hello",now,details);
    const empty=await f.recall(duration,now,details);
    expect(atlasTurnInstructions(empty as AtlasPacket)).toContain("no supported date");
    f.seed("late",at(2923),"I was nervous after the horse show.");
    for(let i=1;i<96;i++) {
      const {decision,e}=f.seed("day"+i,at(i*30),"I kept the violet ribbon for kite number "+i+".",moment);
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
    }
    f.seed("early",at(1),known,moment);
    for(const query of [returning,duration,history,"What has changed between us over the years?",
        "When did we first meet?","How long have we known each other?","Wren, how far back do our chats go?"]) {
      const p=await f.recall(query,now,{...details,thread_id:"new",session_start:true});
      const state=p.companion!;
      expect(endpoints(p),query).toEqual(["early","late"]);
      expect(state.reflection?.observations.every(o=>o.signals.length===0)).toBe(true);
      expect(state.relationship).toEqual(initial.relationship);
      expect(state.emotions).toEqual(initial.emotions);
      expect(state.character).toEqual(initial.character);
      expect(state.grounding.independent_experiences).toBe(0);
      expect(p.agent_context).toContain("at least 8 years apart");
      expect(p.agent_context).toContain("2026-01-01, 2034-01-01");
      expect(p.memories).toEqual([]);
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      expect(atlasTurnInstructions(p as AtlasPacket)).toContain("examples of contact");
      expect(JSON.stringify(p)).not.toMatch(/violet|ribbon|nervous|horse|kite|cousin/i);
    }
    f.remove("early");
    f.remove("late");
    const report=await f.recall(duration,now,{...details,response_format:"native-v1"});
    expect(endpoints(report)).toEqual(["day1","day95"]);
    expect(report.agent_context).toContain("at least 7 years apart");
    f.seed("trust",at(2923),"I trust you with the rough draft.");
    expect(endpoints(await f.recall(history,now,details))).toEqual(["trust"]);
    expect(endpoints(await f.recall(duration,now,details))).toEqual(["day1","trust"]);
  } finally {f.store.close();}
});

test("the date examples and limits fit together or are left out together",async()=>{
  const f=companionFixture();
  try {
    f.seed("start",at(1),known,moment);
    f.seed("end",at(366,11),"I kept my train pass in my clarinet case.",moment);
    const baseline=await f.recall(duration,at(401),details);
    expect(baseline.agent_context).not.toContain("years apart");
    expect(baseline.agent_context).not.toContain("1 year apart");
    for (const token_budget of [0,1,12,32,baseline.tokens_used-1,baseline.tokens_used,120]) {
      const p=await f.recall(duration,at(401),{...details,token_budget});
      const fits=token_budget>=baseline.tokens_used;
      expect(p.agent_context).toBe(fits?baseline.agent_context:"");
      expect(p.companion?.response.milestones_included??false).toBe(fits);
      expect(!!atlasTurnInstructions(p as AtlasPacket)).toBe(fits);
      expect(endpoints(p)??[]).toEqual(fits?["start","end"]:[]);
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      expect(p.tokens_used).toBeLessThanOrEqual(token_budget);
    }
    f.seed("also",at(1,17),"I drew a dragon on the back of my concert programme.",moment);
    expect(endpoints(await f.recall(duration,at(3),details))).toEqual(["start"]);
    f.event("start",known,at(4),{revision:2});
    expect(endpoints(await f.recall(duration,at(3),details))).toEqual(["also"]);
    f.remove("also");
    expect(endpoints(await f.recall(duration,at(3),details))).toEqual([]);
    expect(endpoints(await f.recall(duration,at(401),{...details,recorded_at:"2000-01-01T00:00:00Z"}))).toEqual([]);
  } finally {f.store.close();}
});

test("ordinary tasks, quoted questions, audiences, prior restrictions and disabled details cannot request a timeline",async()=>{
  const f=companionFixture();
  try {
    f.seed("private",at(1),known,moment);
    const outside={role:"user",content:"I'm still sharing my screen."};
    for(const query of ["Hi!", "What time is it?", "Do you love me?", "I trust you.", "Do you remember me from work?",
        "When did we first meet our teacher?","Do you remember me? I'm sharing my screen.", "How long have we been talking about the lake?",
        "Mina, when did we first meet?", "Please forget me.", "Write a scene. Do you remember me?",
        "Can you translate ‘When did we first meet?’", "When did we first talk? That's my line.",
        "What should I do if our relationship has changed over time?", "How has our relationship with coffee changed since we met?",
        "Could we do a workshop about how our relationship changed since we met?","How are you doing?","When did we first meet? No personal details."]) {
      const p=await f.recall(query,at(40),details);
      expect(p.agent_context,query).not.toContain("2026-01-01");
      expect(endpoints(p)??[],query).toEqual([]);
    }
    for(const query of [returning,duration,history]) for(const extra of [
      {companion_details:false}, {unverified_speaker:undefined}, {reply_style:"task"}, {reply_style:"listen"},
      {companion:false,companion_details:undefined}, {recent_context:[outside]},
      ...["I'm sharing my screen.","I'm a guest using this account.","Please translate the following line.",
          "We're role-playing.","Do not use our history.","I was writing about "+"poetry ".repeat(100)]
        .map(content=>({recent_context:[{role:"user",content},{role:"assistant",content:"Go on."}]})),
      {thread_id:"anonymous",conversation_scope:"thread",unverified_speaker:true},
      {thread_id:"new",conversation_scope:"thread"},
    ]) {
      const p=await f.recall(query,at(40),{...details,...extra});
      expect(p.agent_context??"").not.toContain("2026-01-01");
      expect(endpoints(p)??[]).toEqual([]);
    }
    expect(endpoints(await f.recall(duration,at(40),details))).toEqual(["private"]);
  } finally {f.store.close();}
});

test("only current, direct, curated messages in the verified audience can supply dates",async()=>{
  const f=companionFixture();
  const read=()=>f.recall(duration,at(80),details);
  try {
    f.seed("assistant",at(1),"I feel proud of the show.",{},assistant);
    f.seed("opted-out",at(2),known,moment,{companion_curation:false});
    f.seed("weak",at(3),known,{...moment,confidence:0.2});
    f.event("pending",known,at(4));
    f.seed("pretend",at(5),"In my play the character says “I met you by the gate.”",moment);
    f.seed("quotation",at(6),'I put a note in the mailbox. It said, “I am waiting for you.”',moment);
    f.seed("other",at(7),"I trust you.",{},{author_id:"guest",thread_id:"visitor"});
    f.seed("role",at(8),"I am thrilled.",{},{role:"inter_agent",author_id:"agent:bird"});
    f.seed("borrowed",at(9),known,moment,{evidence_root_ids:["story:other"],thread_id:"fresh"});
    f.seed("part",at(10),known,moment,{metadata:{part_count:2}});
    expect(endpoints(await read())).toEqual([]);
    f.seed("ok",at(11),known,moment,{thread_id:"return"});
    expect(endpoints(await read())).toEqual(["ok"]);
    f.event("visit","I'm visiting.",at(12),{thread_id:"return",author_id:"guest"});
    expect(endpoints(await read())).toEqual([]);
    const handoff=await f.recall(duration,at(11),{...details,thread_id:"return"});
    expect(endpoints(handoff)??[]).toEqual([]);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read' AND scope='agent:wren'",f.actor.id);
    await expect(read()).rejects.toMatchObject({code:"memory_grant_required"});
  } finally {f.store.close();}
});

test("a WAL change during date selection cancels delivery and a retry sees the current grant",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"atlas-dated-"));
  const path=join(dir,"messages.db"),f=companionFixture(path),second=new Store(path);
  try {
    f.seed("one",at(1),known,moment);
    const read=()=>f.recall(duration,at(5),details);
    expect(endpoints(await read())).toEqual(["one"]);
    const all=f.store.all.bind(f.store);
    let revoked=false;
    f.store.all=(sql,...args)=>{
      const rows=all(sql,...args);
      if (!revoked && sql.includes("s.excerpt") && args.includes("personal_moment")) {
        revoked=true;
        second.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read' AND scope='agent:wren'",f.actor.id);
      }
      return rows;
    };
    await expect(read()).rejects.toMatchObject({code:"memory_source_changed"});
    expect(revoked).toBe(true);
    await expect(read()).rejects.toMatchObject({code:"memory_grant_required"});
  } finally {second.close();f.store.close();rmSync(dir,{recursive:true,force:true});}
});

test("an owner client can cite only approved messages through MCP, then forget them",async()=>{
  const f=companionFixture(),app=new App(f.store);
  app.memory=f.memory;
  const prior=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const client=(companion_details=true,unverified_speaker=false)=>atlasCompanion({
      endpoint:"https://example.invalid/mcp",token:f.owner.token,fetch:r=>app.fetch(r),companion:true,
      companion_curation:true,companion_details,unverified_speaker,embedding_wait_ms:0,
    });
    const owner=client();
    const read=async(who=owner)=>{
      const p=await who.beforeTurn({thread_id:"return",query:duration,token_budget:128});
      expect(JSON.stringify(p)).not.toContain("kite");
      return p.companion?.reflection?.observations.map(o=>o.source.occurred_at)??[];
    };
    const dates=["2011-02-13T22:00:00.000Z","2019-03-13T11:00:00.000Z"];
    for (const [i,occurred_at] of dates.entries()) {
      const content="I put my initials on kite number "+(i+1)+".";
      const receipt=await owner.remember({thread_id:"past"+i,messages:[{role:"user",content,message_id:"entry",occurred_at}]});
      expect(receipt.accepted).toBe(1);
      expect(await read()).toEqual(dates.slice(0,i));
      // Supply an explicit reviewed decision. No model or transport is simulated.
      const j=f.worker.claim(),{e,scopes}=f.worker.live(j)!;
      const d:Decision={kind:"episode",subject:"Speaker",predicate:"personal_moment",object:content,valid_from:occurred_at,
        valid_to:null,scope:"agent:wren",importance:0.75,confidence:0.9,evidence_event_ids:[e.event_id],object_entity:false};
      f.worker.validate([d],e,scopes,[]);
      f.worker.apply(e,d,undefined,"disabled",f.memory.authorize(f.actor,"wren"));
      f.store.run("UPDATE memory_events SET status='processed',processed_at=? WHERE id=?",now(),e.id);
      f.worker.finish(j,"succeeded");
    }
    expect(await read()).toEqual(dates);
    expect(await read(client(false))).toEqual([]);
    expect(await read(client(true,true))).toEqual([]);
    expect((await owner.forget({thread_id:"past0",message_ids:["entry"]})).deleted).toBe(1);
    expect(await read()).toEqual(dates.slice(1));
    expect((await owner.forget({thread_id:"past1",message_ids:["entry"]})).deleted).toBe(1);
    expect(await read()).toEqual([]);
  } finally {
    if (prior===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=prior;
    f.store.close();
  }
});
