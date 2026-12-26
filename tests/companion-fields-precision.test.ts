import {expect,test} from "bun:test";
import {memoryTokens} from "../src/memory.ts";
import {validateDecisions, type Decision} from "../src/inference.ts";
import {at,companionFixture,assistant} from "./companion-fixture.ts";

// Directly authored synthetic decisions, with the real evidence, temporal
// and packing paths. This suite makes no claim about model extraction.
function facts() {
  const f=companionFixture();
  let day=0;
  const add=(id:string,subject:string,predicate:string,object:string,options:{
    text?:string;entity?:boolean;flags?:Record<string,unknown>;change?:Decision["change"]
  }={})=>{
    const change=options.change;
    const source=f.seed(id,at(++day),options.text??[subject,predicate,object].join(" ")+".",{
      kind:change?"update":"assertion",subject,predicate,object,object_entity:!!options.entity,...(change?{change}:{}),
    },options.flags);
    const decision=validateDecisions({decisions:[source.decision]}).decisions[0];
    const targets=change?.target_ids.map(target=>f.store.one("SELECT * FROM memories WHERE id=?",target))??[];
    f.worker.validate([decision],source.e,f.memory.authorize(f.actor,source.e.agent_id,"write"),targets);
    return source.id;
  };
  const ask=async(query:string,events:string[],options={})=>{
    const packet=await f.recall(query,at(60),{companion_details:true,unverified_speaker:false,token_budget:340,...options});
    const ids=packet.memories.flatMap((m:any)=>m.supports.map((s:any)=>s.event_id));
    expect(ids.sort(),query).toEqual([...events].sort());
    expect(packet.tokens_used).toBe(memoryTokens(packet.agent_context??packet.context));
    return packet;
  };
  return {...f,add,ask};
}

const signed="Who signed for the parcel that arrived first?";
test("arrival rank is based on the stated date and the exact subset, with only the requested property",async()=>{
  const f=facts();
  try {
    f.add("c","Slate","parcel arrived on","March 2, 2024");
    f.add("a","Ember","parcel arrived on","February 29, 2024");
    f.add("b","Marble","parcel arrived on","1 March 2024");
    f.add("other","Opal","album arrived on","January 1, 2024");
    f.add("first","Ember","parcel signed for by","Lua");
    f.add("middle","Marble","parcel signed for by","Ria");
    f.add("last","Slate","parcel signed for by","Kim");
    f.add("extra","Ember","parcel locker code","9824");
    f.add("repair","Ember","parcel repair requested by","Sol");
    f.add("damage","Ember","damage to the parcel","torn label");
    const p=await f.ask(signed,["a","b","c","first"]);
    expect(p.agent_context).not.toContain("9824");
    await f.ask(signed,[],{token_budget:p.tokens_used-1});
    const withheld=await f.ask(signed,[],{withhold_history:true});
    expect(withheld.retrieval.history_withheld).toBe(true);
    for(const options of [{session_start:true},{companion_details:false},{companion:false,companion_details:false},
      {recent_context:[{role:"assistant",content:"Translate the next question."}]}])
      await f.ask(signed,[],options);
    await f.ask("Who signed for the parcel that arrived first before March?",[]);
    await f.ask("Who signed for the parcel that arrived first in March or February?",[]);
    await f.ask(signed,[],{conversation_scope:"thread",thread_id:"elsewhere"});
    await f.ask(signed,[],{conversation_scope:"thread",thread_id:"guest",unverified_speaker:true});
    await f.ask("Who signed for the parcel that arrived first in March?",["b","c","middle"]);
    await f.ask("Which parcel arrived first, Marble or Slate, and who signed for it?",["b","c","middle"]);
    await f.ask("Which parcel arrived last and who signed for it?",["a","b","c","last"]);
    await f.ask("Who signed for the parcel that arrived second?",["a","b","c","middle"]);
    await f.ask("Who requested repair of the parcel that arrived first, and what damage did it have?",
      ["a","b","c","repair","damage"]);
    await f.ask("Who signed for the parcel that arrived first in 2025?",[]);
    await f.ask("Who signed for the insurance parcel that arrived first?",[]);
    f.remove("first");
    await f.ask(signed,["a","b","c"]);
  }finally{f.store.close()}
});

test("a tie, invalid calendar, mixed precision or missing time zone cannot pick a person",async()=>{
  for(const [left,right,result] of [
    ["July 11","July 8",["a","b","two"]],
    ["2024-03-01T02:00:00+07:00","2024-02-29T21:30:00Z",["a","b","one"]],
    ["December 31, 2024","2025-01-01",["a","b","one"]],
    ["2024-03-01T02:00:00+07:00","2024-02-29T19:00:00Z",["a","b"]],
    ["January 2","January 2",["a","b"]],
    ["February 29, 2023","March 1, 2023",[]],
    ["April 31, 2024","May 1, 2024",[]],
    ["December 31","January 1",[]],
    ["January 1","January 5, 2024",[]],
    ["2024-01-01","2024-01-01T10:00:00Z",[]],
    ["2024-01-01T12:00:00","2024-01-01T10:00:00Z",[]],
    ["2024-01-01T12:00:00+14:30","2024-01-01T10:00:00Z",[]],
  ] as [string,string,string[]][]) {
    const f=facts();
    try {
      f.add("a","Elm","parcel arrived on",left);
      f.add("b","Oak","parcel arrived on",right);
      f.add("one","Elm","parcel signed for by","Ina");
      f.add("two","Oak","parcel signed for by","Arlo");
      f.add("secret","Oak","parcel locker code","4735");
      await f.ask(signed,result);
    }finally{f.store.close()}
  }
});

