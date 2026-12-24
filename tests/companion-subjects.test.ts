import { expect, test } from "bun:test";
import type { Decision } from "../src/inference.ts";
import { memoryTokens } from "../src/memory.ts";
import { assistant, at, companionFixture } from "./companion-fixture.ts";

// Explicit assertions, with real capture, scoped support, changes and recall.
// No model is asked to extract an identity or complete a missing property.
function example() {
  const f=companionFixture();
  const add=(id:string,subject:string,predicate:string,object:string,claim:Partial<Decision>={},
      text=subject+"'s "+predicate.replaceAll("_"," ")+" is "+object+".",event={},day=2)=>
    f.seed(id,at(day),text,{scope:"user:alex",kind:"assertion",subject,predicate,object,...claim},event).id;
  const ask=(query:string,options={})=>f.recall(query,at(20),{
    thread_id:"library",unverified_speaker:false,companion_details:true,token_budget:240,...options,
  });
  async function answer(query:string,expected:string[],options={}) {
    const result=await ask(query,options);
    expect([query,result.memories.map(m=>m.id)]).toEqual([query,expected]);
    expect(memoryTokens(result.agent_context!)).toBe(result.tokens_used);
    expect(result.tokens_used).toBeLessThanOrEqual(result.token_budget);
    if (!expected.length) expect(result.context).toBe("");
    return result;
  }
  return {...f,add,ask,answer};
}

test("owner questions keep the complete role and requested field, including multiword names",async()=>{
  const {add,answer,store}=example();
  try {
    const rep=add("rep","My union representative","name","Noor Sato",{},
      "Noor Sato is my union representative. Personal aside about the picnic.",{companion_curation:false});
    add("other","My alternate union representative","name","Cora Holm");
    add("tax","My tax representative","name","Robin Kir");
    add("other-owner","Ada's union representative","name","Lia Clay");
    add("nickname","My union representative","nickname","Sunny");
    const title=add("role","My union representative","title","Shift convenor");
    add("same","Noor Sato","lives_in","Oak Hill");
    add("number","Noor Sato","phone_number","demo");
    const relative=add("relation","My older sister","name","Priya Chen");
    add("younger","My younger sister","name","Nina Chen");
    const job=add("position","My older sister","job_title","Chemist");
    for (const query of ["Who is my union representative?", "What is my union representative’s full name?",
        "My union representative's full name?", "Who is my union representative", "What's my relationship to Noor Sato?",
        "Can you tell me what my union representative's name is?", "What's my union representative called?",
        "What is the name of my union representative?", "Could you remind me of my union representative’s name?",
        "Who is Noor Sato to me?", "Is Noor Sato my union representative?"]) {
      const result=await answer(query,[rep]);
      expect(JSON.stringify(result)).not.toContain("picnic");
      expect(result.memories[0].supports[0].excerpt).toBe("Noor Sato");
    }
    await answer("What's my union representative's title?",[title]);
    await answer("What's my older sister's name?",[relative]);
    await answer("What is my older sister’s job title?",[job]);
    for (const query of ["Who is my representative?", "Who is Noor to me?", "Who is my sister?", "Who is my other union representative?",
        "What's my union representative's job title?", "Where does my union representative live?"])
      await answer(query,[]);
  } finally { store.close(); }
});

test("the name and location have to belong to the same role even after an erasure or on a tight budget",async()=>{
  const {add,answer,remove,store}=example();
  try {
    const person=add("coach","My rowing instructor","name","Lou Price");
    const dock=add("location","My rowing instructor","location","Dockside");
    add("coach2","My kayaking instructor","name","Lou Price");
    const sea=add("place2","My kayaking instructor","location","Seaview");
    add("namesake","Lou Price","location","Downtown");
    add("near","My ballroom instructor","name","Lou Birch");
    const query="Where is my rowing instructor Lou Price based?";
    const result=await answer(query,[person,dock]);
    await answer("where is my rowing instructor lou price based?",[person,dock]);
    await answer("Who’s my rowing instructor Lou Price’s manager?",[]);
    await answer(query,[],{token_budget:memoryTokens(result.context)-1});
    await answer("Where’s my rowing instructor based?",[dock]);
    await answer("Who is Lou Price to me?",[]);
    await answer("Where is my rowing instructor Lou Birch based?",[]);
    await answer("Where's my rowing instructor Lou based?",[]);
    remove("location");
    await answer(query,[]);
    await answer("Where is my rowing instructor located?",[]);
    remove("coach");
    await answer(query,[]);
    await answer("Where is my kayaking instructor located?",[sea]);
    remove("coach2");
    await answer("Where is my kayaking instructor named Lou Price located?",[]);
    const first=add("previous","My bass teacher","name","Henry Stone");
    add("old-place","My bass teacher","location","Clock Hall");
    add("next","My bass teacher","name","Val Ortiz",{change:{type:"state_change",target_ids:[first]}},undefined,{},8);
    await answer("Where is my bass teacher Val Ortiz based?",[]);
    await answer("Where is my bass teacher Henry Stone based?",[]);
  } finally { store.close(); }
});

