import { expect, test } from "bun:test";
import { memoryTokens } from "../src/memory.ts";
import { at, companionFixture } from "./companion-fixture.ts";

// Synthetic owner statements and authored state changes, no inference.
function workshop() {
  const f=companionFixture();
  const change=(key:string,day:number,room:string,old:string,current:string,subject="Alex",options={})=>{
    const enter=(date:number,value:string,earlier?:string)=>{
      const who=subject==="Alex" ? "I prefer" : subject+" prefers";
      const predicate="prefers_"+room+"_lighting";
      return f.seed(key+(earlier?"-new":"-old"),at(date),who+" "+value+" for "+room+" lighting.",{
        kind:"assertion",subject,predicate,object:value,
        ...(earlier?{change:{type:"state_change",target_ids:[earlier]}}:{}),
      },options);
    };
    const previous=enter(day,old);
    const next=enter(day+1,current,previous.id);
    return {previous,next};
  };
  const read=(query:string,when=12,overrides={})=>
    f.recall(query,at(when),{companion_details:true,unverified_speaker:false,...overrides});
  return {...f,change,read};
}
const events=(packet:{memories:any[]})=>packet.memories.map(m=>m.supports[0].event_id);
const question="How have my studio lighting preferences changed?";

test("a transition belongs to one person's full field, even with a nearby change to a similar routine",async()=>{
  const f=workshop();
  try {
    f.change("other",1,"studio","a circular skylight","green lamps","Nina");
    f.change("hall",2,"hall","a square skylight","wall lights");
    expect(events(await f.read(question))).toEqual([]);
    f.change("studio",3,"studio","a circular skylight","caged pendants");
    for (const q of [question,"How did my studio lighting habits change?",
      "What changed my studio lighting preferences?","How did my studio lighting routine evolve?"]) {
      const result=await f.read(q);
      expect(events(result),q).toEqual(["studio-old","studio-new"]);
      expect(result.memories.map(m=>!!m.historical)).toEqual([true,false]);
      expect(result.context.match(/HISTORICAL/g)).toHaveLength(1);
      expect(result.context).not.toMatch(/wall lights|green lamps/);
    }
    for (const q of ["How did my lighting habits change?","How did my study lighting habits change?",
      "How have my recording studio lighting preferences changed?"])
      expect(events(await f.read(q)),q).toEqual([]);
    f.remove("studio-old");
    for (const day of [3,12,26]) expect(events(await f.read(question,day))).toEqual([]);
    f.remove("studio-new");
    for (const day of [3,12,26]) expect(events(await f.read(question,day))).toEqual([]);
  } finally {f.store.close();}
});

test("a reference to a former choice needs independent details linking both statements",async()=>{
  const f=workshop();
  const q="That skylight used to be lovely. Why have I been using something else?";
  const context=(room:string,shape:string)=>({recent_context:[
    {role:"user",content:"I'm adjusting my "+room+" lighting."},
    {role:"assistant",content:"How about the "+shape+" one?"},
  ]});
  try {
    f.change("hall",1,"hall","a square skylight","a row of lamps");
    f.change("another",2,"studio","a circular skylight","a curved strip","Rani");
    const read=()=>f.read(q,12,context("studio","circular"));
    expect(events(await read())).toEqual([]);
    f.change("studio",3,"studio","a circular skylight","angled spots");
    expect(events(await read())).toEqual(["studio-old","studio-new"]);
    expect(events(await f.read(q))).toEqual([]);
    expect(events(await f.read(q,12,context("studio","square")))).toEqual([]);
    expect(events(await f.read(q,12,context("hall","square")))).toEqual(["hall-old","hall-new"]);
    f.remove("studio-new");
    expect(events(await read())).toEqual([]);
  } finally {f.store.close();}
});