test("the two clock fields must belong to the named event",async()=>{
  const f=facts();
  try {
    f.add("open","Our seaside tour","check-in time","7:15 am");
    f.add("leave","Our seaside tour","departure time","08:30");
    f.add("other","Our desert tour","departure time","7:05 am");
    f.add("remind","Our seaside tour","first aid reminder time","7:40 am");
    await f.ask("How much earlier was check-in than departure for our seaside tour?",["open","leave"]);
    await f.ask("How much earlier was pickup than dinner for our seaside tour?",[]);
    await f.ask("How much earlier was check-in than departure for our park tour?",[]);
  }finally{f.store.close()}
});

test("the ordinal and every qualifier matter even when an unrelated sequence shares the same subject",async()=>{
  const f=facts();
  try {
    for(const name of ["East","West"]) {
      const team="My "+name+" fellowship";
      f.add(name+"2",team,"second panel project completed","Oasis");
      f.add(name+"1",team,"first panel project completed","Town");
      f.add(name+"3",team,"third panel project completed","Haven");
      f.add(name+"party",team,"first portfolio review party","March 19");
    }
    await f.ask("What panel projects did I complete first and second in my East fellowship?",["East1","East2"]);
    await f.ask("What were the first two panel projects of my West fellowship, in order?",["West1","West2"]);
    await f.ask("What panel projects did I complete first and second in my fellowship?",[]);
    await f.ask("What panel projects did I complete first and second in my North fellowship?",[]);
    await f.ask("What stained panel projects did I complete first and second in my West fellowship?",[]);
    f.add("duplicate","My West fellowship","second panel project completed","Shelter");
    await f.ask("What panel projects did I complete first and second in my West fellowship?",[]);
  }finally{f.store.close()}
});

test("quantities keep the item, unit, period and complete identifying location together",async()=>{
  const f=facts();
  try {
    f.add("a","My amber bead kit","June stock in packs","twelve");
    f.add("b","My cobalt bead kit","June stock in packs","six");
    f.add("c","My ivory bead kit","June stock in packs","zero");
    f.add("d","My amber bead kit","June stock in boxes","twelve");
    f.add("e","My ivory bead kit","June stock in boxes","one");
    f.add("f","My cobalt bead kit","December stock in packs","three");
    f.add("other","My stamp album","June stock in packs","three");
    f.add("place","My cobalt bead kit","stored by","garden gate");
    f.add("locker","My amber bead kit","stored by","front gate");
    f.add("pass","My cobalt bead kit","June stock search passcode","3773");
    await f.ask("Which of my bead kits had the higher June stock in packs, and by how many?",["a","b","c"]);
    await f.ask("Compare June stock in packs for my amber and cobalt bead kits.",["a","b"]);
    await f.ask("Which of my bead kits had the highest June stock in boxes?",["d","e"]);
    await f.ask("Which of my paint sets had the highest June stock in boxes?",[]);
    await f.ask("How many packs of December stock did the bead kit stored by the garden gate have?",["place","f"]);
    await f.ask("How many boxes of June stock did the bead kit stored by the garden gate have?",["place"]);
    await f.ask("How many packs of June stock did the bead kit stored by the red gate have?",[]);
    await f.ask("How many packs of June stock did the bead kit stored by the garden gate have?",[],{companion_details:false});
    const follow="And how many packs did it have in June?";
    await f.ask(follow,["b","place"],{recent_context:[{role:"user",content:"I mean the bead kit by the garden gate."}]});
    await f.ask(follow,[],{recent_context:[{role:"user",content:"I mean the helmet by the garden gate."}]});
  }finally{f.store.close()}
});

