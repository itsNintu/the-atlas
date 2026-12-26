import {expect,test} from "bun:test";
import {hash} from "../src/store.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const broad="When I'm stuck, please give me one practical step.";
const specific="Whenever I'm stuck on a riddle, suggest a practical tip.";
const different="When I'm stuck on a riddle, just listen.";
const withdraw="I take back my request for a practical step when I'm stuck on a riddle.";
const whole="I take back my request for when I'm stuck on a riddle.";
const namedOther="I take back my request for listening when I'm stuck on a riddle.";
const episode={predicate:"support_preference"};
const query="I'm stuck on a riddle.";
const owner={unverified_speaker:false,companion_details:true};
const shared={kind:"assertion" as const,subject:"Alex",predicate:"takes_back",
  object:"the prior instruction",scope:"business:alex"};

for(const route of ["explicit","omitted"] as const) for(const text of [withdraw,whole,namedOther]) {
  test(route+" withdrawal applies only in the stated circumstances for "+text,async()=>{
    const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
    try {
      const read=async(q=query,day=8)=>(await f.state(q,at(day),owner)).response.preference?.source.event_id;
      f.seed("general",at(1),broad,episode);
      f.seed("target",at(2),specific,episode);
      expect(await read()).toBe("target");
      if (route==="explicit") f.seed("change",at(3),text,episode);
      else {
        f.event("change",text,at(3));
        expect(await read()).toBe("target");
        expect(await f.worker.runOnce()).toBe(true);
      }
      const veto=text!==namedOther;
      expect(await read()).toBe(veto?undefined:"target");
      expect(await read(query,2)).toBe("target");
      expect(await read("I'm stuck on a crossword.")).toBe("general");
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(await read()).toBe(veto?undefined:"target");
      f.remove("target");
      expect(await read()).toBe(veto?undefined:"general");
      expect(await read("I'm stuck on a crossword.")).toBe("general");
      f.seed("renew",at(4),specific,episode);
      expect(await read()).toBe("renew");
      f.remove("renew");
      expect(await read()).toBe(veto?undefined:"general");
      f.remove("change");
      expect(await read()).toBe("general");
    } finally {f.store.close()}
  });
}

test("a narrower conflict cannot be decided by falling back to a general request",async()=>{
  const f=companionFixture();
  try {
    const read=async(q=query)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
    f.seed("general",at(1),broad,episode);
    f.seed("specific",at(2),specific,episode);
    f.seed("conflict",at(3),different,episode);
    expect(await read()).toBeUndefined();
    expect(await read("I'm stuck on a crossword.")).toBe("general");
    f.seed("resolution",at(4),"Going forward, when I'm stuck on a riddle, just listen.",episode);
    expect(await read()).toBe("resolution");
    f.remove("resolution");
    expect(await read()).toBeUndefined();
    f.remove("conflict");
    expect(await read()).toBe("specific");
  } finally {f.store.close()}
});

for(const route of ["shared","omitted"] as const) for (const [general,target,change,queries,other] of [
  [broad,specific,whole,["I'm still stuck on a riddle.","I am stuck on a riddle. It's pretty difficult.",
    "I'm stuck on a riddle now.","I'm stuck on riddles."],"I'm stuck on a crossword."],
  [broad,specific,withdraw,["I'm still stuck on a riddle.","I'm stuck on riddles.",
    "I am stuck on a riddle. It is tricky."],"I'm stuck on an equation."],
  ["Whenever I ask for feedback, be direct.","When you review my paintings, be direct.",
    "I withdraw my request about feedback on my paintings.",
    ["Could you review my painting?","What do you make of my paintings?"],"Can you review my photograph?"],
] as const) {
  test(route+" cancellation narrows broad requests after removing the specific source for "+change,async()=>{
    const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
    try {
      const read=async(q:string)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
      f.seed("general",at(1),general,episode);
      f.seed("target",at(2),target,episode);
      for(const q of queries) expect(await read(q),q).toBe("target");
      if(route==="shared") f.seed("cancelled",at(3),change,shared);
      else {
        f.event("cancelled",change,at(3));
        expect(await f.worker.runOnce()).toBe(true);
      }
      for(const stage of ["current","retained","removed"]) {
        if(stage==="retained") {
          f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
          f.memory.retain();
        }
        if(stage==="removed") f.remove("target");
        for(const q of queries) expect(await read(q),stage+" "+q).toBeUndefined();
        expect(await read(other),stage+" "+other).toBe("general");
      }
      if (route==="shared") {
        f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='business:alex' AND action='read'",f.actor.id);
        for (const q of queries) expect(await read(q),q).toBe("general");
      }
      f.remove("cancelled");
      for (const q of queries) expect(await read(q),q).toBe("general");
    } finally {f.store.close()}
  });
}

test("a retained plural refusal from an older worker still vetoes the same exercise",async()=>{
  const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
  try {
    const read=async(what:string)=>(await f.state("I need help with "+what+".",at(8),owner)).response.preference?.style;
    f.seed("target",at(1),"When I ask for help with riddles, give me a hint.",episode);
    const {job_id}=f.event("cancel", "I withdraw my request for when I ask for help with riddles.",at(2));
    expect(await f.worker.runOnce()).toBe(true);
    const {id}=f.store.one("SELECT id FROM memory_events WHERE job_id=?",job_id);
    const oldKey=hash(JSON.stringify(["private",id,JSON.stringify(["help","riddles"])]));
    f.store.run("UPDATE memory_preference_sources SET withdrawal_key=? WHERE event_pk=?",oldKey,id);
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(f.store.one("SELECT content FROM memory_events WHERE id=?",id).content).toBeNull();
    expect(await read("a riddle")).toBeUndefined();
    expect(await read("riddles")).toBeUndefined();
    f.remove("cancel");
    expect(await read("riddles")).toBe("hint");
    expect(await read("a riddle")).toBe("hint");
  } finally {f.store.close()}
});
