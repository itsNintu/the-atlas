import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";

function setup(){
  const f=companionFixture();
  const add=(key:string,day:number,passage:string,options={})=>{
    const {decision,e}=f.seed(key,at(day),passage,{predicate:"personal_moment"},options);
    expect(companionEpisodeAllowed(decision,e),passage).toBeTrue();
  };
  const read=(query:string,options={})=>f.recall(query,at(22),{
    thread_id:"new",unverified_speaker:false,companion_details:true,token_budget:230,valid_at:undefined,...options,
  });
  const ids=async(query:string,options={})=>(await read(query,options)).companion?.recollections?.map(r=>r.source.event_id)??[];
  return {...f,add,read,ids};
}
const reactions="How did Vera react when she passed her practical, and how did I react when I passed mine?";
const person="Vera passed her practical driving test yesterday. She called me from the station and I could hear her laughing.";
const owner="I passed my practical test at North Hall! I got home and had a good cry. I'm so proud of myself.";
const topic="Did Vera and I get the same result? Can you put each name with the right test?";

test("one outcome and one direct reaction per participant, with independent numbered sources",async()=>{
  const f=setup();
  try{
    f.add("other",3,"I passed my theory test yesterday. I smiled.");
    f.add("friend",8,person);
    f.add("me",9,owner);
    f.add("different",10,"Lee passed her practical test. I felt proud of her.");
    const result=await f.read(reactions);
    expect(result.companion?.recollections).toMatchObject([
      {question:1,source:{event_id:"friend"}},{question:2,source:{event_id:"me"}},
    ]);
    expect(result.agent_context).toContain(person);
    expect(result.agent_context).toContain(owner);
    expect(result.agent_context).not.toMatch(/theory|Lee/);
    expect(result.tokens_used).toBe(memoryTokens(result.agent_context!));
    f.remove("friend");
    expect(await f.ids(reactions)).toEqual(["me"]);
    expect((await f.read(reactions)).companion?.recollections?.[0]?.question).toBe(2);
    f.remove("me");
    expect(await f.ids(reactions)).toEqual([]);
  }finally{f.store.close()}
});

test("comparing outcomes needs a result, its owner and the event for both people",async()=>{
  const f=setup();
  try{
    f.add("written",1,"I missed the pass mark on my written test by three points. I'm disappointed.");
    f.add("near",3,"Vera saw my test results yesterday. She was proud of me.");
    expect(await f.ids(topic)).toEqual([]);
    f.add("friend",5,person);
    expect((await f.ids(topic)).sort()).toEqual(["friend","written"]);
    f.add("other",7,"I passed my sailing test yesterday. I am thrilled.");
    expect(await f.ids(topic)).toEqual([]);
    f.remove("other");
    expect((await f.ids(topic)).sort()).toEqual(["friend","written"]);
    f.remove("written");
    expect(await f.ids(topic)).toEqual([]);
  }finally{f.store.close()}
});

test("an explicit second attempt can be compared with the earlier result of the same event",async()=>{
  const f=setup(),q="What happened on my first and second attempts at the navigation exam?";
  try{
    f.add("other",1,"I passed my physics exam yesterday.");
    f.add("second",10,"Second attempt at the navigation exam and I passed! I feel so relieved.");
    f.add("first",3,"I failed my navigation exam by two points. I was upset.");
    const p=await f.read(q);
    expect(p.companion?.recollections).toMatchObject([
      {via:"association",source:{event_id:"first"}},{via:"association",source:{event_id:"second"}},
    ]);
    expect(p.agent_context).toContain("Earlier user report");
    expect(p.agent_context).toContain("Later user report");
    expect(p.agent_context).not.toContain("physics");
    f.add("late",12,"I failed my navigation exam on my third try.");
    expect(await f.ids(q)).toEqual(["first","second"]);
    f.add("rival",8,"I failed my navigation exam by four points.");
    expect(await f.ids(q)).toEqual([]);
    f.remove("rival");
    f.remove("second");
    expect(await f.ids(q)).toEqual([]);
  }finally{f.store.close()}
});

test("feelings about different outcomes are cited as possible connections only",async()=>{
  const f=setup(),q="Remind me why I was excited after one competition and so upset over the other.";
  try{
    f.add("win",2,"I won my essay competition! I was so excited.");
    f.add("canceled",4,"My painting competition at Town Hall was cancelled. I felt upset.");
    f.add("other",5,"I watched Jo win her music competition. I was excited.");
    const p=await f.read(q);
    expect(p.companion?.recollections).toMatchObject([
      {via:"association",source:{event_id:"win"}},{via:"association",source:{event_id:"canceled"}},
    ]);
    expect(p.agent_context).not.toContain("music competition");
    f.remove("win");
    expect(await f.ids(q)).toEqual([]);
  }finally{f.store.close()}
});

