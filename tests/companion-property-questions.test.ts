import {expect,test} from "bun:test";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

// Authored assertions exercise protected recall independently of extraction.
// A plain label can reach ordinary ranking even on a detailed owner read.
function facts() {
  const f=companionFixture();
  const add=(id:string,subject:string,predicate:string,object:string,
      line="My "+subject.toLowerCase()+" "+predicate.replaceAll("_"," ")+" is "+object+".")=>
    f.seed(id,at(1),line,{kind:"assertion",subject,predicate,object});
  const ask=async(query:string,expected:string[],settings={})=>{
    const result=await f.recall(query,at(8),{unverified_speaker:false,companion_details:true,token_budget:240,...settings});
    expect(result.memories.flatMap(m=>m.supports.map((s:any)=>s.event_id)),query).toEqual(expected);
    if (!expected.length) expect(result.context,query).toBe("");
    return result;
  };
  return {...f,add,ask};
}

const number="What is my transit permit number?";
test("a missing property cannot reuse the place an item is kept",async()=>{
  const f=facts();
  try {
    f.add("place","Transit permit","location","in the red box","My transit permit is in the red box.");
    for (const settings of [{},{companion_details:false},{companion:false,companion_details:false}]) {
      for(const q of [number,"What is my permit number?","My permit number?","What’s my transit permit number",
        "What number is my transit permit?","What's the number of my transit permit?",
        "Could you remind me of my transit permit number?","Tell me what my transit permit number is.",
        "I'm overwhelmed by the paperwork. "+number,
        "What is my transit permit fee?","What's my transit permit expiration date?",
        "What’s my transit permit ID?", "What is my transit permit code?"]) {
        const result=await f.ask(q,[],settings);
        expect(result.agent_context??"",q).not.toContain("red box");
      }
      await f.ask("Where is my transit permit?",["place"],settings);
      await f.ask("What is my transit permit location?",["place"],settings);
    }
  } finally {f.store.close()}
});

test("an exact property retains its qualifiers, owner and source",async()=>{
  const f=facts();
  try {
    f.add("room","Transit permit","room_number","32B");
    f.add("count","Transit permit","number_of_uses","two");
    f.add("phone","Transit permit","phone_number","demo");
    f.add("serial","Transit permit","serial_number","TQ4");
    f.add("other","Parking permit","number","44A");
    f.add("theirs","Rhea's transit permit","number","86K","Rhea's transit permit number is 86K.");
    f.add("brand","Transit permit","brand","Daybreak");
    await f.ask(number,[]);
    await f.ask("My transit permit number?",[]);
    await f.ask("What's my transit permit serial number?",["serial"]);
    await f.ask("What is my transit permit model?",[]);
    await f.ask("What brand is my transit permit?",["brand"]);
    f.add("mine","Transit permit","number","Q9");
    for(const q of [number,"What number is my transit permit?", "What's my transit permit’s number?",
      "Could you remind me of my transit permit number?", "Do you remember my transit permit number?"])
      await f.ask(q,["mine"]);
    await f.ask("What is my blue transit permit number?",[]);
    await f.ask("What is my permit number?",[]);
    await f.ask(number,[],{thread_id:"away",conversation_scope:"thread"});
    await f.ask(number,[],{thread_id:"visitor",unverified_speaker:true,conversation_scope:"thread"});
    await f.ask(number,[],{withhold_history:true});
    f.remove("mine");
    await f.ask(number,[]);
  } finally {f.store.close()}
});

test("an item's number does not tell the speaker where to look for it",async()=>{
  const f=facts();
  try {
    f.add("number","Transit permit","permit_number","8B","My transit permit number is 8B.");
    await f.ask(number,["number"]);
    await f.ask("Where's my transit permit?",[]);
    await f.ask("What is my transit permit location?",[]);
    f.add("place","Transit permit","stored_in","the side drawer","I stored my transit permit in the side drawer.");
    await f.ask("Where's my transit permit?",["place"]);
    await f.ask("What is my transit permit location?",["place"]);
    await f.ask("What's my transit permit's location?",["place"]);
    await f.ask("What is my transit permit's location?",["place"]);
    const query="What is the location of my transit permit?";
    await f.ask(query,["place"]);
    for(const settings of [{withhold_history:true},{token_budget:1},{thread_id:"elsewhere",conversation_scope:"thread"},
      {thread_id:"visitor",conversation_scope:"thread",unverified_speaker:true}])
      await f.ask(query,[],settings);
    f.add("other","Transit permit","location","the cupboard","My transit permit is in the cupboard.");
    await f.ask(query,[]);
    f.remove("other");
    await f.ask(query,["place"]);
    f.remove("number");
    await f.ask("What is my transit permit location?",["place"]);
    f.remove("place");
    await f.ask("Where's my transit permit?",[]);
    f.add("mat","Transit permit","hidden_under","the mat","My transit permit is under the mat.");
    await f.ask("What is my transit permit location?",["mat"]);
  } finally {f.store.close()}
});

test("a detailed location question still needs one direct storage statement for this owner's item",async()=>{
  for (const [subject,line] of [
    ["Transit permit","I stored Rhea's transit permit in the side drawer."],
    ["Transit permit","I might have stored my transit permit in the side drawer."],
    ["Transit permit","I stored my transit permit in the top drawer."],
    ["Blue transit permit","I stored my blue transit permit in the side drawer."],
  ]) {
    const f=facts();
    try {
      f.add("number","Transit permit","permit_number","8B","My transit permit number is 8B.");
      f.add("place",subject,"stored_in","the side drawer",line);
      await f.ask("What is my transit permit location?",[]);
    } finally {f.store.close()}
  }
  for (const flags of [assistant,{companion_curation:false},{metadata:{atlas_partial_statement:true}}]) {
    const f=facts();
    try {
      f.add("number","Transit permit","permit_number","8B","My transit permit number is 8B.");
      f.seed("place",at(1),"I stored my transit permit in the side drawer.",{
        kind:"assertion",subject:"Transit permit",predicate:"stored_in",object:"the side drawer",
      },flags);
      await f.ask("What is the location of my transit permit?",[]);
    } finally {f.store.close()}
  }
});

test("a vendor fee cannot identify the vendor",async()=>{
  const f=facts();
  try {
    f.add("fee","Garden pass","vendor_fee","five dollars");
    await f.ask("What is my garden pass supplier?",[]);
    await f.ask("What's my garden pass vendor fee?",["fee"]);
    f.add("vendor","Garden pass","supplied_by","Green Hall","My garden pass is supplied by Green Hall.");
    await f.ask("What is my garden pass supplier?",["vendor"]);
  } finally {f.store.close()}
});

test("multiple values and nearby holders cannot supply a single identifier",async()=>{
  for(const rows of [
    [["Parcel locker","number","8A"],["Parcel locker","number","9B"]],
    [["Office parcel locker","number","7C"]],
    [["Our parcel locker","number","6D"]],
    [["Rhea's parcel locker","number","4E"]],
    [["Parcel locker number","location","by the door"]],
  ] as const) {
    const f=facts();
    try {
      for (const [subject,field,value] of rows)
        f.add(value,subject,field,value,subject+" "+field+" is "+value+".");
      await f.ask("What's my parcel locker number?",[]);
    } finally {f.store.close()}
  }
});
