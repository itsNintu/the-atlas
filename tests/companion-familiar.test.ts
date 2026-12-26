import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const details={companion_details:true,unverified_speaker:false,token_budget:220};
const claim=(predicate:string,object:string,subject="Alex")=>({kind:"assertion" as const,subject,predicate,object});
const roles="Which one’s my partner and which one’s the neighbor, Jo Vega or Lian?";
const building="What is my apartment building called?";
const workplace="What’s the name of my workplace?";
const job="What’s Eli's job at the Primrose Hotel?";

// The portable client makes the private owner lookup. Assertions below
// are authored inputs to the real store, independent of any extraction.
test("names and roles stay attached to the right people and places after a move or a withdrawal",async()=>{
  const rows=await runStory("places-and-people",async({add,ask,forget})=>{
    const check=(question:string,...keys:string[])=>ask(question,question,"Check cited sources",true,undefined,keys);
    await add("home",80,"I live at Wren Court.",claim("lives_at","Wren Court"));
    await add("elsewhere",78,"Marek lives at River Court.",claim("lives_at","River Court","Marek"));
    await add("employer",73,"I'm working the front desk at the Primrose Hotel.",claim("works_at","Primrose Hotel"));
    await add("work",71,"I work as a receptionist.",claim("works_as","a receptionist"));
    await add("desk",66,"Eli’s the concierge at the Primrose Hotel. We work together.",
      claim("works_as","concierge at the Primrose Hotel","Eli"));
    await add("near",65,"Eli Park works as a guide at Ivy Hotel.",claim("works_as","guide at Ivy Hotel","Eli Park"));
    await add("neighbor",63,"It was Jo Vega who came by with flowers. She's my upstairs neighbour.",
      claim("is","my upstairs neighbour","Jo Vega"));
    await add("partner",60,"Lian’s my partner. We play tennis together.",claim("has_partner","Lian"));
    await add("piano",55,"Joan Vega is my piano teacher.",claim("piano_teacher","Joan Vega"));
    await check(building,"home");
    await check("Can you remind me what the building I live in is called?","home");
    await check("Which building do I live in?","home");
    await check(workplace,"employer");
    await check("What is my workplace called?","employer");
    await check("What's the hotel I work at called?","employer");
    await check("Can you remind me of the name of the place where I work?","employer");
    await check(job,"desk");
    await check("What does Eli do at the Primrose Hotel?","desk");
    await check("What’s Eli’s job at Ivy Hotel?");
    await check("What does Eli Park do at the Primrose Hotel?");
    await check("What is the gallery I work at called?");
    await check("Who’s Jo Vega to me?","neighbor");
    await check(roles,"neighbor","partner");
    await check("Who’s my partner, Jo Vega or Lian?","partner");
    await check("Is Jo Vega or Lian my upstairs neighbor?","neighbor");
    await check("Which of Jo Vega and Lian is my partner?","partner");
    await check("Who's my partner, Leo or Jo Vega?");
    await check(roles.replace("Jo Vega","Jo"));
    await check(roles.replace("neighbor","sister"));
    await check("Is Jo Vega still my piano teacher?");
    await check("I'm sharing my screen. "+roles);
    await check("This is for a novel. "+roles);
    await check("Can you translate this? "+roles);
    await check("“"+roles+"”");
    await check("My brother asked me, "+roles);
    await check(roles.replace("Jo Vega","Lian"));
    await check("Before you answer, ask me if I'm alone. Who's Jo Vega to me?");
    await check("Who is Jo Vega to me? Never mind.");
    await add("moved",22,"Jo Vega’s my former upstairs neighbour now.",
      claim("is","my former upstairs neighbour","Jo Vega"),"neighbor");
    await add("new",20,"I'm now employed at Kestrel Museum.",claim("works_at","Kestrel Museum"),"employer");
    await check("Do I still have Jo Vega down as the person living above me?","moved");
    await check("Is Jo Vega still my downstairs neighbor?");
    await check("Who is my upstairs neighbor?");
    await check("What’s my workplace called now?","new");
    await check("What was the name of my previous workplace?","employer");
    await check("What is the hotel I work at called?");
    await forget("home"); await forget("desk"); await forget("partner");
    await check("What is the name of my building?");
    await check("What is Eli’s role at the Primrose Hotel?");
    await check("Which one’s my partner, Lian or Jo Vega?");
  });
  for (const row of rows) {
    expect(row.skipped_sources,row.label).toEqual([]);
    expect(row.packed_sources,row.label).toEqual(row.expected_sources!);
    expect(row.source_messages,row.label).toEqual(row.expected_sources!);
    expect(row.agent_context,row.label).not.toMatch(/River Court|Ivy Hotel|Joan Vega|receptionist/);
    expect(row.tokens).toBeLessThanOrEqual(220);
  }
  expect(rows.find(r=>r.query.includes("previous workplace"))?.agent_context).toContain("HISTORICAL");
});