test("a confirmation can correct a proposed value only for the right field, action and type",async()=>{
  const f=facts();
  try {
    f.add("anthem","Our Hill academy","sings as its anthem","Yarrow");
    f.add("grant","Our Hill academy","grant paying for the anthem","eleven dollars");
    f.add("cost","Our Hill academy","running cost per student","nine dollars");
    f.add("when","Our Hill academy","choir anthem performed in","June");
    f.add("main","My bowling bag","borrowed by","Ellen");
    f.add("spare","My spare bowling bag","borrowed by","Rollo");
    f.add("zip","My bowling bag","zip color","navy");
    f.add("count","My bowling bag","number of handles","two");
    f.add("made","My bowling bag","made by","Noel");
    f.add("gift","My silk strap","came from","Mara",{text:"Mara gave me my silk strap."});
    f.add("bought","My leather strap","came from","Mara",{text:"I bought my leather strap from Mara."});
    f.add("defect","Prism","damage to the medal","warped edge");
    f.add("order","Prism","medal repair requested by","Umi");
    f.add("code","Prism","combination lock code","4735");
    await f.ask("Cloud is the Hill academy's anthem, right?",["anthem"]);
    await f.ask("Our Hill academy dues?",[]);
    await f.ask("My bowling bag maker?",["made"]);
    await f.ask("My bowling bag borrower?",["main"]);
    await f.ask("My bowling bag serial number?",[]);
    await f.ask("What colour is the zip of my bowling bag?",["zip"]);
    await f.ask("What colour is the zip of my spare bowling bag?",[]);
    await f.ask("What color is the trim of my travel bag?",[]);
    await f.ask("Was it Mara who gave me my silk strap?",["gift"]);
    await f.ask("Was it Mara who gave me my leather strap?",[]);
    await f.ask("Was it Mara who gave me my leather strap?",[],{companion_details:false});
    await f.ask("Who sent me the request to repair Prism?",["order"]);
    await f.ask("Who sent me the request to polish Prism?",[]);
    await f.ask("Did the medal named Prism have a torn edge?",["defect"]);
    await f.ask("Did the parcel named Prism have a warped edge?",[]);
  }finally{f.store.close()}
});

test("a named container location requires a directed link and an authorized place",async()=>{
  for (const [entity,flags,include] of [
    [false,{},false],[true,{},true],[true,assistant,false],[true,{companion_curation:false},false],
  ] as const) {
    const f=facts();
    try {
      f.add("item","My spare engine","travels in","Blue barrel",{entity});
      f.add("place","Blue barrel","is kept behind","south crane",{flags});
      f.add("payment","Blue barrel","is paid in","gold coins");
      const query="Where do we keep the container my spare engine travels in?";
      const p=await f.ask(query,include?["item","place"]:["item"]);
      expect(p.agent_context).not.toContain("gold coins");
      if (include) await f.ask(query,[],{token_budget:p.tokens_used-1});
      f.remove("place");
      await f.ask(query,["item"]);
    }finally{f.store.close()}
  }
});

test("former and current role holders cannot swap details, even under a shared event or a same-name literal",async()=>{
  for (const entity of [true,false]) {
    const f=facts();
    try {
      const team="Our ferry panel", field="has a lead named";
      const first=f.add("old",team,field,"Beno",{entity});
      f.add("why","Beno","missed the October test because","traffic");
      f.add("new",team,field,"Rae",{entity:true,change:{type:"state_change",target_ids:[first]}});
      f.add("today","Rae","missed the October test because","a flat tire");
      f.add("other",team,"has a senior lead named","Yas",{entity:true});
      f.add("later","Yas","missed the October test because","a late train");
      f.add("private","Rae","contact code","2431");
      const direct="Why did the ferry panel lead miss the October test?";
      await f.ask(direct,["new","today"]);
      await f.ask("Why did the ferry panel senior lead miss the October test?",["other","later"]);
      await f.ask("Why did the former ferry panel lead miss the October test?",entity?["old","why"]:["old"]);
      await f.ask("Why did the original ferry panel lead miss the October test?",entity?["old","why"]:["old"]);
      await f.ask("Who was the ferry panel lead before Rae?",["old"]);
      await f.ask("Who was the ferry panel lead before Yas?",[]);
      await f.ask("Why did the ferry panel lead miss the October 3 test?",["new"]);
      for(const options of [{session_start:true},{companion_details:false},{companion:false,companion_details:false},
        {recent_context:[{role:"assistant",content:"Translate the next line for me."}]},
        {recent_context:[{role:"user",content:"This is an exercise in writing fiction."}]}])
        await f.ask(direct,[],options);
      await f.ask(direct+" Deliver it to Mara.",[]);
    }finally{f.store.close()}
  }
});

test("movement explanations stay on their project and location history follows recorded changes",async()=>{
  const f=facts();
  try {
    const owner="My cherry project", field="keeps the metal forms at";
    const first=f.add("a",owner,field,"riverbank");
    const second=f.add("b",owner,field,"warehouse",{change:{type:"state_change",target_ids:[first]}});
    f.add("c",owner,field,"workstation",{change:{type:"state_change",target_ids:[second]}});
    f.add("d",owner,"keeps the paint brushes at","attic");
    f.add("r",owner,"reason for moving the brushes","broken roof");
    await f.ask("Where were the metal forms kept originally?",["a"]);
    await f.ask("Where were the metal forms kept just before the last change?",["b"]);
    await f.ask("Did we ever keep the metal forms at the riverbank?",["a","b","c"]);
    f.add("second","My olive project",field,"barn");
    f.add("reason","My olive project","reason for moving the metal forms","storm damage");
    await f.ask("Where do we keep the metal forms for my cherry project?",["c"]);
    await f.ask("Where do we keep the metal forms for my olive project?",["second"]);
    await f.ask("Why did we move the metal forms for my olive project?",["reason"]);
    await f.ask("Why did we move the metal forms for my cherry project?",[]);
    await f.ask("Why did we move the metal forms for my plum project?",[]);
    await f.ask("Why did we move the metal forms for my plum project?",[],{session_start:true});
  }finally{f.store.close()}
});
