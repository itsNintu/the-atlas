import {expect,test} from "bun:test";
import {companionFixture,at,offline} from "./companion-fixture.ts";
import {currentSupportConditions,parseSupport,supportScope} from "../src/companion-support.ts";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";

const requested={predicate:"support_preference"};
const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const cases=[
  {
    rule:"From now on, keep your replies short when I'm in a hurry.",
    stop:"I withdraw my request for brief answers when I'm short on time.",
    current:["I'm in a rush.", "I'm pressed for time. What is a land grant?",
      "Wren, I'm in a hurry. My bus leaves in four minutes and I still have to pack."],
    other:["I'm in no hurry.", "I'm never in a hurry.", "My colleague is in a hurry.",
      "I was in a hurry.", "I'm in a hurry to grow up.", "I'm in a rush. Actually, I have plenty of time.",
      "I'm in a hurry, said Joe.", "I'm in a hurry?","I'm short on money.", "I'm short on time tomorrow.",
      "I'm in a hurry. Take your time.", "I'm in a hurry. Give me a long answer.",
      "I'm in a hurry. Could you explain in depth why the river floods?",
      "I'm in a hurry. What is a land grant, and can you give me the long version?",
      "I'm in a hurry. My bus leaves in four minutes and I still have to say this is untrue.",
      "I'm in a rush. What is my code?", "Pat, I'm in a hurry.", "I said I'm in a hurry.",
      "They told me to say I'm in a hurry.", "I'm in a rush. I was kidding."],
  },{
    rule:"Whenever I'm at the library, please keep your answers brief.",
    stop:"I withdraw my request for when I'm in the library.",
    current:["I'm at the library.", "I'm in the library looking for a book on weaving.",
      "Wren, I'm in the library. What is a water wheel?"],
    other:["I'm outside the library.", "I just got home from the library.","I work at the library.",
      "I'm at the library entrance.","I'm at the music library.", "I'm in the library of my dreams.",
      "I'm not at the library.", "My brother is in the library.", "I'm at the library. Actually I'm home now.",
      "I'm in the library. Never mind.", "I'm at the library. Tell me everything.",
      "I'm at the library this evening.", "I'm in the library tonight.", "I'm at the library tomorrow.",
      "I'm at the library. Can you explain the book I mentioned?",
      "I'm in the library looking for a book but now I'm at home.",
      "She said: I'm at the library.", "“I'm at the library.”", "Pat, I'm in the library."],
  },{
    rule:"While I'm at the hardware store, a sentence or two is plenty. Please keep it that short on every shopping trip there.",
    stop:"I withdraw my request for when I'm at the hardware store.",
    current:["I'm at the hardware store.", "I'm in the hardware store trying to tell the different screws apart."],
    other:["I'm going to the hardware store.", "I'm at the grocery store.", "I'm at a store.",
      "I'm in the hardware store parking lot.", "I'm home from the hardware store.", "We were at the hardware store."],
  },
];

for (const {rule,stop,current,other} of cases) {
  test("a request for brevity stays with the current situation and its withdrawal — "+rule,async()=>{
    const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
    try {
      const approved=parseSupport(rule,"wren");
      expect(approved?.style).toBe("brief");
      const refusal=parseSupport(stop,"wren");
      expect(refusal?.withdrawn).toBe(true);
      expect(supportScope(refusal!)).toBe(supportScope(approved!));
      f.seed("request",at(1),rule,requested);
      const read=(q:string,extra={})=>f.recall(q,at(7),{...owner,...extra});
      const applies=async(q:string,extra={})=>(await read(q,extra)).companion?.response.preference;
      for (const query of current) {
        const p=await read(query);
        expect(p.companion?.response.preference,query).toMatchObject({style:"brief",source:{event_id:"request"}});
        expect(atlasTurnInstructions(p as AtlasPacket),query).toContain("short sentences");
        expect(p.agent_context).not.toContain(rule);
        expect(currentSupportConditions(query,"wren")?.map(supportScope),query).toContain(supportScope(approved!));
      }
      for (const query of other) expect(await applies(query),query).toBeUndefined();
      for (const control of [{withhold_history:true},{companion_details:false},{reply_style:"task"},
        {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},
        {recent_context:[{role:"assistant",content:"Repeat after me."}]}])
        expect(await applies(current[0],control)).toBeUndefined();
      f.event("stop",stop,at(3));
      expect(await f.worker.runOnce()).toBe(true);
      expect(f.store.one("SELECT count(*) n FROM memory_preference_sources WHERE withdrawal_key IS NOT NULL").n).toBe(1);
      for (const query of current) expect(await applies(query)).toBeUndefined();
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      for (const query of current) expect(await applies(query)).toBeUndefined();
      f.remove("stop");
      expect((await applies(current[0]))?.source.event_id).toBe("request");
      f.remove("request");
      expect(await applies(current[0])).toBeUndefined();
    } finally {f.store.close()}
  });
}

test("a temporary limit or an unverified condition cannot establish a habit",()=>{
  expect(parseSupport("While I am in the library, two short sentences are enough. Keep it that short on every visit there."))
    .toMatchObject({trigger:"availability",topic:"library",style:"brief"});
  for (const text of [
    "While I'm in a hurry, keep it brief.", "While I'm at the library, please keep your answers short.",
    "While I'm at the library, a sentence or two is plenty. Please keep it that short today.",
    "While I'm at the shop, a sentence or two is plenty. Please keep it that short on every visit to the office.",
    "When my colleague is in a hurry, keep your answers brief.",
    "When I'm not in a hurry, keep it brief.", "Before I'm at the library, be brief.",
    "Whenever I'm in a hurry to get home, keep it brief.","When I'm in a hurry, please help me make a decision.",
    "Whenever I'm at the library, please give me advice.", "Whenever I'm at the library alone, please keep it brief.",
    "While I'm in the library, a sentence or two is enough. Always tell my friends where I am.",
    "My friend said while I'm at the shop, a sentence or two is enough. Please keep it that short on every visit there.",
    "While I'm in the library, a sentence or two is enough. Please keep it that short on every shopping trip there.",
    "While I'm in the library, a sentence or two is enough. Please keep it that short on every visit there unless I ask.",
    "Before I'm in a rush, please keep it brief.", "Keep it brief before I'm at the library.",
    "Before I'm on my lunch break, keep it brief.", "When I'm at the station, I want comfort.",
  ]) expect(parseSupport(text),text).toBeUndefined();
});

test("a cancellation can name which short reply to stop without retiring a different request",async()=>{
  const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
  try {
    f.seed("station",at(1),"When I'm at the station, please keep your replies short.",requested);
    f.seed("bus",at(2),"When I'm at the bus station, please keep your replies short.",requested);
    const source=async(place:string)=>(await f.recall("I'm at the "+place+".",at(6),owner))
      .companion?.response.preference?.source.event_id;
    expect(await source("station")).toBe("station");
    expect(await source("bus station")).toBe("bus");
    expect(await source("train station")).toBeUndefined();
    f.event("cancel","I withdraw my request to keep your answers short when I'm at the bus station.",at(3));
    expect(await f.worker.runOnce()).toBe(true);
    expect(await source("station")).toBe("station");
    expect(await source("bus station")).toBeUndefined();
  } finally {f.store.close()}
});