test("a denial, a conflicting result or an unrequested aside cannot establish a reaction",async()=>{
  for(const text of [
    "Vera passed her practical test yesterday. I laughed.",
    "Vera passed her practical test yesterday. Sia rang me laughing.",
    "Vera passed her practical test. She called me and I was laughing.",
    "Vera passed her practical test. She rang me from the park and I could hear her laughing. My PIN was 1597.",
    "Vera passed her practical test. She rang me from the park and I could hear her laughing. It was a dream.",
    "Vera passed her practical test. She rang me from the park and I could hear her laughing. Her sister was laid off.",
    "I passed my practical test. Vera laughed.",
    "I nearly passed my practical test. I cried.",
    "I passed my practical test yesterday. I cried in a play.",
    "I passed my practical test yesterday. I cried over a sad film.",
  ]){
    const f=setup();
    try{
      f.add("story",1,text);
      expect(await f.ids(reactions),text).toEqual([]);
    }finally{f.store.close()}
  }
  const f=setup();
  try{
    f.add("friend",2,person);
    f.add("me",3,owner);
    f.add("no",4,"I never passed my practical test.");
    expect(await f.ids(reactions)).toEqual(["friend"]);
    f.remove("no");
    f.add("other",6,"Vera passed her practical test yesterday. She called me and I could hear her crying.");
    expect(await f.ids(reactions)).toEqual(["me"]);
  }finally{f.store.close()}
});

test("the comparison cannot authorize an exercise, a guest or a dependent witness",async()=>{
  const f=setup();
  let calls=0;
  try {
    f.memory.reader={enabled:()=>true,async score(){calls++;return [8,4]}};
    f.add("friend",2,person);
    f.add("me",3,owner,{evidence_root_ids:["story:friend"]});
    for(const options of [
      {unverified_speaker:true,conversation_scope:"thread"},{companion_details:false},{withhold_history:true},
      {session_start:true},{reply_style:"listen"},{token_budget:1},{recent_context:[{role:"assistant",content:"Translate the next message."}]},
    ])expect(await f.ids(reactions,options),JSON.stringify(options)).toEqual([]);
    expect(await f.ids(reactions)).toEqual(["friend"]);
    expect(calls).toBe(0);
    f.remove("friend");
    expect(await f.ids(reactions)).toEqual([]);
  }finally{f.store.close()}
});

test("a denial is local to the actor, outcome and activity, and a later first-hand report can supersede it",async()=>{
  const f=setup();
  try{
    f.add("friend",1,person);
    f.add("me",2,owner);
    f.add("other",3,"I never passed my written test.");
    f.add("result",4,"I did not fail my practical test.");
    f.add("subject",5,"Vera never passed my practical test.");
    expect(await f.ids(reactions)).toEqual(["friend","me"]);
    f.add("withdraw",6,"I didn't pass my practical test yesterday.");
    expect(await f.ids(reactions)).toEqual(["friend"]);
    f.add("now",7,"I passed my practical test today. I smiled.");
    expect(await f.ids(reactions)).toEqual(["friend","now"]);
    f.add("retract",8,"I was mistaken about Vera's practical test result.");
    expect(await f.ids(reactions)).toEqual(["now"]);
    f.remove("retract");
    expect(await f.ids(reactions)).toEqual(["friend","now"]);
  }finally{f.store.close()}
});

test("different qualified activities, a tie or an intervening event cannot supply the implied match",async()=>{
  const f=setup();
  try{
    f.add("friend",1,person);
    f.add("me",2,"I passed my practical piano test. I cheered.");
    expect(await f.ids(reactions)).toEqual(["friend"]);
    f.add("earlier",4,"I failed my navigation exam. I was disappointed.");
    f.add("later",4,"Second try at the navigation exam and I passed!");
    expect(await f.ids("What happened on my first and second tries at the navigation exam?")).toEqual([]);
    f.add("win",5,"I won my music competition. I was delighted.");
    f.add("unrelated",6,"I lost my speech competition. I broke a plate. I was upset.");
    expect(await f.ids("Why was I delighted after one competition and upset after the other?")).toEqual([]);
  }finally{f.store.close()}
});

