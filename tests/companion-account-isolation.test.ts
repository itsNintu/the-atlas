import { test, expect } from "bun:test";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { at, companionFixture } from "./companion-fixture.ts";

const statement="I folded my first festival ticket into a paper kite when I arrived home.";
const query="What do you remember about my first festival ticket?";
const opts={companion_details:true,unverified_speaker:false};
const episode=(object:string,predicate="personal_moment")=>({
  kind:"episode" as const, subject:"Speaker", predicate, object, scope:"agent:wren", object_entity:false,
});
function allowed(content:string,object:string,predicate?:string) {
  return companionEpisodeAllowed(episode(object,predicate),{role:"user",agent_id:"wren",author_id:"alex",content});
}

test("an earlier statement cannot authenticate a matching sentence shape inside a script or transcript",()=>{
  const actual="I held a sign that said 'Fresh figs'.";
  const scripted="I held a sign that said 'Leaving for Quito'.";
  expect(allowed(actual,actual)).toBe(true);
  for(const intro of ["Example:","User:","Transcript:"]) {
    const source=actual+"\n"+intro+"\n"+scripted;
    expect(allowed(source,actual),intro).toBe(true);
    expect(allowed(source,scripted),intro).toBe(false);
  }
});

test("attribution survives a quotation in a script title or a heading introducing execution output",()=>{
  const script="For the script 'Blue kite', "+statement;
  expect(allowed(script,script)).toBe(false);
  for(const prefix of ["Please translate 'Summer'.\n","Execution output:\n","Tool result:\n","Transcript:\n"])
    expect(allowed(prefix+statement,statement),prefix).toBe(false);
  for(const real of ["I saw the script called 'Blue kite' at the festival and I took a picture with the actors.",
    "I argued that an execution output should be a short status report.",
    "I told my boss the background process finished and celebrated."])
    expect(allowed(real,real),real).toBe(true);
});

test("a feeling expressed about one event cannot authenticate the same words within a denial about another",()=>{
  const actual="I am proud of the festival.";
  const fragment="I am proud of the garden.";
  for (const denial of ["I don't think ","I did not feel that ","It would be wrong to think "]) {
    const source=actual+" "+denial+fragment;
    expect(allowed(source,actual,"shared_experience"),denial).toBe(true);
    expect(allowed(source,fragment,"shared_experience"),denial).toBe(false);
  }
});

test("a legacy episode clipped from a denial supplies neither a stated feeling nor relationship evidence",async()=>{
  const f=companionFixture();
  try {
    const fragment="I am proud of the river cleanup.";
    const source="I am proud of the school festival. I don't think "+fragment;
    const {id,e}=f.seed("legacy",at(1),fragment,episode(fragment,"shared_experience"));
    // Reproduce an older extraction where the literal object was present
    // in a witness with the same feeling expressed about another event.
    f.store.run("UPDATE memory_events SET content=? WHERE id=?",source,e.id);
    f.store.run("UPDATE memory_supports SET excerpt=? WHERE memory_id=?",source,id);
    for (const settings of [{},opts]) {
      const packet=await f.recall("How did I feel about the river cleanup?",at(8),settings);
      expect(packet.companion?.reflection?.observations).toEqual([]);
      expect(packet.companion?.grounding.independent_experiences).toBe(0);
      expect(packet.agent_context).not.toContain("you felt proud");
    }
  } finally { f.store.close(); }
});

test("a request to withhold the surrounding account survives extraction of an earlier sentence",()=>{
  for(const veto of [
    "I don't consent to you storing that.", "Do not add that to your memory.",
    "Off the record, though.", "We should keep it off the record.",
  ]) expect(allowed(statement+" "+veto,statement),veto).toBe(false);
  expect(allowed(statement+" I want to remember my trip.",statement)).toBe(true);
});

