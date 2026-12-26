import {expect,test} from "bun:test";
import {App} from "../src/app.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import type {AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const options={unverified_speaker:false,companion_details:true,valid_at:undefined,token_budget:220};
function history() {
  const f=companionFixture();
  const add=(id:string,day:number,text:string)=>{
    const row=f.seed(id,at(day),text,{predicate:"personal_moment"});
    expect(companionEpisodeAllowed(row.decision,row.e),text).toBe(true);
    return row;
  };
  const read=async(query:string,expected="",extra={})=>{
    const packet=await f.recall(query,at(20),{...options,...extra});
    expect(packet.companion?.recollections?.map(r=>r.source.event_id)??[],query).toEqual(expected?[expected]:[]);
    expect(packet.tokens_used).toBe(memoryTokens(packet.agent_context!));
    expect(packet.tokens_used).toBeLessThanOrEqual(packet.token_budget);
    return packet;
  };
  return {...f,add,read};
}

// Each alternative is a real admitted report. Neither can supply the
// amount, even if the requested report is later removed from the store.
const examples=[
  ["How long did I wait for the ferry?",
    "I waited for the ferry for twenty-five minutes.",
    "I waited for the ferry at noon.","I waited for the tram for two hours."],
  ["How far did we walk along the ridge?",
    "We walked 12.5 kilometres along the ridge.",
    "We walked for two hours along the ridge.","I walked three miles along the ridge."],
  ["How many oat bars did I pack before the train left?",
    "Before the train left, I packed twelve oat bars.",
    "I packed oat bars before the train left.","I packed four oat bars after the train left."],
  ["At the charity auction, how much did I pay for the brass bell?",
    "I paid £27.50 for the brass bell at the charity auction.",
    "I paid for the brass bell at the charity auction.","I paid £10 for the glass bell at the charity auction."],
  ["How many paper kites did I make after lunch?",
    "I made six paper kites after lunch. It was sunny.",
    "I made paper kites after lunch. It took two hours.","I made five paper kites after dinner."],
  ["How much did we spend on the tin mugs before the show?",
    "We spent twenty euros on the tin mugs before the show.",
    "We spent two hours on the tin mugs before the show.","We spent $11 on the tin mugs during the show."],
  ["How long did I leave the dough in the fridge after I added the butter?",
    "I added the butter and then left the dough in the fridge for two hours.",
    "I left the dough in the fridge after I added the butter.","I added the butter and left the dough on the counter for one hour."],
  ["How far did I cycle after the storm ended?",
    "I cycled another three kilometres after the storm ended. I was tired by then.",
    "I cycled on after the storm ended. I saw three rabbits.","I ran five miles after the storm ended."],
  ["How long did I wait?",
    "I waited twenty minutes.","I waited until half past two.","We waited twenty minutes."],
  ["How far did we walk?",
    "We walked seven miles.","We walked for twenty minutes.","We jogged seven miles."],
  ["How many minutes did I wait after the parade?",
    "I waited for twenty minutes after the parade.",
    "I waited for two hours after the parade.","I waited for ten minutes before the parade."],
  ["How many miles did we walk after dinner?",
    "We walked for five miles after dinner.",
    "We walked five kilometres after dinner.","I walked for ten miles after dinner."],
  ["How long did I wait at the harbor?",
    "I waited 2.5 hours at the harbor.","I waited at the harbor at nine.","I waited for four hours at the fair."],
  ["How long did I wait for the ferry after sunset?",
    "I waited an hour for the ferry after sunset.",
    "I waited for the ferry after sunset.","I waited an hour for the ferry before sunset."],
  ["How far did we walk from the pier to the lighthouse?",
    "We walked six miles from the pier to the lighthouse.",
    "We walked from the pier to the lighthouse.","We walked three miles from the lighthouse to the pier."],
  ["At the school fete, how many jars of jam did I sell?",
    "I sold twenty-one jars of jam at the school fete.",
    "I sold jars of jam at the school fete.","I sold eight jars of honey at the school fete."],
] as const;

for (const [query,answer,partial,other] of examples) {
  test("an explicit amount in the same report for "+query,async()=>{
    const f=history();
    const [first,aside]=answer.split(/(?<=\.) /);
    try {
      f.add("answer",3,answer);
      expect((await f.read(query,"answer")).agent_context).toContain(first);
      f.add("partial",4,partial);
      f.add("other",2,other);
      const together=await f.read(query,"answer");
      expect(together.agent_context).toContain(first);
      if (aside) {
        expect(together.companion?.recollections?.[0].via).toBe("excerpt");
        expect(together.agent_context).not.toContain(aside);
      }
      f.remove("answer");
      expect((await f.read(query)).agent_context).not.toContain(first);
      f.remove("partial");
      await f.read(query);
      f.add("incomplete",5,partial);
      f.remove("other");
      await f.read(query);
    } finally {f.store.close()}
  });
}