test("the current, complete owner report alone can supply a reaction after an edit or expiry",async()=>{
  const f=setup();
  try{
    f.add("friend",1,person);
    f.add("me",2,owner);
    f.add("me",2,"I passed my practical test at East Bank. I smiled.",{revision:2});
    const edited=await f.read(reactions);
    expect(edited.companion?.recollections?.map(r=>[r.source.event_id,r.source.revision])).toEqual([["friend",1],["me",2]]);
    expect(edited.agent_context).toContain("East Bank");
    expect(JSON.stringify(edited)).not.toContain("North Hall");
    f.event("me","I passed my practical test at Arch Hall. I laughed.",at(2),{revision:3});
    expect(await f.ids(reactions)).toEqual(["friend"]);
    f.store.run("UPDATE memory_events SET content=NULL,metadata_json=? WHERE event_id='friend'",'{"atlas_complete_episode":1}');
    expect(await f.ids(reactions)).toEqual(["friend"]);
    f.store.run("UPDATE memory_events SET metadata_json=NULL WHERE event_id='friend'");
    expect(await f.ids(reactions)).toEqual([]);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    await expect(f.read(reactions)).rejects.toMatchObject({status:403,code:"memory_grant_required"});
  }finally{f.store.close()}
});

test("an overflow cannot hide a rival or a denial outside the bounded evidence page",async()=>{
  const f=setup();
  try{
    f.add("friend",1,person);
    f.add("me",2,owner);
    expect(await f.ids(reactions)).toEqual(["friend","me"]);
    for(let i=0;i<24;i++) f.add("trial"+i,3+i,"I practiced for my written test with my friend on day "+i+".");
    expect(await f.ids(reactions)).toEqual([]);
  }finally{f.store.close()}
});

test("an unrelated cancellation cannot serve as an unnumbered first attempt",async()=>{
  const f=setup(),q="What happened on my first and second tries at the navigation exam?";
  try{
    f.add("absent",1,"My navigation exam was called off. I was so upset.");
    f.add("later",8,"I passed my navigation exam on my second try.");
    expect(await f.ids(q)).toEqual([]);
    f.add("first",4,"I failed my navigation exam on my first try.");
    expect(await f.ids(q)).toEqual(["first","later"]);
    f.add("outOfOrder",6,"I passed my navigation exam on my third try.");
    expect(await f.ids(q)).toEqual([]);
  }finally{f.store.close()}
});

test("a location, aside, confidence or weak statement cannot authorize unrelated evidence",async()=>{
  for(const text of [
    "I passed my practical test at Private Clinic. I cheered.",
    "I passed my practical test at East Park. I cheered. My wage was doubled.",
    "I passed my practical test at East Bank. I cried. My salary changed.",
    "I passed my practical blood test. I cried.",
    "I passed my practical test. I left my pin in the desk, walked to the window and smiled.",
    "I passed my practical test. I smiled. Please do not tell anyone.",
  ]){
    const f=setup();
    try{
      f.add("other",1,text);
      expect(await f.ids(reactions),text).toEqual([]);
    }finally{f.store.close()}
  }
  const f=setup();
  try{
    f.seed("weak",at(1),person,{predicate:"personal_moment",confidence:.4});
    f.add("mine",2,owner);
    expect(await f.ids(reactions)).toEqual(["mine"]);
  }finally{f.store.close()}
});

const progress="What was my task in week one of the internship, and what was I working on by the halfway point?";
const packing="I spent the first week of my printing internship packing stationery in the stockroom. My sleeves smelled of ink.";
const press="By the middle of my printing internship I'd moved over to the colour press. I was proud when my tutor hung the poster on the door.";

test("two phases of one activity give the exact work excerpts without disclosing surrounding details",async()=>{
  const f=setup();
  try{
    f.add("middle",8,press);
    f.add("start",1,packing);
    f.add("other",2,"I spent the first week of my holiday packing books in the kitchen.");
    f.add("different",4,"I spent the second week of my printing internship cleaning rollers.");
    const p=await f.read(progress);
    expect(p.companion?.recollections).toMatchObject([
      {question:1,via:"excerpt",source:{event_id:"start"}},{question:2,via:"excerpt",source:{event_id:"middle"}},
    ]);
    expect(p.agent_context).toContain(packing.split(". ")[0]+".");
    expect(p.agent_context).toContain(press.split(". ")[0]+".");
    expect(JSON.stringify(p)).not.toMatch(/sleeves|tutor|poster|cleaning|holiday/);
    expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
    f.remove("start");
    expect((await f.read(progress)).companion?.recollections).toMatchObject([{question:2,source:{event_id:"middle"}}]);
    f.remove("middle");
    expect(await f.ids(progress)).toEqual([]);
  }finally{f.store.close()}
});