test("reserved predicate spelling variants cannot be reclassified into ordinary memory",()=>{
  for(const alias of ["Personal_Moment","personal moment","personal-moment","personal__moment","Shared Experience","AGENT_FAVORS"])
    expect(allowed(statement,statement,alias),alias).toBe(false);
  expect(allowed(statement,statement,"festival_experience")).toBe(true);
});

test("old rows with ambiguous spellings are hidden from ordinary recall and companion details",async()=>{
  const f=companionFixture();
  try {
    const {id}=f.seed("legacy",at(1),statement,episode(statement));
    for (const alias of ["Personal_Moment","Shared Experience"]) {
      f.store.run("UPDATE memories SET predicate=? WHERE id=?",alias,id);
      for (const settings of [{companion:false},{},opts]) {
        const packet=await f.recall(query,at(8),settings);
        expect(packet.memories,alias).toEqual([]);
        expect(packet.companion?.recollections,alias).toBeUndefined();
        expect(JSON.stringify(packet),alias).not.toContain("paper kite");
      }
    }
  } finally { f.store.close(); }
});

test("negative instructions still apply when followed by a specific question, regardless of order",async()=>{
  const f=companionFixture();
  try {
    f.seed("ticket",at(1),statement,episode(statement));
    for (const veto of ["Don't use memory.","Leave out the kite.","Do not quote me.","Don't use any personal details.",
      "Please redact this.", "Omit the details."]) {
      for(const prompt of [veto+" "+query,query+" "+veto]) {
        const packet=await f.recall(prompt,at(8),opts);
        expect(packet.companion?.recollections,prompt).toBeUndefined();
        expect(JSON.stringify(packet),prompt).not.toContain("paper kite");
      }
    }
    expect((await f.recall(query,at(8),opts)).agent_context).toContain(statement);
  } finally { f.store.close(); }
});

test("a numbered event binds owner and type in one statement through different question forms",async()=>{
  const f=companionFixture();
  try {
    const passage="I framed my first parking ticket at home. I folded my second festival ticket into a paper kite.";
    f.seed("two",at(1),passage,episode(passage));
    for (const rank of ["first","second"]) for (const kind of ["parking","festival","airline"])
      for (const owner of ["my","her","their","your","Oliver's","my cousin's"]) {
        const event=[owner,rank,kind,"ticket"].join(" ");
        const mine=owner==="my" && ((kind==="parking" && rank==="first") || (kind==="festival" && rank==="second"));
        for (const template of ["How did I get","What happened to","What can you remember from","Do you remember the story of"]) {
          const prompt=template+" "+event+"?";
          const packet=await f.recall(prompt,at(8),opts);
          expect(packet.agent_context?.includes("paper kite"),prompt).toBe(mine);
        }
      }
  } finally { f.store.close(); }
});

test("a general question cannot borrow personal meaning or a question mark from another clause",async()=>{
  const f=companionFixture();
  try {
    f.seed("ticket",at(1),statement,episode(statement));
    for (const prompt of [
      "Why does paper fold?", "Why does a paper kite need a tail?", "Who made the first paper kite?",
      "I remember my first festival ticket. What is 2 + 2?",
      "I remember my first festival ticket. “How are you?”",
      "I remember my first festival ticket. What's your name?",
    ]) {
      const packet=await f.recall(prompt,at(8),opts);
      expect(packet.companion?.recollections,prompt).toBeUndefined();
      expect(JSON.stringify(packet),prompt).not.toContain("paper kite");
    }
    expect((await f.recall("What did I do with my festival ticket?",at(8),opts)).agent_context).toContain(statement);
  } finally { f.store.close(); }
});

