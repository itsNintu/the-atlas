import { test, expect } from "bun:test";
import type { Decision } from "../src/inference.ts";
import { memoryTokens } from "../src/memory.ts";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { at, assistant, companionFixture } from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:240};
const started="I still need to replace both chains on my porch swing.";
const named=["Where did I leave off with the porch swing?","What was my next step on my porch swing?"];
type Story=ReturnType<typeof companionFixture>;
function seed(f:Story,id:string,day:number,text:string,ordinary=false,options={},claim:Partial<Decision>={}) {
  const {decision,e}=f.seed(id,at(day),text,{predicate:ordinary?"reported":"personal_moment",...claim},options);
  f.worker.validate([decision],e,f.memory.authorize(f.actor,"wren","write"),[]);
  if (!ordinary) expect(companionEpisodeAllowed(decision,e),text).toBeTrue();
  return e;
}
async function check(f:Story,open:boolean,options={},questions=named) {
  for (const query of questions) {
    const p=await f.recall(query,at(20),{...owner,...options});
    expect(p.tokens_used).toBe(memoryTokens(p.agent_context??""));
    expect(p.tokens_used).toBeLessThanOrEqual(p.token_budget);
    expect(p.memories).toEqual([]);
    const sources=p.companion?.recollections?.map(c=>[c.via,c.source.event_id])??[];
    expect(sources,query).toEqual(open?[["progress","ongoing"]]:[]);
    expect((p.agent_context??"").includes(started)).toBe(open);
    expect(JSON.stringify(p)).not.toMatch(/yellow pencil/);
  }
}

test("a change to one part can suppress a named plan without supplying a new story",async()=>{
  const f=companionFixture();
  try {
    seed(f,"ongoing",2,started);
    const changes=[
      ["I replaced both chains yesterday.",false],
      ["We have decided to leave the chains alone.",false],
      ["I shelved the chain repairs until spring.",false],
      ["I changed my mind.",true],
      ["I changed my plans.",true],
      ["The project is off.",true],
      ["That project was just for show.",true],
      ["That was a lie.",true],
      ["I moved on to something else.",false],
      ["Nevermind!",true],
      ["I gave it away before fixing it.",true],
      ["I'm not doing that any more.",true],
      ["I decided to put the project on hold.",true],
    ] as const;
    await check(f,true);
    for(const [i,[text,ordinary]] of changes.entries()) {
      const id="step"+i;
      seed(f,id,7,text,ordinary,{thread_id:i%2?"home":"studio"});
      await check(f,false);
      await check(f,true,{valid_at:at(6)});
      f.remove(id);
      await check(f,true);
    }
    seed(f,"ordinary",5,"I replaced the chains. I dropped a yellow pencil.",true,{thread_id:"studio"});
    await check(f,false,{},["Where did we leave off?",...named]);
    f.store.run("UPDATE memory_events SET content=NULL,metadata_json=NULL WHERE event_id='ordinary'");
    await check(f,false);
    f.remove("ordinary");
    await check(f,true);
  } finally {f.store.close();}
});

test("the same verb, a completed job elsewhere or a different speaker cannot close the owner's project",async()=>{
  const f=companionFixture();
  try {
    seed(f,"ongoing",2,started);
    seed(f,"other",6,"I replaced both tires on my bicycle.");
    seed(f,"meal",7,"I finished my breakfast.");
    seed(f,"plans",8,"I canceled my aerobics class.");
    seed(f,"dinner",8,"I changed my plans for dinner.",true);
    seed(f,"meeting",8,"The meeting is off.",true);
    seed(f,"weather",8,"Nevermind the rain.",true);
    seed(f,"book",8,"I finished that novel yesterday.",true);
    seed(f,"mug",8,"We had a broken mug and replaced it.",true);
    seed(f,"visitor",9,"I replaced the chains.",true,{thread_id:"visit",author_id:"visitor"});
    seed(f,"agent",10,"I gave it away.",true,assistant);
    seed(f,"routine",11,"I finished it yesterday.",true,{companion_curation:false});
    await check(f,true);
    f.event("pending","I replaced the chains. I dropped a yellow pencil.",at(12),{thread_id:"another"});
    await check(f,false);
    await check(f,true,{valid_at:at(11)});
    f.remove("pending");
    await check(f,true);
    for(const options of [{withhold_history:true},{companion_details:false},{reply_style:"task"},
        {conversation_scope:"thread"},{conversation_scope:"thread",unverified_speaker:true,thread_id:"visit"}])
      await check(f,false,options);
  } finally {f.store.close();}
});