test("each clause binds to its own effective role across both clocks",async()=>{
  const f=companionFixture();
  try {
    const first=f.seed("first",at(1),"My sailing instructor is Neil Park.",claim("sailing_instructor","Neil Park"));
    f.seed("partner",at(2),"My husband Owen is a good listener.",claim("has_husband","Owen"));
    f.seed("other",at(3),"Neil Parker is my fencing instructor.",claim("fencing_instructor","Neil Parker"));
    f.seed("hobby",at(4),"My hobby is sailing.",claim("hobby","sailing"));
    f.seed("now",at(9),"Uma is my sailing instructor now.",
      {...claim("sailing_instructor","Uma"),change:{type:"state_change",target_ids:[first.id]}});
    const read=async (q:string,day=20,extra={})=>(await f.recall(q,at(day),{...details,...extra}))
      .memories.map(m=>m.supports[0].event_id).sort();
    const previous="Who was my sailing instructor before?";
    const current="I'm writing a letter to my current sailing instructor. What’s their name?";
    const both="Who’s my husband and who’s my sailing instructor?";
    expect(await read(current,6)).toEqual(["first"]);
    expect(await read(current)).toEqual(["now"]);
    expect(await read(previous)).toEqual(["first"]);
    expect(await read("What was the name of my sailing instructor?")).toEqual(["first"]);
    expect(await read("Who is my children's sailing instructor?")).toEqual([]);
    expect(await read(previous,6)).toEqual([]);
    expect(await read(both)).toEqual(["now","partner"]);
    expect(await read("Who’s my previous sailing instructor and who’s teaching me to sail now?")).toEqual(["first","now"]);
    expect(await read("Who is my husband and who's teaching me to sail professionally?",8)).toEqual(["first","partner"]);
    expect(await read("Who’s teaching me to fly?")).toEqual([]);
    expect(await read(current.replace("my current","my sister's"))).toEqual([]);
    expect(await read(current,8,{recorded_at:new Date(Date.parse(first.e.accepted_at)-1).toISOString()})).toEqual([]);
    f.remove("first");
    expect(await read(previous)).toEqual([]);
    expect(await read(current,6)).toEqual([]);
    expect(await read(current)).toEqual(["now"]);
  } finally { f.store.close(); }
});

test("an opt-in comparison needs two direct introductions in the authorized audience",async()=>{
  const f=companionFixture();
  try {
    f.seed("one",at(1),"My partner is Lian.",claim("has_partner","Lian"));
    const link=claim("is","my downstairs neighbor","Jo Vega");
    const direct="Jo Vega is my downstairs neighbor.";
    const empty=async (extra={})=>{
      const p=await f.recall(roles,at(12),{...details,...extra});
      expect(p.memories).toEqual([]);
      expect(p.agent_context).not.toMatch(/Lian|Jo Vega/);
    };
    for (const [i,source] of [
      "Jo Vega used to be my downstairs neighbor.","Jo Vega is my downstairs neighbor?",
      "I heard Jo Vega is my downstairs neighbor.","“Jo Vega is my downstairs neighbor.”",
      "Jo Vega is my downstairs neighbor. I was kidding.","Jo Vega is my downstairs neighbor. Keep it private.",
      "It was Jo Vega who called Mae. She's my downstairs neighbor.",
      "It was Jo who came by. She's my downstairs neighbor.",
      "Jo Vega is my upstairs neighbor.",
    ].entries()) {
      const key="indirect"+i;
      f.seed(key,at(2),source,link);
      await empty();
      f.remove(key);
    }
    for (const [i,extra] of [assistant,{companion_curation:false},{metadata:{part_index:0,part_count:2}},
      {author_id:"visitor",thread_id:"elsewhere"}].entries()) {
      const id="ineligible"+i;
      f.seed(id,at(2),direct,link,extra);
      await empty();
      if (i!==3) f.remove(id);
    }
    f.seed("two",at(4),direct,link);
    const read=()=>f.recall(roles,at(12),details);
    expect((await read()).memories).toHaveLength(2);
    for(const extra of [{companion_details:false},{unverified_speaker:undefined},
      {unverified_speaker:true,conversation_scope:"thread",thread_id:"visiting"},
      {conversation_scope:"thread",thread_id:"another"},{withhold_history:true},{token_budget:1},
      {reply_style:"task"},{recent_context:[{role:"user",content:"I'm sharing my screen."}]}])
      await empty(extra);
    const pending=read();
    f.remove("two");
    await expect(pending).rejects.toMatchObject({code:"memory_context_changed",retryable:true});
    await empty();
  } finally { f.store.close(); }
});

test("an older owner field survives noisy recent claims without turning a city or plan into a building",async()=>{
  const f=companionFixture();
  try {
    const keys=async(q:string)=>(await f.recall(q,at(150),details)).memories.map(m=>m.supports[0].event_id);
    f.seed("city",at(1),"I live in Carlisle.",claim("lives_in","Carlisle"));
    f.seed("plan",at(2),"I'm planning to move to Sky Court.",claim("lives_at","Sky Court"));
    f.seed("ambition",at(3),"I hope to work at Ridge Clinic.",claim("works_at","Ridge Clinic"));
    expect(await keys(building)).toEqual([]);
    expect(await keys(workplace)).toEqual([]);
    f.seed("home",at(6),"I'm a tenant at Cypress Court now.",claim("lives_at","Cypress Court"));
    f.seed("place",at(7),"I work at Ivy Hotel.",claim("works_at","Ivy Hotel"));
    f.store.transaction(()=>{
      for(let i=0;i<105;i++) f.seed("sample"+i,at(i+8),"I started building a workplace model number "+i+".",
        claim("workplace_building_model_"+i,"new model"));
    });
    expect(await keys(building)).toEqual(["home"]);
    expect(await keys(workplace)).toEqual(["place"]);
    f.seed("second",at(115),"I work at South School.",claim("works_at","South School"));
    expect(await keys(workplace)).toEqual([]);
    expect(await keys("Which hotel do I work at?")).toEqual(["place"]);
    f.event("guest","Nice to meet you!",at(116),{author_id:"visitor"});
    expect(await keys(building)).toEqual([]);
    expect(await keys(workplace)).toEqual([]);
  } finally { f.store.close(); }
});