test("each side needs an eligible current witness and an actual replacement",async()=>{
  const f=workshop();
  try {
    const claim={kind:"assertion" as const,subject:"Alex",predicate:"prefers_studio_lighting"};
    f.seed("early",at(1),"I prefer red bulbs for studio lighting.",{...claim,object:"red bulbs",valid_to:at(2)});
    f.seed("late",at(2),"I prefer white bulbs for studio lighting.",{...claim,object:"white bulbs"});
    expect(events(await f.read(question))).toEqual([]);
    f.remove("late");
    f.change("crowd",3,"hall","a high skylight","floor lamps");
    f.change("partial",3,"studio","bare bulbs","a lamp","Alex",{metadata:{part_index:1,part_count:2}});
    f.change("preconsent",3,"studio","strip lights","lilac tubes","Alex",{companion_curation:false});
    expect(events(await f.read(question))).toEqual([]);
    const {next}=f.change("mine",4,"studio","a torch","a lantern");
    expect(events(await f.read(question,4))).toEqual([]);
    const packet=await f.read(question);
    expect(events(packet)).toEqual(["mine-old","mine-new"]);
    const token_budget=memoryTokens(packet.context.split("\n")[1]);
    const limited=()=>f.read(question,12,{response_format:"native-v1",token_budget});
    expect(events(await limited())).toEqual(["mine-new"]);
    for(const extra of [{thread_id:"other",conversation_scope:"thread"},{token_budget:0},
      {recorded_at:new Date(Date.parse(packet.memories[1].recorded_from)-1).toISOString()}])
      expect(events(await f.read(question,12,extra))).toEqual([]);
    for(const q of ["I am sharing my screen. "+question,"Translate this. "+question,"Do not use my history. "+question])
      expect(events(await f.read(q))).toEqual([]);
    const pending=limited();
    f.remove("mine-old");
    await expect(pending).rejects.toMatchObject({code:"memory_context_changed"});
    expect(events(await f.read(question))).toEqual([]);
    f.seed("mistake",at(8),"I prefer candles for studio lighting.",{...claim,object:"candles",
      change:{type:"correction",target_ids:[next.id]}});
    expect(events(await f.read(question))).toEqual([]);
  } finally {f.store.close();}
});

test("a crowded history supplies the immediate previous habit on the requested date",async()=>{
  const f=workshop();
  try {
    const steps=["a short ride at dawn","a long climb at midday","a trail ride at dusk"];
    let prev:string|undefined;
    for(const [i,object] of steps.entries()) {
      const row=f.seed("ride"+i,at(i+1),"My cycling routine is "+object+".",{
        kind:"assertion",subject:"Alex",predicate:"cycling_routine",object,
        ...(prev?{change:{type:"state_change",target_ids:[prev]}}:{}),
      });
      prev=row.id;
    }
    for(let i=1;i<=72;i++) {
      f.seed("runner"+i,at(i+3),"My running routine is circuit "+i+".",
        {kind:"assertion",subject:"Alex",predicate:"running_routine",object:"circuit "+i});
    }
    const query="How did my cycling routine change?";
    expect(events(await f.read(query,2))).toEqual(["ride0","ride1"]);
    expect(events(await f.read(query,90))).toEqual(["ride1","ride2"]);
    // The final source also explicitly closes all earlier ancestors.
    f.remove("ride1");
    const remaining=await f.read(query,90);
    expect(events(remaining)).toEqual(["ride0","ride2"]);
    expect(remaining.context).not.toContain(steps[1]);
    f.remove("ride2");
    expect(events(await f.read(query,90))).toEqual([]);
  } finally {f.store.close();}
});

test("reported and unrelated details do not prove a superseded choice",async()=>{
  for (const lead of ["Maya thinks I prefer a purple lamp.", "Nina prefers a purple lamp.",
      "I prefer a blue lamp. Nina likes a purple lamp.", "I prefer a blue lamp but Nina likes a purple lamp.", "In my story I prefer a purple lamp."]) {
    const f=workshop();
    try {
      const claim={kind:"assertion" as const,subject:"Alex",predicate:"prefers_studio_lighting"};
      const older=f.seed("old",at(1),lead,{...claim,object:"a purple lamp"});
      f.seed("new",at(3),"I prefer a skylight for studio lighting.",
        {...claim,object:"a skylight",change:{type:"state_change",target_ids:[older.id]}});
      expect(events(await f.read(question)),lead).toEqual([]);
    } finally {f.store.close();}
  }
});
