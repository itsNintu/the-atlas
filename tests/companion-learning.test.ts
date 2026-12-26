import {expect,test} from "bun:test";
import {assistant,at,companionFixture} from "./companion-fixture.ts";
import {memoryTokens} from "../src/memory.ts";

const why="I'm thinking of quitting my sailing lessons. What got me started?";
const trip="When I started lessons I had a journey in mind. Did I ever make it, and what did we bring back?";
const plan="My cousin Mira has been taking the ferry to her island. I'm learning to sail so I can take her there.";
const result="I finally sailed Cousin Mira to the island. We came back with three baskets of pears.";

function history() {
  const f=companionFixture();
  const add=(id:string,day:number,text:string,options={})=>
    f.seed(id,at(day),text,{predicate:"personal_moment"},options);
  const ask=async(query:string,expected:string[]=[],extra={})=>{
    const packet=await f.recall(query,at(20),{valid_at:undefined,unverified_speaker:false,
      companion_details:true,token_budget:220,...extra});
    expect(packet.companion?.recollections?.map(r=>r.source.event_id)??[],query+" "+JSON.stringify(extra)).toEqual(expected);
    expect(packet.tokens_used).toBe(memoryTokens(packet.agent_context??""));
    return packet;
  };
  return {...f,add,ask};
}

test("a reason to learn is distinct from a reason for the lesson time or a different skill",async()=>{
  const f=history();
  try {
    f.add("schedule",1,"I take my sailing lessons on Sundays so I can get to work on time.");
    f.add("different",2,"I started sewing lessons because I wanted to make my own coats.");
    await f.ask(why);
    await f.ask("Why did I start sewing lessons?",["different"]);
    f.add("plan",3,plan);
    for (const query of [why,"Why did I start taking sailing lessons?","Why did I start learning to sail?"]) {
      const packet=await f.ask(query,["plan"]);
      expect(packet.agent_context).toContain(plan);
      expect(packet.companion?.recollections?.[0].via).toBe("event");
    }
    f.add("other",4,"I started learning to sail so I could join my local club.");
    await f.ask(why);
    f.remove("other");
    await f.ask(why,["plan"]);
    f.remove("plan");
    await f.ask(why);
  } finally { f.store.close(); }
});

test("an earlier purpose and a completed journey require independent reports in order",async()=>{
  const f=history();
  try {
    f.add("lesson",1,"I lost my balance during a lesson. I felt so embarrassed.");
    f.add("back",2,"We came back with flowers from the park.");
    await f.ask(trip);
    f.add("plan",4,plan);
    await f.ask(trip);
    for(const day of [3,4]) {
      f.add("before"+day,day,result);
      await f.ask(trip);
      f.remove("before"+day);
    }
    f.add("done",5,result);
    const packet=await f.ask(trip,["plan","done"]);
    expect(packet.companion?.recollections?.map(r=>r.via)).toEqual(["association","association"]);
    expect(packet.agent_context).toContain(plan);
    expect(packet.agent_context).toContain(result);
    expect(packet.agent_context).toContain("possibility");
    f.remove("done");
    await f.ask(trip);
    f.add("another",6,result);
    await f.ask(trip,["plan","another"]);
    f.remove("plan");
    await f.ask(trip);
  } finally { f.store.close(); }
});

test("the owner, action, named passenger, destination and return detail must agree",async()=>{
  const f=history();
  try {
    f.add("plan",1,"I'm learning to sail so I can sail my sister Orla to the lighthouse.");
    for(const [i,text] of [
      "Kira sailed Sister Orla to the lighthouse.",
      "I might have sailed Sister Orla to the lighthouse.",
      "I drove Sister Orla to the lighthouse.",
      "I sailed Sister Orla to the lighthouse museum.",
      "I sailed Sister Zoe to the lighthouse.",
      "I sailed Aunt Orla to the lighthouse.",
      "I sailed Sister Orla to the lighthouse. I made that up.",
      "I sailed Sister Orla to the lighthouse. We came back with her medication.",
      "I sailed Sister Orla to the lighthouse. We thought we came back with pears.",
      "I sailed Sister Orla to the lighthouse. My neighbors came back with pears.",
      "I sailed Sister Orla to the lighthouse. We came back with pears and visited a friend.",
      "I sailed Sister Orla to the lighthouse.",
    ].entries()) {
      f.add("other"+i,3,text);
      await f.ask(trip);
      f.remove("other"+i);
    }
    f.add("done",5,"I sailed my sister Orla to the lighthouse. We brought three postcards home.");
    await f.ask(trip,["plan","done"]);
    await f.ask("I began sailing classes with an outing in mind. Did I actually go?",["plan","done"]);
    f.add("denied",6,"I never sailed Orla to the lighthouse.");
    await f.ask(trip);
    f.remove("denied");
    f.add("second",7,"I sailed my sister Orla to the lighthouse. We came back with shells.");
    await f.ask(trip);
  } finally { f.store.close(); }
});

