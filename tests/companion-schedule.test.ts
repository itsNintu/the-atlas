import {expect,test} from "bun:test";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture,assistant} from "./companion-fixture.ts";

// Synthetic graph assertions and their user statements. No extraction call.
const claim=(subject:string,predicate:string,object:string)=>({kind:"assertion" as const,subject,predicate,object});
const events=(p:{memories:any[]})=>p.memories.map(m=>m.supports[0].event_id);
const details={companion_details:true,unverified_speaker:false};
const subject="Glaze classes";
const time=(value:string)=>claim(subject,"regular_time",value);
const query="What time is my glaze class?";
const change="What were the old and new times for my glaze classes?";
function school() {
  const f=companionFixture();
  const earlier=f.seed("early",at(1),"I take my glaze classes on Mondays at five.",time("Monday at five"));
  f.seed("late",at(4),"I’ve moved my glaze classes to Wednesday afternoons at three.",{
    ...time("Wednesday afternoon at three"),change:{type:"state_change",target_ids:[earlier.id]},
  });
  const read=(q=query,day=18,extra={})=>f.recall(q,at(day),{...details,...extra});
  return {...f,read};
}

test("one regular activity can have a teacher, a time, a meeting point and a separate story",async()=>{
  const f=school();
  try {
    f.seed("teacher",at(6),"Mira teaches my glaze classes.",claim(subject,"teacher","Mira"));
    f.seed("place",at(6),"Our glaze classes start near Finch Park now. I meet the group by the fountain.",
      claim(subject,"meet_at","the fountain near Finch Park"));
    f.seed("similar",at(6),"My evening glaze classes are on Fridays.",claim("Evening glaze classes","regular_time","Friday"));
    f.seed("story",at(6),"I had a cup of tea at my glaze class and dropped an old brush.",{predicate:"personal_moment"});
    f.seed("other",at(6),"Sora takes her glaze classes on Saturdays.",time("Saturday"));
    f.seed("birthday",at(6),"My birthday is July fourth.",claim("Alex","birthday","July fourth"));
    for (const q of [query,"Which day are my glaze classes?","When do my glaze classes start?",
      "I'm checking my diary for my regular glaze class. Which day and what time is the class?"]) {
      const result=await f.read(q);
      expect(events(result),q).toEqual(["late"]);
      expect(result.agent_context).not.toMatch(/Monday|brush|fountain|Mira|Friday|Saturday/);
    }
    expect(events(await f.read(query,2))).toEqual(["early"]);
    expect(events(await f.read("What day were my glaze classes before?"))).toEqual(["early"]);
    expect(events(await f.read("What time are my advanced glaze classes?"))).toEqual([]);
    expect(events(await f.read("When's my glaze class and where do I meet the group?"))).toEqual(["late","place"]);
    expect(events(await f.read("When's my glaze class and where do I meet the coach?"))).toEqual(["late"]);
    for (const q of ["When is my birthday?","What day is my birthday?"])
      expect(events(await f.read(q))).toEqual(["birthday"]);
    expect(events(await f.read("I’m updating my calendar for my glaze class. What time is the rehearsal?"))).toEqual([]);
    expect((await f.read("What did I drop in my glaze class?")).companion?.recollections?.map(r=>r.source.event_id)).toEqual(["story"]);
    for (const q of [change, "Did my regular glaze classes change? Show me the old day and the new one.",
      "What time were my glaze classes before, and when are they now?"]) {
      const packet=await f.read(q);
      expect(events(packet),q).toEqual(["early","late"]);
      expect(packet.memories.map(m=>!!m.historical)).toEqual([true,false]);
      expect(packet.context.match(/HISTORICAL/g)).toHaveLength(1);
      expect(packet.agent_context).not.toMatch(/brush|fountain|Mira/);
      expect(packet.tokens_used).toBe(memoryTokens(packet.agent_context!));
    }
  } finally { f.store.close(); }
});

test("visiting a place has a different schedule from its business hours and another person's visits",async()=>{
  const f=companionFixture();
  try {
    const visit=(value:string)=>claim("Quartz Market","regular_visit_time",value);
    const old=f.seed("before",at(2),"Monday afternoon is my regular slot at Quartz Market.",visit("Monday afternoon"));
    f.seed("after",at(5),"My usual visit at Quartz Market is Saturday morning now.",{
      ...visit("Saturday morning"),change:{type:"state_change",target_ids:[old.id]},
    });
    f.seed("address",at(6),"Quartz Market is on First Lane.",claim("Quartz Market","located_on","First Lane"));
    f.seed("closing",at(7),"Quartz Market closes at five.",claim("Quartz Market","closing_time","five"));
    f.seed("Mo",at(8),"Mo usually goes to Quartz Market on Fridays.",visit("Friday"));
    const ask=(q:string)=>f.recall(q,at(11),details).then(events);
    expect(await ask("When do I usually go to Quartz Market?")).toEqual(["after"]);
    expect(await ask("What day did I use to go to Quartz Market?")).toEqual(["before"]);
    expect(await ask("When did I go to Quartz Market before and when do I go now?")).toEqual(["before","after"]);
    expect(await ask("When do I usually go to Quartz Market with Lee?")).toEqual([]);
    expect(await ask("When do I go to Little Quartz Market?")).toEqual([]);
    f.seed("rival",at(9),"I go to Quartz Market on Thursdays.",visit("Thursday"));
    expect(await ask("When do I usually go to Quartz Market?")).toEqual([]);
  } finally {f.store.close();}
});