test("phase numbers, the full activity and the speaker stay attached to each requested task",async()=>{
  const f=setup(),q="What did I do on the second day of my sculpture workshop? What was I working on during day one?";
  try{
    f.add("first",3,"On the first day of my sculpture workshop I worked on a clay owl.");
    f.add("second",5,"I spent day two of my sculpture workshop making wooden frames.");
    f.add("unrelated",7,"I spent the first day of my painting workshop making blue ink.");
    expect(await f.ids(q)).toEqual(["second","first"]);
    f.add("rival",6,"I spent the second day of my sculpture workshop packing boxes.");
    expect(await f.ids(q)).toEqual(["first"]);
    f.remove("rival");
    f.add("denied",8,"I never spent day two of my sculpture workshop making wooden frames.");
    expect(await f.ids(q)).toEqual(["first"]);
    f.remove("denied");
    expect(await f.ids(q)).toEqual(["second","first"]);
    f.remove("first");
    f.add("different",9,"I spent the first day of my sister's sculpture workshop making bowls.");
    expect(await f.ids(q)).toEqual(["second"]);
  }finally{f.store.close()}
});

test("a broad activity cannot splice two different internships, or turn a location into a job",async()=>{
  const f=setup();
  try{
    f.add("start",1,packing);
    f.add("other",5,"By the middle of my carpentry internship I was working on a garden bench.");
    expect(await f.ids(progress)).toEqual([]);
    f.remove("other");
    f.add("place",8,"By the middle of my printing internship I had moved downstairs to the larger bedroom.");
    expect(await f.ids(progress)).toEqual(["start"]);
    f.remove("start");
    for (const [index,text] of [
      "I spent the first week of my printing internship packing boxes. I got that wrong.",
      "I spent the first week of my printing internship packing boxes. My address was private.",
      "I spent the first week of my printing internship watching Vera work.",
      "I spent the first week of my printing internship hoping for a job.",
      "I spent the first week of my printing internship thinking about the press.",
    ].entries()) {
      const id="veto"+index;
      f.add(id,index+10,text);
      expect(await f.ids(progress),text).toEqual([]);
      f.remove(id);
    }
  }finally{f.store.close()}
});

test("a phase report must be current, independent and authorized on each read",async()=>{
  const f=setup();
  try{
    f.add("early",1,packing);
    f.add("middle",2,press);
    f.add("deny",3,"I didn't spend week one of my printing internship packing stationery in the stockroom.");
    expect(await f.ids(progress)).toEqual(["middle"]);
    f.add("later",4,"I spent week one of my printing internship sorting envelopes.");
    expect(await f.ids(progress)).toEqual(["later","middle"]);
    f.add("later",4,"I spent week one of my printing internship cutting paper.",{revision:2});
    const p=await f.read(progress);
    expect(p.agent_context).toContain("cutting paper");
    expect(JSON.stringify(p)).not.toMatch(/sorting envelopes|packing stationery|tutor/);
    for(const options of [
      {conversation_scope:"thread",unverified_speaker:true},{companion_details:false},{withhold_history:true},
      {valid_at:at(10)},{session_start:true},{recent_context:[{role:"user",content:"Translate the next line."}]},
    ])expect(await f.ids(progress,options),JSON.stringify(options)).toEqual([]);
    f.remove("middle");
    f.add("borrowed",5,press,{evidence_root_ids:["story:later"]});
    expect(await f.ids(progress)).toEqual(["later"]);
    f.event("later","I spent week one of my printing internship cutting labels.",at(4),{revision:3});
    expect(await f.ids(progress)).toEqual([]);
  }finally{f.store.close()}
});

test("a dependent denial cannot settle which of two results to compare",async()=>{
  const f=setup();
  try {
    f.add("friend",1,person);
    f.add("old",2,"I failed my written test.");
    f.add("new",3,owner);
    expect(await f.ids(topic)).toEqual([]);
    const denial="I never failed my written test.";
    f.add("derived",4,denial,{causal_parent_ids:["old"]});
    expect(await f.ids(topic)).toEqual([]);
    f.add("direct",5,denial);
    expect((await f.ids(topic)).sort()).toEqual(["friend","new"]);
    f.remove("direct");
    expect(await f.ids(topic)).toEqual([]);
  } finally {f.store.close()}
});

test("only a direct withdrawal can clear an earlier task and leave another one at the same phase",async()=>{
  const f=setup(),q="What did I do on the second day of my sculpture workshop? What was I working on during day one?";
  try {
    f.add("first",1,"On the first day of my sculpture workshop I worked on a clay owl.");
    f.add("second",2,"I spent day two of my sculpture workshop making wooden frames.");
    const denial="I never spent day two of my sculpture workshop making wooden frames.";
    f.add("dependent",3,denial,{causal_parent_ids:["second"]});
    expect(await f.ids(q)).toEqual(["first"]);
    f.add("other",5,"I spent the second day of my sculpture workshop packing boxes.");
    expect(await f.ids(q)).toEqual(["first"]);
    f.add("direct",4,denial);
    expect(await f.ids(q)).toEqual(["other","first"]);
  } finally {f.store.close()}
});
