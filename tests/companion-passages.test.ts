import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {passageRelevant} from "../src/companion-passages.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const details={valid_at:undefined,thread_id:"return",unverified_speaker:false,companion_details:true,token_budget:300};
function history() {
  const f=companionFixture();
  function add(id:string,day:number,text:string,revision=1) {
    const row=f.seed(id,at(day),text,{predicate:"personal_moment"},{revision});
    f.worker.validate([row.decision],row.e,f.memory.authorize(f.actor,"wren","write"),[]);
    expect(companionEpisodeAllowed(row.decision,row.e)).toBe(true);
    return row;
  }
  const read=async (query:string,extra:Record<string,unknown>={})=>{
    const packet=await f.recall(query,at(24),{...details,...extra});
    const text=packet.agent_context??"";
    expect(memoryTokens(text)).toBe(packet.tokens_used);
    expect(packet.tokens_used).toBeLessThanOrEqual(packet.token_budget);
    const records=packet.companion?.recollections??[];
    return {text,packet,records,ids:records.map(r=>r.source.event_id)};
  };
  return {...f,add,read};
}

const pair="Where did I build my model ferry, and where did I move it?";
const workshop="I built my model ferry in the south attic.";
const display="I moved my model ferry to the glass cabinet.";
test("a second action on the same item needs its own current source, with the same speaker and owner", async()=>{
  const f=history();
  try {
    f.add("other",1,"I moved my model tram to the games room.");
    f.add("actor",2,"I saw Ria move my model ferry to the museum.");
    f.add("cover",3,"I moved my model ferry cover to the blue box.");
    f.add("owner",4,"I moved his model ferry to the basement.");
    expect((await f.read(pair)).ids).toEqual([]);
    const build=f.add("build",5,workshop);
    expect((await f.read(pair)).ids).toEqual(["build"]);
    const move=f.add("move",6,display);
    const complete=await f.read(pair);
    expect(complete.records).toMatchObject([
      {question:1,source:{event_id:"build",memory_id:build.id,revision:1}},
      {question:2,source:{event_id:"move",memory_id:move.id,revision:1}},
    ]);
    expect(complete.text).toContain(JSON.stringify(workshop));
    expect(complete.text).toContain(JSON.stringify(display));
    expect(JSON.stringify(complete.packet)).not.toMatch(/games room|museum|blue box|basement/);
    for(const token_budget of [0,1,12,complete.packet.tokens_used-1,complete.packet.tokens_used]) {
      const {text,ids}=await f.read(pair,{token_budget});
      expect(text.includes(JSON.stringify(workshop))).toBe(ids.includes("build"));
      expect(text.includes(JSON.stringify(display))).toBe(ids.includes("move"));
      expect(text.includes("glass cabinet")).toBe(ids.includes("move"));
    }
    f.add("move",7,"I moved my model ferry to the oak shelf.",2);
    const revised=await f.read(pair);
    expect(revised.ids).toEqual(["build","move"]);
    expect(revised.records[1].source.revision).toBe(2);
    expect(revised.text).toContain("oak shelf");
    expect(revised.text).not.toContain("glass cabinet");
    f.remove("move",3);
    expect((await f.read(pair)).ids).toEqual(["build"]);
    f.remove("build");
    expect((await f.read(pair)).ids).toEqual([]);
    expect((await f.read(pair,{valid_at:at(9)})).ids).toEqual([]);
  } finally { f.store.close(); }
});

test("present activity needs a present statement and a past event cannot substitute for it",async()=>{
  const f=history();
  const query="Where did I draw my harbor maps and where do I display them now?";
  try {
    f.add("want",1,"I wanted to display my harbor maps at the museum.");
    f.add("before",2,"I displayed my harbor maps at the youth center.");
    f.add("draw",3,"I drew my harbor maps at the cabin.");
    expect((await f.read(query)).text).not.toMatch(/youth center|museum/);
    f.add("now",4,"I now display my harbor maps in the study.");
    expect((await f.read(query)).ids).toEqual(["draw","now"]);
    f.add("withdrawn",5,"I no longer display my harbor maps in the study.");
    expect((await f.read(query)).ids).not.toContain("now");
  } finally { f.store.close(); }
});

test("an explicit actor must perform the action, and a unique answer must survive corrections and clipping",async()=>{
  const query="Who built my scale windmill?";
  for (const reason of ["competitor","correction","clipped","unknown","crowded","borrowed","bystander"]){
    const f=history();
    try{
      f.add("witness",1,"I watched Kai build my scale windmill in the hangar.");
      expect((await f.read(query)).ids).toEqual([]);
      const source=f.add("build",2,"I built my scale windmill in the conservatory.");
      expect((await f.read(query)).ids).toEqual(["build"]);
      if(reason==="competitor") f.add("again",3,"I built my scale windmill in the dormitory.");
      if(reason==="correction") f.add("update",3,"I was mistaken about building my scale windmill.");
      if(reason==="clipped") f.store.run("UPDATE memory_events SET content=content||? WHERE id=?"," Another sentence.".repeat(40),source.e.id);
      if(reason==="unknown") f.store.run("UPDATE memory_events SET content=NULL,metadata_json=NULL WHERE id=?",source.e.id);
      if(reason==="crowded") for(let i=0;i<24;i++) f.add("row"+i,3,"I packed my scale windmill model in carton number "+i+".");
      if(reason==="borrowed") f.store.run("UPDATE memory_supports SET excerpt=excerpt||' Extra.' WHERE memory_id=?",source.id);
      if(reason==="bystander") f.event("extra","I am visiting.",at(3),{author_id:"guest"});
      expect((await f.read(query)).ids,reason).toEqual([]);
    } finally { f.store.close(); }
  }
});