test("a handoff or a separate workspace cannot change the owner's answer",async()=>{
  const f=companionFixture();
  try {
    seed(f,"ongoing",2,started);
    const other=f.store.authenticate(f.store.bootstrap("Separate synthetic workshop").token);
    f.memory.bind(other,other.id,"wren");
    const changed="I replaced the chains. I dropped a yellow pencil.";
    f.seed("outside",at(10),changed,{predicate:"reported"},{},other);
    f.event("outside-open",changed,at(10),{},other);
    await check(f,true);
    const mixed={thread_id:"lounge"};
    f.event("pending",changed,at(4),mixed);
    await check(f,false);
    const guest={...mixed,author_id:"visitor"};
    f.event("guest","I came for a visit.",at(5),guest);
    await check(f,true);
    seed(f,"later",6,changed,true,mixed);
    f.event("guest","",at(7),{...guest,operation:"delete",revision:2});
    await check(f,true);
    await check(f,true,{valid_at:at(4)});
    await check(f,false,mixed);
  } finally {f.store.close();}
});

test("a current private assertion can veto at a tied time, and a revision retires its old support",async()=>{
  const f=companionFixture();
  try {
    seed(f,"ongoing",2,started);
    const claim={kind:"assertion" as const,subject:"Porch swing",predicate:"status",object:"finished"};
    const first=seed(f,"same",2,"My porch swing is finished.",true,{},claim);
    await check(f,false);
    seed(f,"same",3,"My drawing is finished.",true,{revision:2},{...claim,subject:"Drawing"});
    await check(f,true);
    await check(f,true,{recorded_at:first.accepted_at});
  } finally {f.store.close();}
});

test("a later update may qualify the old plan only at its own times and with complete coverage",async()=>{
  const f=companionFixture();
  try {
    seed(f,"ongoing",2,started);
    await check(f,true);
    const e=seed(f,"later",6,"I decided against the chain repair.",true,{thread_id:"back"},{valid_to:at(10)});
    await check(f,false,{valid_at:at(8)});
    await check(f,true,{valid_at:at(8),recorded_at:new Date(Date.parse(e.accepted_at)-1).toISOString()});
    await check(f,true,{valid_at:at(10)});
    for(let i=0;i<24;i++) seed(f,"news"+i,11,"I saw a pair of foxes by trail "+i+".",true);
    await check(f,true);
    seed(f,"overflow",12,"I picked a few apples after lunch.",true);
    await check(f,false);
    f.remove("overflow");
    await check(f,true);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read'",f.actor.id);
    await expect(f.recall(named[0],at(20),owner)).rejects.toThrow();
  } finally {f.store.close();}
});

test("a repeated update need not reload every retelling, and its correction retires the veto",async()=>{
  const f=companionFixture();
  try {
    seed(f,"ongoing",2,started);
    const report={predicate:"reported",valid_from:at(1)};
    const text="I finished it.";
    for (let i=0;i<80;i++) f.seed("retelling"+i,at(1),text,report);
    const later=f.seed("later",at(5),text,report,{thread_id:"studio"});
    const support=f.memory.support.bind(f.memory);
    let hydrated=0;
    f.memory.support=(m,when)=>{
      if (m.id===later.id) hydrated++;
      return support(m,when);
    };
    await check(f,false);
    expect(hydrated).toBe(0);
    f.seed("correction",at(6),"I was referring to the garden path.",{
      predicate:"reported",change:{type:"correction",target_ids:[later.id]},
    });
    await check(f,true);
    f.remove("correction");
    await check(f,false);
    f.remove("later");
    await check(f,true);
  } finally {f.store.close();}
});