test("a literal date, label or number gives no proof of attendance or a nearby property's value",async()=>{
  const {add,answer,store}=example();
  try {
    const title=add("title","My first novella","title","City Under Glass");
    add("subtitle","My first novella","subtitle","Through two windows");
    add("next","My second novella","title","City Above Water");
    const date=add("date","My graduation ceremony","date","2027-05-22");
    const time=add("time","My graduation ceremony","time","11 am");
    const show=add("show","My garden show","day_of_week","Friday");
    add("show-date","My garden show","date","2027-05-28");
    add("show-time","My garden show","planned_time","12 pm");
    add("dinner","My graduation dinner","planned_date","2027-05-23");
    add("party","My graduation party","date","2027-05-24");
    const locker=add("locker","My gym locker","number","27B");
    add("other","My gym locker","combination","Placeholder");
    add("pool","My pool locker","number","44");
    add("gym","My gym","phone_number","Demo");
    const model=add("bike","My cargo bike","model","Streamline");
    add("color","My cargo bike","colour","Deep indigo");
    await answer("What is the title of my first novella again?",[title]);
    await answer("What's my first novella called?",[title]);
    await answer("Can you tell me what my first novella is called?",[title]);
    await answer("What day is my graduation ceremony?",[date]);
    await answer("On which day is my graduation ceremony?",[date]);
    await answer("What time is my graduation ceremony?",[time]);
    await answer("What day is my garden show set for?",[show]);
    await answer("Which weekday is my garden show on?",[show]);
    await answer("Did my garden show happen?",[]);
    await answer("Has my garden show already happened?",[]);
    await answer("What day did my garden show take place?",[]);
    await answer("What's the date of my graduation dinner?",[]);
    await answer("When did my graduation dinner take place?",[]);
    await answer("Could you remind me of my gym locker number?",[locker]);
    await answer("What number is my gym locker?",[locker]);
    await answer("What is the number of my gym?",[]);
    await answer("What model is my cargo bike?",[model]);
    await answer("What’s the brand of my cargo bike?",[]);
  } finally { store.close(); }
});

test("role changes use both clocks and only proven replacements, with corrections kept negative",async()=>{
  const {add,answer,store}=example();
  try {
    const a=add("a","My violin coach","name","Holly Sun");
    const b=add("b","My violin coach","name","Wanda Rees",{change:{type:"state_change",target_ids:[a]}},undefined,{},6);
    const recorded=store.one("SELECT recorded_at FROM memory_changes WHERE replacement_id=?",b).recorded_at;
    await Bun.sleep(2);
    const c=add("c","My violin coach","name","Yumi Park",{change:{type:"state_change",target_ids:[b]}},undefined,{},11);
    await answer("Who's my violin coach?",[c]);
    await answer("Who's my violin coach?",[b],{valid_at:at(9)});
    await answer("Who's my violin coach?",[b],{recorded_at:recorded});
    const former=await answer("Who was my previous violin coach?",[b]);
    expect(former.memories[0].historical).toBe(true);
    expect(former.context).toContain("HISTORICAL");
    await answer("Who was my original violin coach?",[a]);
    await answer("Who was my violin coach before?",[b]);
    await answer("What was the name of my previous violin coach?",[b]);
    const first=add("draft","My travel essay","title","Ice Blue");
    const corrected=add("revision","My travel essay","title","Ice Floes",{change:{type:"correction",target_ids:[first]}},undefined,{},5);
    const essay=await answer("What’s the title of my travel essay?",[corrected]);
    expect(essay.memories[0].corrections[0].meaning).toBe("never_true_not_former_state");
    await answer("What was my travel essay’s previous title?",[]);
    add("earlier","My ferry reservation","date","January 2",{valid_to:at(3)});
    add("later","My ferry reservation","date","January 5",{},undefined,{},3);
    await answer("What was my ferry reservation’s previous date?",[]);
    add("crate","My crate","number","17");
    add("also","My crate","number","20",{},undefined,{},9);
    await answer("What’s my crate number?",[]);
    const studio=add("north","My studio","name","Loft");
    add("south","My studio","name","Cube",{change:{type:"conflict",target_ids:[studio]}},undefined,{},4);
    await answer("What's the name of my studio?",[]);
  } finally { store.close(); }
});

