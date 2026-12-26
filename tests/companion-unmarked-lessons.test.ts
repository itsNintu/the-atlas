import {expect,test} from "bun:test";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const lesson="When you explain engines, use plain words.";
const engine="How does an engine work?", camera="How does a camera work?";
const whole="I withdraw my request for when you explain things.";
const named="I withdraw my request for plain language when you explain things.";

// A stored episode from an earlier worker has no separate withdrawal key.
// A current worker can retain just the key even if no claim was extracted.
type Route="episode"|"marker";
async function withdraw(f:ReturnType<typeof companionFixture>,route:Route,id:string,day:number,stop:string) {
  const away={thread_id:"away"};
  if (route==="episode") f.seed(id,at(day),stop,episode,away);
  else {
    f.event(id,stop,at(day),away);
    expect(await f.worker.runOnce()).toBeTrue();
  }
  expect(f.store.one(`SELECT count(*) n FROM memory_preference_sources p JOIN memory_events e ON e.id=p.event_pk
    WHERE e.event_id=? AND p.withdrawal_key IS NOT NULL`,id).n).toBe(route==="episode"?0:1);
}

for(const route of ["episode","marker"] as const) for(const stop of [whole,named]) {
  test(route+" applies a "+(stop===whole?"whole":"named")+" explanation withdrawal to each subject",async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const read=async(query:string,day=9,extra={})=>
        (await f.state(query,at(day),{...owner,...extra})).response.preference?.source.event_id;
      f.seed("engines",at(1),lesson,episode);
      f.seed("cameras",at(1),"When you explain cameras, keep it brief.",episode);
      f.seed("waves",at(2),"When we discuss waves, use everyday words.",episode);
      const report="I can't understand how a wave works.";
      expect(await read(report)).toBe("waves");
      expect(await read(camera)).toBe("cameras");
      await withdraw(f,route,"stop",3,stop);
      expect(await read(engine,2)).toBe("engines");
      expect(await read(engine,9,{conversation_scope:"thread"})).toBe("engines");
      expect(await read(engine)).toBeUndefined();
      expect(await read(camera)).toBe(stop===whole?undefined:"cameras");
      expect(await read(report)).toBeUndefined();
      expect(await read("I want to talk about waves.")).toBe("waves");
      f.seed("tie",at(3),lesson,episode);
      expect(await read(engine)).toBeUndefined();
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      expect(await read(engine)).toBeUndefined();
      f.seed("renew",at(5),lesson,episode);
      expect(await read(engine)).toBe("renew");
      expect(await read(report)).toBeUndefined();
      f.remove("renew");
      expect(await read(engine)).toBeUndefined();
      f.remove("stop");
      expect(await read(engine)).toBe("tie");
      expect(await read(report)).toBe("waves");
    } finally {f.store.close()}
  });
}

for (const route of ["episode","marker"] as const)
test(route+" keeps known explanation subjects and unresolved alternatives distinct",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const read=async(query=engine)=>(await f.state(query,at(9),owner)).response.preference?.source.event_id;
    f.seed("engines",at(1),lesson,episode);
    f.seed("cameras",at(1),"When you explain cameras, use plain words.",episode);
    await withdraw(f,route,"specific",2,"I withdraw my request for when I ask how an engine works.");
    expect(await read()).toBeUndefined();
    expect(await read(camera)).toBe("cameras");
    f.remove("specific");
    f.seed("conflict",at(3),"When you explain engines, keep it brief.",episode);
    await withdraw(f,route,"plain",4,named);
    expect(await read()).toBeUndefined();
    expect(await read(camera)).toBeUndefined();
    await withdraw(f,route,"all",5,whole);
    f.seed("new",at(6),lesson,episode);
    expect(await read()).toBe("new");
    f.remove("all");
    expect(await read()).toBeUndefined();
  } finally {f.store.close()}
});