test("a requested location, instrument, reason, or description cannot come from a different action",async()=>{
  for(const [query,irrelevant,answer] of [
    ["Where did I print my travel journal?","I printed the leaflet in the shop. Noor carried my travel journal there.","I printed my travel journal at the mill."],
    ["What did I buy at the autumn fair?","I bought a bowl for the autumn fair.","I bought a bowl at the autumn fair."],
    ["What did I find in the ticket booth?","I found a medal near the ticket booth.","I found a red scarf in the ticket booth as a surprise for Uma."],
    ["Which bowl did I buy at the autumn fair?","I bought a bowl at the autumn fair.","I bought a bronze bowl at the autumn fair."],
    ["Why did I rebuild my pigeon loft?","I rebuilt my pigeon loft in the courtyard.","I rebuilt my pigeon loft because the roof collapsed."],
    ["What did I rebuild my pigeon loft with?","I rebuilt my pigeon loft with Alan.","I rebuilt my pigeon loft with cedar boards."],
    ["How did I mend the canvas strap?","I mended the canvas strap with Fran.","I mended the canvas strap with brass rivets."],
  ]) {
    const f=history();
    try {
      f.add("other",1,irrelevant);
      expect((await f.read(query)).ids,query).toEqual([]);
      f.add("direct",2,answer);
      expect((await f.read(query)).ids,query).toEqual(["direct"]);
      f.remove("direct");
      expect((await f.read(query)).ids,query).toEqual([]);
    } finally { f.store.close(); }
  }
});

test("current direct evidence respects privacy, owner choice and the live private grant",async()=>{
  const f=history();
  const q="Who built my scale windmill?";
  try {
    f.add("story",1,"I built my scale windmill in the conservatory. My sister had surgery.");
    expect((await f.read(q)).ids).toEqual([]);
    f.remove("story");
    f.add("build",2,"I built my scale windmill in the conservatory.");
    expect((await f.read(q)).ids).toEqual(["build"]);
    for (const extra of [{companion_details:false},{unverified_speaker:undefined},{withhold_history:true},
      {conversation_scope:"thread"},{unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},
      {valid_at:at(20)},{recorded_at:at(20)},{reply_style:"task"},{session_start:true},
      {recent_context:[{role:"user",content:"I'm sharing my screen."}]}]) {
      expect(JSON.stringify((await f.read(q,extra)).packet)).not.toContain("conservatory");
    }
    for (const preface of ["Translate this. ","Keep my memories out of this. ","Someone is watching my screen. "])
      expect((await f.read(preface+q)).ids).toEqual([]);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read' AND scope='agent:wren'",f.actor.id);
    await expect(f.read(q)).rejects.toMatchObject({code:"memory_grant_required"});
  } finally { f.store.close(); }
});

test("a direct purpose retains both questions even after the first report is withdrawn",async()=>{
  const f=history();
  const query="Where did I buy my fishing boat and why did I sell it?";
  try {
    f.add("bought",1,"I bought my fishing boat at the harbor market.");
    f.add("sold",2,"I sold my fishing boat to pay for tuition.");
    expect((await f.read(query)).ids).toEqual(["bought","sold"]);
    f.remove("bought");
    expect((await f.read(query)).records).toMatchObject([{question:2,source:{event_id:"sold"}}]);
  } finally { f.store.close(); }
});

test("a location or result can be paraphrased while a missing item or commitment remains unsupported",()=>{
  const observation="I took a photograph of the lynx on a wall near the bridge.";
  expect(passageRelevant("Where was the lynx resting in my photograph?",observation)).toBe(true);
  expect(passageRelevant("Where was the otter resting in my photograph?",observation)).toBe(false);
  expect(passageRelevant("Where was my camera near the bridge?",observation)).toBe(false);
  const outcome="I turned the screw too hard and the frame split in two.";
  expect(passageRelevant("How did I manage to break the frame?",outcome)).toBe(true);
  expect(passageRelevant("What did I promise to fix on the frame?",outcome)).toBe(false);
});

test("placement corrections and explicit titles survive the extra answer checks",()=>{
  expect(passageRelevant("Where did I leave my violin case?",
    "I didn't leave my violin case in the van. I left it by the gate.")).toBe(true);
  const ask="Which book did I read in the town library?";
  expect(passageRelevant(ask,"I read a book in the town library. I sat by the door.")).toBe(false);
  expect(passageRelevant(ask,"I read a book titled Green Shoots in the town library. I sat by the door.")).toBe(true);
});