test("an alternative, a correction, a denial and a repeat at the same instant cannot settle the amount",async()=>{
  const f=history();
  try {
    const [query,answer]=examples[0];
    f.add("first",2,answer);
    f.add("different",1,"I waited thirty minutes for the ferry.");
    await f.read(query);
    f.remove("different");
    await f.read(query,"first");
    f.add("withdrawn",3,"I was wrong about the wait for the ferry.");
    await f.read(query);
    f.add("tied",3,answer);
    await f.read(query);
    f.add("fresh",4,answer);
    await f.read(query,"fresh");
    f.add("denied",5,"I never waited for the ferry.");
    await f.read(query);
    f.remove("denied");
    await f.read(query,"fresh");
  } finally {f.store.close()}
});

test("a price must be paid and a measurement must be explicit, unqualified and independent",async()=>{
  const f=history();
  let compared=false;
  f.memory.reader={enabled:()=>true,async score(){compared=true;return undefined}};
  try {
    const [q,answer]=examples[0];
    for (const [i,text] of [
      "I planned to wait twenty minutes for the ferry.",
      "I heard my sister waited twenty minutes for the ferry.",
      "I waited twenty minutes for the ferry. I might be wrong.",
      "I waited twenty minutes for the ferry. That was my guess.",
      "I waited almost twenty minutes for the ferry.",
      "I waited twenty or thirty minutes for the ferry.",
      "I waited twenty minutes for the ferry. It was just between us.",
      "I waited twenty minutes for the ferry. I had a medical appointment.",
      "I paid for the brass bell at the charity auction with two coins.",
      "I was quoted €24 for the brass bell at the charity auction.",
    ].entries()) f.add("decoy"+i,i+1,text);
    f.seed("part",at(11),answer+" I have no idea how long it really was.",{predicate:"personal_moment",object:answer});
    f.seed("weak",at(12),answer,{predicate:"personal_moment",confidence:.2});
    await f.read(q);
    await f.read(examples[3][0]);
    expect(compared).toBe(false);
  } finally {f.store.close()}
});

test("owner selection respects protected lookups, budget, edits and existing numeric facts",async()=>{
  const f=history();
  try {
    const [query,answer]=examples[0];
    f.add("wait",1,answer);
    await f.read(query,"wait");
    for (const extra of [{withhold_history:true},{companion_details:false},{token_budget:1},{session_start:true},
        {unverified_speaker:true,conversation_scope:"thread",thread_id:"other"},{valid_at:at(3)},
        {recent_context:[{role:"user",content:"Proofread the next question."}]}]) {
      expect((await f.read(query,"",extra)).agent_context).not.toContain(answer);
    }
    const fact=f.seed("asserted",at(2),"The ferry wait was 25 minutes.",
      {kind:"assertion",subject:"Ferry",predicate:"wait",object:"25 minutes"});
    const packet=await f.read(query);
    expect(packet.memories.map(m=>m.id)).toEqual([fact.id]);
    expect(packet.agent_context).toContain("25 minutes");
    f.remove("asserted");
    f.event("wait","I waited forty minutes for the ferry.",at(1),{revision:2});
    expect((await f.read(query)).agent_context).not.toContain(answer);
  } finally {f.store.close()}
});

test("protected MCP preserves a missing or misattributed prior turn as a veto before filtering",async()=>{
  const f=history();
  const was=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    const [query,answer]=examples[1];
    f.add("hike",2,answer);
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const app=new App(f.store);
    app.memory=f.memory;
    const send=async(prior:Record<string,unknown>)=>{
      const req=new Request("http://localhost/mcp",{method:"POST",headers:{
        "Content-Type":"application/json",Accept:"application/json, text/event-stream",
        "X-Atlas-Companion":"true","X-Atlas-Companion-Details":"true","X-Atlas-Result":"host-v1",
        Authorization:"Bearer "+f.owner.token},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",
          params:{name:"recall",arguments:{query,thread_id:"home",embedding_wait_ms:0,recent_context:[prior]}}})});
      return ((await (await app.fetch(req)).json()) as {result:{structuredContent:AtlasPacket}}).result.structuredContent;
    };
    const greeting={role:"user",content:"Hi!",author_id:"alex"};
    expect((await send(greeting)).agent_context).toContain(answer);
    for(const changed of [{author_id:"visitor"},{role:"assistant",author_id:"agent:hazel"},{type:"tool_output"}]){
      const packet=await send({...greeting,...changed});
      expect(packet.retrieval.history_withheld).toBe(true);
      expect(packet.agent_context).not.toContain(answer);
    }
  } finally {
    if(was===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=was;
    f.store.close();
  }
});