test("false, reported, unapproved or partial times cannot become an earlier routine",async()=>{
  for (const [content,options] of [
    ["My glaze classes are on Tuesday.",assistant],
    ["My glaze classes are on Tuesday.",{companion_curation:false}],
    ["My glaze classes are on Tuesday.",{metadata:{part_count:2,part_index:0}}],
    ["My glaze classes are on Tuesday if the kiln is working.",{}],
    ["My glaze classes are on Tuesday. I take that back.",{}],
    ["My sister said my glaze classes are on Tuesday.",{}],
    ["My sister’s glaze classes are on Tuesday.",{}],
    ["My glaze classes are on Monday. Freya’s are on Tuesday.",{}],
    ["In my novel my glaze classes are on Tuesday.",{}],
  ] as const) {
    const f=companionFixture();
    try {
      const prior=f.seed("other",at(1),content,time("Tuesday"),options);
      f.seed("me",at(3),"My glaze classes are on Thursdays.",{
        ...time("Thursday"),change:{type:"state_change",target_ids:[prior.id]},
      });
      expect(events(await f.recall(query,at(2),details)),content).toEqual([]);
      expect(events(await f.recall(change,at(10),details)),content).toEqual([]);
      expect(events(await f.recall(query,at(10),details))).toEqual(["me"]);
    } finally {f.store.close();}
  }
});

test("earlier times require a real replacement and cannot be inferred from two dates or a correction",async()=>{
  const f=companionFixture();
  try {
    f.seed("unlinked",at(1),"My glaze classes are on Wednesdays.",{...time("Wednesday"),valid_to:at(2)});
    const wrong=f.seed("wrong",at(2),"My glaze classes are on Mondays.",time("Monday"));
    expect(events(await f.recall(change,at(2),details))).toEqual([]);
    f.seed("right",at(3),"My glaze classes are on Tuesdays.",{
      ...time("Tuesday"),change:{type:"correction",target_ids:[wrong.id]},
    });
    const packet=await f.recall(query,at(10),details);
    expect(events(packet)).toEqual(["right"]);
    expect(packet.memories[0].corrections[0].meaning).toBe("never_true_not_former_state");
    expect(events(await f.recall(change,at(10),details))).toEqual([]);
    expect(events(await f.recall("Which day were my glaze classes before?",at(10),details))).toEqual([]);
  } finally {f.store.close();}
});

test("a historical request respects budgets, capture boundaries, concurrent deletion and both time axes",async()=>{
  const f=school();
  try {
    const packet=await f.read(change);
    const token_budget=memoryTokens(packet.context.split("\n")[1]);
    const opts={response_format:"native-v1",token_budget};
    const limited=()=>f.read(change,18,opts);
    expect(events(await limited())).toEqual(["late"]);
    for(const extra of [{thread_id:"fresh",conversation_scope:"thread"},
      {thread_id:"fresh",conversation_scope:"thread",unverified_speaker:true},
      {recorded_at:new Date(Date.parse(packet.memories[1].recorded_from)-1).toISOString()},
      {withhold_history:true},{token_budget:0}])
      expect(events(await f.read(change,18,extra))).toEqual([]);
    for (const q of ["My screen is public. "+change,"Do not use my history. "+change,"Translate this. "+change])
      expect(events(await f.read(q)),q).toEqual([]);
    const pending=limited();
    f.remove("early");
    await expect(pending).rejects.toMatchObject({code:"memory_context_changed"});
    expect(events(await f.read(change))).toEqual([]);
    expect(events(await f.read(query,2))).toEqual([]);
    expect(events(await f.read(query))).toEqual(["late"]);
    f.remove("late");
    expect(events(await f.read(query))).toEqual([]);
  } finally {f.store.close();}
});

test("the requested date selects one real handover even beyond the recent tail",async()=>{
  const f=companionFixture();
  try {
    let previous:string|undefined;
    for (const [i,value] of ["Monday at five","Tuesday at noon","Saturday morning"].entries()) {
      const {id}=f.seed("session"+i,at(i+1),"My marimba lessons are on "+value+".",{
        ...claim("Marimba lessons","lesson_time",value),
        ...(previous?{change:{type:"state_change",target_ids:[previous]}}:{}),
      });
      previous=id;
    }
    for(let i=0;i<115;i++) {
      const topic="Screening "+i;
      f.seed("other"+i,at(i+4),"I attend my "+topic+" on Friday at four.",claim(topic,"regular_time","Friday at four"));
    }
    const ask=(day:number)=>f.recall("What were the old and new times for my marimba lessons?",at(day),details).then(events);
    expect(await ask(1)).toEqual([]);
    expect(await ask(2)).toEqual(["session0","session1"]);
    expect(await ask(120)).toEqual(["session1","session2"]);
    expect(events(await f.recall("When do my marimba lessons start?",at(120),details))).toEqual(["session2"]);
    f.remove("session2");
    expect(await ask(120)).toEqual(["session0","session1"]);
  } finally {f.store.close();}
});
