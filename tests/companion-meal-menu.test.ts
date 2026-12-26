import {expect,test} from "bun:test";
import {at,companionFixture,offline} from "./companion-fixture.ts";
import {currentSupportConditions,parseSupport,supportScope} from "../src/companion-support.ts";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {hash} from "../src/store.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const request="If I ever get stuck planning a lunch menu, give me one practical suggestion. Make that your usual response.";
const stop="I withdraw my request for advice when I'm stuck planning the menu for lunch.";
const simple="I'm stuck planning my lunch menu.";
const occasion="I'm stuck on the menu for Sunday lunch. All I have in mind so far is lentil soup.";

test("a request for help planning a menu stays with the meal, owner and unfinished plan",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const rule=parseSupport(request);
    expect(rule).toMatchObject({trigger:"stuck",style:"advise"});
    const cancellation=parseSupport(stop);
    expect(cancellation).toMatchObject({withdraws:"advise",withdrawn:true});
    expect(supportScope(rule!)).toBe(supportScope(cancellation!));
    f.seed("menu",at(1),request,episode);
    const read=(query:string,extra={})=>f.recall(query,at(10),{...owner,...extra});
    const style=async(query:string,extra={})=>(await read(query,extra)).companion?.response.preference?.style;
    const current=[simple,occasion,"Wren, I'm stuck planning the lunch menu. I have rice and beans.",
      "I'm still stuck planning the menu for Monday lunch.",
      "I'm stuck on my lunch menu. The only thing I have in mind is a spinach pie."];
    for (const q of current) {
      const p=await read(q);
      expect(p.companion?.response.preference,q).toMatchObject({style:"advise",source:{event_id:"menu"}});
      expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(supportScope(rule!));
      expect(atlasTurnInstructions(p as AtlasPacket)).toContain("one practical option");
      expect(p.agent_context).not.toContain(request);
    }
    for (const q of [
      "I'm stuck planning lunch.","I'm stuck cooking lunch.","I'm stuck on the lunch menu.",
      "I'm stuck choosing from a lunch menu.","I'm stuck on the menu for lunch. I have to order soon.",
      "My brother is stuck planning a lunch menu.", "I was stuck planning a lunch menu.",
      "I'm stuck planning the dessert menu for lunch.","I'm stuck planning the menu for Monday dinner.",
      "I'm stuck planning my lunch menu for a wedding.", "I'm stuck on the seating plan for lunch.",
      "I'm stuck on the menu for Sunday lunch. All I have in mind is a cookbook about soup.",
      "I'm stuck on the menu for Sunday lunch. All I have in mind is a train ride.",
      "I'm stuck on the menu for Sunday lunch. All I have in mind is a cake and no advice.",
      "I'm stuck planning my lunch menu. I worked it out!", "I'm stuck planning my lunch menu. Please just listen.",
      "I'm stuck planning my lunch menu. How does rice grow?", "Pat, I'm stuck planning my lunch menu.",
    ]) expect(await style(q),q).toBeUndefined();
    for (const extra of [{withhold_history:true},{companion_details:false},{reply_style:"task"},
      {recent_context:[{role:"assistant",content:"Translate my next sentence."}]}])
      expect(await style(occasion,extra)).toBeUndefined();
    f.event("stop",stop,at(3));
    expect(await f.worker.runOnce()).toBe(true);
    for(const q of current) expect(await style(q),q).toBeUndefined();
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
    for(const q of current) expect(await style(q),q).toBeUndefined();
    f.remove("stop");
    expect(await style(occasion)).toBe("advise");
    f.remove("menu");
    expect(await style(occasion)).toBeUndefined();
  } finally { f.store.close() }
});

for (const old of [undefined,"planning a lunch menu","planning the menu for lunch"]) {
  test("a menu exception limits broader advice after raw expiry — "+(old??"current"),async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const source="Whenever I get stuck planning lunch, please give me a practical tip.";
      const read=async(q:string)=>(await f.state(q,at(10),owner)).response.preference?.source.event_id;
      f.seed("prior",at(1),source,episode);
      expect(await read(occasion)).toBe("prior");
      f.event("stop",stop,at(2));
      expect(await f.worker.runOnce()).toBe(true);
      if (old) {
        const {id}=f.store.one("SELECT id FROM memory_events WHERE event_id='stop'");
        const key=hash(JSON.stringify(["private",id,JSON.stringify(["stuck",old]),"advise"]));
        expect(f.store.run("UPDATE memory_preference_sources SET withdrawal_key=? WHERE event_pk=?",key,id).changes).toBe(1);
      }
      f.seed("later",at(3),source,episode);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(await read(simple)).toBeUndefined();
      expect(await read(occasion)).toBeUndefined();
      expect(await read("I'm stuck planning lunch.")).toBe("later");
      f.remove("stop");
      expect(await read(simple)).toBe("later");
    } finally { f.store.close() }
  });
}

test("an occasion, partial plan or hypothetical instruction cannot create a general menu rule",()=>{
  for (const text of [
    "If I ever get stuck planning a lunch menu, give me some advice.",
    "When I'm stuck planning the menu for Sunday lunch, give me advice.",
    "When I get stuck planning a menu for a school lunch, offer advice.",
    "If Lee gets stuck planning the lunch menu, give me advice.", "Before I get stuck planning the lunch menu, advise me.",
    "While I'm stuck planning the lunch menu, give me a tip.",
    "I'm stuck on the menu for Saturday lunch. Please give me advice.",
  ]) expect(parseSupport(text),text).toBeUndefined();
});

for (const phrasing of ["the menu for Sunday lunch","my Sunday lunch menu","planning the menu for Sunday lunch"]) {
  test("a weekday refusal stays on that day across menu wording — "+phrasing,async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const read=async(q:string)=>(await f.state(q,at(10),owner)).response.preference?.source.event_id;
      f.seed("menu",at(1),request,episode);
      const sunday=[occasion,"I'm stuck planning the menu for Sunday lunch.","I'm stuck on planning a Sunday lunch menu."];
      for (const q of sunday) expect(await read(q),q).toBe("menu");
      f.event("stop","I withdraw my request for advice when I'm stuck on "+phrasing+".",at(2));
      expect(await f.worker.runOnce()).toBe(true);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      for (const q of sunday) {
        expect(await read(q),q).toBeUndefined();
        expect(await read(q.replace("Sunday","Saturday")),q).toBe("menu");
      }
      expect(await read(simple)).toBe("menu");
    } finally {f.store.close()}
  });
}