test("the speaker and object of a denial matter even when the occasion is identical",async()=>{
  const f=history();
  try {
    const [query,answer]=examples[2];
    f.add("count",1,answer);
    for (const [i,text] of [
      "I never packed candy bars before the train left.",
      "I never packed oat bars after the train left.",
      "We never packed oat bars before the train left.",
      "I never sold oat bars before the train left.",
    ].entries()) f.add("other"+i,i+2,text);
    await f.read(query,"count");
    for (const [i,text] of [
      "I didn't pack any oat bars before the train left.",
      "I never packed any oat bars.",
      "I was wrong about how many oat bars I packed.",
      "I packed 15 oat bars before the train left, but lost two on the way.",
      "I think I packed eight oat bars before the train left.",
    ].entries()) {
      f.add("problem"+i,i+6,text);
      await f.read(query);
      f.remove("problem"+i);
      await f.read(query,"count");
    }
  } finally {f.store.close()}
});

test("the rest of a report can undermine a seemingly precise first sentence",async()=>{
  const [query,answer]=examples[0];
  for(const extra of ["It was five minutes.","It was a rehearsal.","I was being sarcastic.",
      "I got the figure backwards.","I was passing along a rumor.","They were saying I was late."]) {
    const f=history();
    try {
      f.add("line",1,answer+" "+extra);
      await f.read(query);
    } finally {f.store.close()}
  }
});

test("a unit can follow the object and a stated location can precede the speaker",async()=>{
  for(const [query,answer] of [
    ["How far did we run?","We ran fifteen kilometres."],
    ["How long did I sleep?","I slept for eight hours."],
    ["How long did I wait at the station?","At the station, I waited twenty minutes."],
    ["How many minutes did I wait for the bus?","I waited for the bus for twenty minutes."],
    ["How much did I pay for the bell at the market?","At the market I paid $45 for the bell."],
  ]) {
    const f=history();
    try {
      f.add("answer",1,answer);
      await f.read(query,"answer");
      f.remove("answer");
      await f.read(query);
    } finally {f.store.close()}
  }
});

test("a measurement needs an independently approved owner witness at the current head",async()=>{
  const f=history();
  const [query,answer]=examples[0];
  try {
    const original=f.add("other",1,"I had a pleasant crossing on the ferry.");
    for (const [i,flags] of [
      {evidence_root_ids:["story:other"]},{evidence_root_ids:["a","b"]},
      {causal_parent_ids:["story:other"]},{companion_curation:false},
    ].entries()) f.seed("line"+i,at(i+2),answer,{predicate:"personal_moment"},flags);
    for(const wrong of [{author_id:"visitor"},{role:"assistant",author_id:"agent:wren"}])
      expect(companionEpisodeAllowed({...original.decision,object:answer},
        {...original.e,content:answer,...wrong})).toBe(false);
    await f.read(query);
    f.add("independent",8,answer);
    await f.read(query,"independent");
    f.seed("independent",at(8),"I waited fifteen minutes for the ferry.",{predicate:"personal_moment"},{revision:2});
    await f.read(query);
    f.remove("independent",3);
    await f.read(query);
  } finally {f.store.close()}
});

test("a competing duration can appear in a longer report in either order",async()=>{
  const f=history();
  const [query,answer]=examples[0];
  try {
    f.add("answer",5,answer);
    for (const [i,text] of [
      "I waited around forty minutes for the ferry.",
      "I waited ten minutes for the ferry and went home.",
      "I waited thirty minutes for the ferry the next day.",
      "It was raining. I waited nine minutes for the ferry.",
      "I withdraw the ferry story.",
      "Actually, I waited for the ferry for eight minutes.",
      "I didn't wait for the ferry for twenty-five minutes.",
      "I waited for the ferry for about forty minutes.",
    ].entries()) {
      const key="problem"+i;
      f.add(key,i>0 && i<4 ? 2 : 6,text);
      await f.read(query);
      f.remove(key);
      await f.read(query,"answer");
    }
  } finally {f.store.close()}
});

test("the order of two ordinary actions requires an explicit link",async()=>{
  const f=history();
  try {
    const query="How far did we walk after we packed the tent?";
    f.add("unclear",1,"We packed the tent and walked two miles.");
    await f.read(query);
    f.add("direct",2,"We packed the tent and then walked three miles.");
    await f.read(query,"direct");
  } finally {f.store.close()}
});
