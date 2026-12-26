import {expect,test} from "bun:test";
import type {Decision} from "../src/inference.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

// Synthetic assertions. Check the actual scoped packet and its citations.
function library() {
  const f=companionFixture();
  const add=(id:string,subject:string,predicate:string,object:string,extra:Partial<Decision>={},
    line=subject+"'s "+predicate.replaceAll("_"," ")+" is "+object+".",event={},day=2)=>
    f.seed(id,at(day),line,{scope:"user:alex",kind:"assertion",subject,predicate,object,...extra},event).id;
  const read=(query:string,options={})=>f.recall(query,at(20),
    {thread_id:"today",unverified_speaker:false,companion_details:true,token_budget:160,...options});
  async function check(query:string,id?:string,options={}) {
    const p=await read(query,options);
    expect(p.memories.map(m=>m.id),query).toEqual(id?[id]:[]);
    expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
    if (id) expect(p.context).toContain(p.memories[0].object);
    else expect(p.context).toBe("");
    return p;
  }
  return {...f,add,read,check};
}
const local={scope:"agent:wren"};

test("the verb determines the role, and the entire group and chronology still have to match",async()=>{
  const {add,check,store}=library();
  try {
    const first=add("early","My outreach crew leader","name","Uma Lynn");
    const next=add("current","My outreach crew leader","name","Kia Stone",
      {change:{type:"state_change",target_ids:[first]}},undefined,{},8);
    add("other","My junior outreach crew leader","name","Nell Byrne");
    const second=add("director","My outreach crew director","name","Kia Stone");
    const captain=add("captain","My fencing squad captain","name","Carla Wood",local,"Carla Wood is my fencing squad captain.");
    for(const q of ["Who leads my outreach crew?", "Who was the person leading my outreach crew?",
      "Who is my outreach crew’s leader?", "What's the name of the leader of my outreach crew?"])
      await check(q,next);
    await check("Who directs my outreach crew?",second);
    await check("Who captains my fencing squad?",captain);
    await check("Who leads my outreach crew?",first,{valid_at:at(4)});
    const past=await check("Who was the previous leader of my outreach crew?",first);
    expect(past.memories[0].historical).toBe(true);
    for (const q of ["Who leads my crew?", "Who manages my outreach crew?", "Who leads our outreach crew?",
      "Who was led by my outreach crew?", "Who leads my other outreach crew?", "Who is Kia Stone to me?",
      "Who leads my previous outreach crew?", "Who is my outreach crew leader's manager?"])
      await check(q);
  } finally {store.close()}
});

test("a side of the family is one role, never a path through a matching person's name",async()=>{
  const {add,check,remove,store}=library();
  try {
    const gran=add("gran","My maternal grandmother","name","Susie Ng");
    const grandad=add("grandad","My father’s father","full_name","Ben Reeves");
    const sis=add("sister","My older sister","name","Hope Ross");
    add("mum","My mother","name","Mia Rook");
    add("unlinked","Mia Rook","mother","Susie Ford");
    for(const q of ["What was my mum’s mum called?", "What's my mom's mother's name?",
      "What’s my grandma on my mother's side called?"]) await check(q,gran);
    await check("What's my paternal grandfather’s full name?",grandad);
    await check("What’s my big sister called?",sis);
    for(const q of ["What's my grandmother's name?", "What is Dad's mum called?", "Who’s my little sister?",
      "What's my mum's mum's sister called?", "What was her mother's name?"]) await check(q);
    add("other","My mom's mother","name","Vi Kirk",local);
    await check("What’s my maternal grandmother called?");
    remove("other");
    const rival=add("edge","Alex","has_maternal_grandmother","Nella James");
    expect(rival).not.toBe(gran);
    await check("What's my mum’s mum’s name?");
    remove("edge");
    await check("What's my mum’s mum’s name?",gran);
  } finally {store.close()}
});

test("relocation details need an explicit destination and a unit when requested",async()=>{
  const {add,check,store}=library();
  try {
    const dad=add("dad","My dad","name","Wen Lau");
    const place=add("flat","My dad","new_flat","16G Willow Steps");
    const move=add("cousin","My cousin","moved_to","Flat 28C, Hill Quay",local,"My cousin moved to Flat 28C, Hill Quay.");
    add("stale","My dad","previous_flat","5 Bay View");
    add("namesake","Wen Lau","new_flat","91 Oak Road");
    add("planned","My mother","plans_to_move_to","2A Maple Cottages");
    add("no-unit","My uncle","new_apartment","East Terrace");
    await check("What's Dad's full name again?",dad);
    await check("Where did my father move to, including the flat number?",place);
    await check("Where's Dad's new flat?",place);
    await check("Where did my cousin move, including the unit number?",move);
    for(const q of ["Where did Dad move from?", "Where did Mum move to?", "Where did your dad move to?",
      "Where did my uncle move to, including the apartment number?", "What's Dad's phone number?"]) await check(q);
    add("other","My father","name","Zev Nash",local);
    await check("What's Dad’s name?");
    await check("Where did my father move?");
  } finally {store.close()}
});