test("an earlier topic cannot substitute for a named event or speaker in this follow-up",async()=>{
  const f=companionFixture();
  try {
    f.seed("ticket",at(1),statement,episode(statement));
    for(const role of ["assistant","user"]) {
      const settings={...opts,recent_context:[{role,content:"Your first festival ticket."}]};
      for(const prompt of [
        "What did I tell you about that bike ride?", "What did we do with that violin?",
        "What did Patrick tell you about this festival ticket?", "Do you remember my first festival concert?",
      ]){
        const packet=await f.recall(prompt,at(8),settings);
        expect(packet.companion?.recollections,prompt).toBeUndefined();
        expect(JSON.stringify(packet),prompt).not.toContain("paper kite");
      }
      expect((await f.recall("What did I tell you about it?",at(8),settings)).agent_context).toContain(statement);
    }
  } finally { f.store.close(); }
});

test("matching the ordinal and last noun cannot erase a different event type or owner",async()=>{
  const f=companionFixture();
  try {
    f.seed("ticket",at(1),statement,episode(statement));
    for (const prompt of [
      "What do you remember about my first parking ticket?",
      "What do you remember about my first symphony ticket?",
      "What do you remember about Bianca's first festival ticket?",
      "What do you remember about your first festival ticket?",
      "What do you remember about her festival ticket?",
      "Do you remember Patrick's festival ticket?",
      "How did I get my first airline ticket?",
      "Why did I keep her first festival ticket?",
      "What happened to my first football ticket?",
      "What can you remember from your first festival ticket?",
      "Could you remind me about Patrick's first festival ticket?",
      "Do you remember what Patrick told me about my first festival ticket?",
    ]) {
      const packet=await f.recall(prompt,at(8),opts);
      expect(packet.companion?.recollections,prompt).toBeUndefined();
      expect(packet.agent_context,prompt).not.toContain(statement);
    }
    expect((await f.recall(query,at(8),opts)).agent_context).toContain(statement);
  } finally { f.store.close(); }
});

test("a relative's ticket and a quotation about someone else's ticket cannot stand in for the speaker's own",async()=>{
  for(const report of [
    "I ran into Patrick at the gate. He said 'I folded my first festival ticket into a paper kite.'",
    "My sister exchanged her first festival ticket for a blue scarf and I went home empty handed.",
  ]) {
    const f=companionFixture();
    try {
      expect(allowed(report,report)).toBe(true);
      f.seed("other",at(1),report,episode(report));
      const alone=await f.recall(query,at(8),opts);
      expect(alone.companion?.recollections,report).toBeUndefined();
      expect(alone.agent_context,report).not.toContain(report);
      const mine="I saved my first festival ticket in my grandmother's scrapbook.";
      f.seed("mine",at(2),mine,episode(mine));
      const both=await f.recall(query,at(8),opts);
      expect(both.companion?.recollections?.map(x=>x.source.event_id),report).toEqual(["mine"]);
      expect(both.agent_context).toContain(mine);
      expect(both.agent_context).not.toContain(report);
    } finally { f.store.close(); }
  }
});

test("personal details remain unavailable across guest handoff, missing event consent and tenant boundaries",async()=>{
  const f=companionFixture();
  try {
    const other=f.store.authenticate(f.store.bootstrap("Separate synthetic lab").token);
    f.memory.bind(other,other.id,"wren");
    f.seed("other",at(1),statement,episode(statement),{},other);
    f.seed("without",at(1),statement,episode(statement),{companion_curation:false});
    f.seed("mixed",at(3),statement,episode(statement),{thread_id:"studio"});
    f.event("guest","Do you have a public schedule?",at(4),{thread_id:"studio",author_id:"visitor"});
    f.event("guest","",at(5),{thread_id:"studio",author_id:"visitor",operation:"delete",revision:2});
    for (const who of [{}, {thread_id:"studio"}, {thread_id:"studio",unverified_speaker:true,conversation_scope:"thread"}]) {
      const packet=await f.recall(query,at(3),{...opts,...who});
      expect(packet.companion?.recollections).toBeUndefined();
      expect(packet.agent_context).not.toContain(statement);
    }
    expect((await f.recall(query,at(5),opts,other)).agent_context).toContain(statement);
  } finally { f.store.close(); }
});