test("both sides need complete owner evidence and a private current request",async()=>{
  const f=history();
  try {
    f.add("plan",1,plan);
    f.add("done",2,result);
    await f.ask(trip,["plan","done"]);
    for (const extra of [{withhold_history:true},{conversation_scope:"thread"},{companion_details:false},
      {session_start:true},{valid_at:at(18)},{reply_style:"task"},{token_budget:0},
      {unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"},
      {recent_context:[{role:"user",content:"Translate the next message."}]}])
      expect(JSON.stringify(await f.ask(trip,[],extra))).not.toContain("Mira");
    for (const lead of ["Translate this. ","I'm screen sharing. ","Keep my family out. "])
      await f.ask(lead+trip);
    f.event("done","I decided to stay home.",at(3),{revision:2});
    await f.ask(trip);
  } finally { f.store.close(); }
  for (const options of [assistant,{metadata:{atlas_partial_statement:true}},{thread_id:"visitor",author_id:"guest"}]) {
    const f=history();
    try {
      f.add("plan",1,plan,options);
      f.add("done",2,result);
      await f.ask(why);
      await f.ask(trip);
    } finally { f.store.close(); }
  }
});

test("ambiguous passengers, retractions and private asides do not establish a purpose or result",async()=>{
  const f=history();
  try {
    f.add("done",9,result);
    for (const [i,text] of [
      "My cousin Mira has been taking Ben to her island. I'm learning to sail so I can take her there.",
      "My cousin Mira has been taking her sister to her island. I'm learning to sail so I can take her there.",
      "My cousin Mira has been taking the ferry to his island. I'm learning to sail so I can take her there.",
      "My cousin Mira has been taking the ferry to her island. I'm learning to sail because I take her there.",
      "I'm learning to sail so I can sail my cousin Mira to the island. My cousin is sick.",
      "I'm learning to sail so I can get to work. I was wrong about that.",
      "I'm learning to sail because my cousin confided in me about her illness.",
      "I'm learning to sail so I can sail my cousin Mira to the island and tell you a secret.",
    ].entries()) {
      f.add("bad"+i,4,text);
      await f.ask(why);
      await f.ask(trip);
      f.remove("bad"+i);
    }
    f.add("plan",4,plan);
    f.add("alternative",6,"I started learning to sail so I could join our club. Everyone there is friendly.");
    await f.ask(why);
    await f.ask(trip);
    f.remove("alternative");
    f.add("denied",10,"I was wrong about why I learned to sail.");
    await f.ask(why);
    await f.ask(trip);
    f.remove("denied");
    await f.ask(trip,["plan","done"]);
    f.add("correction",11,"I was mistaken about the journey.");
    await f.ask(trip);
  } finally { f.store.close(); }
});

test("an unqualified journey cannot select a goal from different lessons or a truncated search",async()=>{
  const f=history();
  try {
    f.add("plan",1,plan);
    f.add("second",2,"I'm learning to sew so I can make my nephew a coat.");
    f.add("done",5,result);
    await f.ask(trip);
    const specific="When I started sailing lessons I had a trip in mind. Did I ever make it?";
    const full=await f.ask(specific,["plan","done"]);
    for (const token_budget of [0,full.tokens_used-1]) {
      const packet=await f.recall(specific,at(20),{valid_at:undefined,unverified_speaker:false,companion_details:true,token_budget});
      expect(packet.agent_context).not.toContain(result);
      expect(packet.tokens_used).toBeLessThanOrEqual(token_budget);
    }
    for (let i=0;i<25;i++) f.add("extra"+i,6,"I met Mira by the gate at marker "+i+".");
    await f.ask(specific);
    await f.ask(why,["plan"]);
    for (let i=0;i<25;i++) f.add("busy"+i,7,"I took lessons in studio "+i+".");
    await f.ask(why);
  } finally { f.store.close(); }
});