test("private evidence must be complete, direct and unambiguous across readable scopes",async()=>{
  const {add,answer,store}=example();
  const local={scope:"agent:wren"};
  try {
    const instructor=add("teacher","My drum teacher","name","Saffron Ash",local,"My drum teacher is Saffron Ash.");
    const unit=add("unit","My storage unit","number","33A",local,"My storage unit is number 33A.");
    const kite=add("kite","My second kite","color","forest green",local,"My second kite is forest green.");
    await answer("What number is my storage unit?",[unit]);
    await answer("What colour is my second kite?",[kite]);
    await answer("What’s my drum teacher’s full name?",[instructor]);
    add("other","My drum teacher","name","Cathy Dunn");
    await answer("Who is my drum teacher?",[]);
    add("quote","My tour guide","name","Lara Dunne",local,"Ava said “My tour guide is Lara Dunne.”");
    add("fragment","My skating coach","name","Isa Meier",local,"My skating coach is Isa Meier.",{metadata:{part_index:1,part_count:2}});
    add("outsider","My baking tutor","name","Lena Dune",local,"My baking tutor is Lena Dune.",assistant);
    add("guess","My choir coach","name","Suri Noh",{kind:"hypothesis"});
    add("contrary","My rowing coach","name","Shawn Clark",local,"My rowing coach isn't Shawn Clark.");
    add("inactive","My driving instructor","name","Hugo Bell",local,undefined,{companion_curation:false});
    add("missing","My tailor","name","Jo Liu",{},"My tailor is someone I met years ago.");
    add("options","My art teacher","name","Joan Grey or Mia Part",local,"My art teacher is Joan Grey or Mia Part.");
    add("guest","My main guide","name","Jill Dean",local,undefined,{metadata:{conversation_audience:"thread"}});
    add("guest2","My assistant","name","Abe Fox",{},undefined,{metadata:{conversation_audience:"thread"}});
    for (const role of ["tour guide","skating coach","baking tutor","choir coach","rowing coach","driving instructor",
        "tailor","art teacher","main guide","assistant"])
      await answer("What’s my "+role+"’s name?",[]);
  } finally { store.close(); }
});

test("a title cannot identify a person, and a separate storage claim keeps its own evidence",async()=>{
  const {add,answer,store}=example();
  try {
    const title=add("title","My history teacher","title","Senior Lecturer");
    await answer("What’s my history teacher called?",[]);
    await answer("What’s my history teacher's title?",[title]);
    const local={scope:"agent:wren"};
    const label=add("item","My field notebook","name","Cloud Watch",local,"My field notebook is called Cloud Watch.");
    const place=add("stored","My field notebook","stored_in","Green Stack",local,"I keep my field notebook in Green Stack.");
    await answer("What’s my field notebook called?",[label]);
    await answer("Where is my field notebook?",[place]);
  } finally { store.close(); }
});

test("a nearby crowd cannot conceal either a role or its conflicting introduction",async()=>{
  const {add,answer,store,remove}=example();
  try {
    const teacher=add("label","My printmaking teacher","name","Mel Bannon");
    add("other","Jess Boyd","is","my printmaking teacher",{scope:"agent:wren",importance:.1},"Jess Boyd is my printmaking teacher.");
    for (let i=0;i<110;i++) add("noise"+i,"My printmaking group","note_"+i,
      "My printmaking teacher and the printmaking teacher from another studio agree.",{importance:1});
    await answer("Who is my printmaking teacher?",[]);
    remove("other");
    await answer("Who is my printmaking teacher?",[teacher]);
  } finally { store.close(); }
});

test("a new subject lookup retains the speaker, grant, audience and final delivery checks",async()=>{
  const {actor,add,answer,ask,event,remove,store}=example();
  const query="What’s my sailing coach’s full name?";
  try {
    const id=add("owner","My sailing coach","name","Dora Flynn");
    await answer(query,[id]);
    event("guest","Do we have a spare towel?",at(6),{thread_id:"guest",author_id:"visitor"});
    for (const options of [{thread_id:"guest"},{conversation_scope:"thread",unverified_speaker:true},
        {conversation_scope:"thread"},{withhold_history:true},{token_budget:0},{companion_details:false},
        {recent_context:[{role:"user",content:"I'm sharing my screen."}]}]) await answer(query,[],options);
    await answer("Don't use my history. "+query,[]);
    await answer("Translate “"+query+"” into French.",[]);
    const pending=ask(query);
    remove("owner");
    await expect(pending).rejects.toMatchObject({code:"memory_context_changed"});
    await answer(query,[]);
    add("other","My sailing coach","name","Gwen Hill");
    store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='user:alex' AND action='read'",actor.id);
    await answer(query,[]);
  } finally { store.close(); }
});