test("titles and aliases keep the naming direction, literal value and direct private witness",async()=>{
  const {add,check,store,remove}=library();
  try {
    const art=add("art","My family photo project","title","Home Again",{},"My family photo project is called Home Again. Unshared aside.");
    add("sub","My family photo project","subtitle","At the Cabin");
    const ship=add("boat","My canal boat","nickname","Fast Fish",local,"My nickname for my canal boat is Fast Fish.");
    const log=add("log","My field journal","title","Northern Rain",local,"I called my field journal Northern Rain.");
    for(const q of ["What did I call my family photo project?", "What did I title my family photo project?",
      "What title did I give my family photo project?", "What was the title I gave my family photo project?",
      "Do you remember what I called my family photo project?"]) {
      const packet=await check(q,art);
      expect(packet.memories[0].supports[0].excerpt).toBe("Home Again");
      expect(JSON.stringify(packet)).not.toContain("Unshared aside");
    }
    await check("What's my nickname for my canal boat?",ship);
    await check("What did I call my field journal?",log);
    for(const q of ["What did I call your family photo project?", "What did she call my field journal?",
      "What alias did I use for my canal boat?", "What did I call my family project?"]) await check(q);
    add("rival","My family photo project","name","Cedar");
    await check("What did I call my family photo project?");
    await check("What did I title my family photo project?",art);
    remove("log");
    for(const [i,[line,flags]] of ([
      ["Jo said I called my field journal Northern Rain.",{}],["I called my field journal Northern Rain.",assistant],
      ["I called my field journal Northern Rain.",{companion_curation:false}],
      ["I called my field journal Northern Rain.",{metadata:{part_index:1,part_count:2}}],
    ] as const).entries()){
      add("unproved"+i,"My field journal","title","Northern Rain",local,line,flags);
      await check("What did I call my field journal?");
      remove("unproved"+i);
    }
  } finally {store.close()}
});

test("a colloquial family name still needs a live owner grant and a current source",async()=>{
  const {add,check,store,actor,seed,memory,read,remove}=library();
  const q="What’s Mum’s full name?";
  try {
    const other=store.authenticate(store.bootstrap("Separate studio").token);
    memory.bind(other,other.id,"wren");
    seed("foreign",at(3),"My mum's name is Ora Wells.",{scope:"user:alex",kind:"assertion",subject:"My mum",predicate:"name",object:"Ora Wells"},{},other);
    await check(q);
    const first=add("name","My mother","name","Kari Kent");
    await check(q,first);
    for(const options of [{withhold_history:true},{companion_details:false},{conversation_scope:"thread",unverified_speaker:true},
      {recent_context:[{role:"user",content:"I'm sharing my screen."}]},{token_budget:0}]) await check(q,undefined,options);
    const updated=add("name","My mother","name","Kari Lane",{},undefined,{revision:2},4);
    await check(q,updated);
    const pending=read(q);
    remove("name",3);
    await expect(pending).rejects.toMatchObject({code:"memory_context_changed"});
    await check(q);
    add("new","My mom","name","Ida Brookes");
    store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='user:alex' AND action='read'",actor.id);
    await check(q);
  } finally {store.close()}
});

test("a different representation keeps its own checks and cannot settle a competing introduction",async()=>{
  const {add,check,remove,store}=library();
  try {
    const edge=add("edge","My mountain team","leader","Rafi Wells",{...local,object_entity:true},
      "My mountain team's leader is Rafi Wells.");
    const query="Who leads my mountain team?";
    await check(query,edge);
    const person=add("other","My mountain team's leader","name","Maya Wang");
    await check(query);
    remove("edge");
    await check(query,person);
    await check("What’s my mountain team’s leader called?",person);
    const album=add("album","Alex","trip_album_title","Wet Weather",local,"I called my trip album Wet Weather.");
    await check("What did I call my trip album?",album);
    await check("What alias do I use for my trip album?");
  } finally {store.close()}
});
