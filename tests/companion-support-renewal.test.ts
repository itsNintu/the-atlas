import {expect,test} from "bun:test";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const request={predicate:"support_preference"};
const shared={kind:"assertion" as const,subject:"Alex",predicate:"takes_back",
  object:"a prior request",scope:"business:alex"};
const omit={...offline,async curate(){return {decisions:[]}}};
const broad="When you explain things, use plain words.";
const narrow="When you explain engines, use plain words.";
const stop="I withdraw my request for when you explain engines.";
const engine="How does an engine work?",camera="How does a camera work?";

for(const mode of ["episode","shared","omitted"] as const) {
  async function cancel(f:ReturnType<typeof companionFixture>,text:string,time:number,id="stop") {
    if (mode==="omitted") {
      f.event(id,text,at(time));
      expect(await f.worker.runOnce()).toBe(true);
    } else f.seed(id,at(time),text,mode==="episode"?request:shared);
  }

  for(const prior of ["none","wide","both"] as const) {
    test("renewing a general request preserves a specific exception ("+mode+", prior scope "+prior+")",async()=>{
      const f=companionFixture(":memory:",omit);
      try {
        const read=async(q=engine,day=8,extra={})=>
          (await f.state(q,at(day),{...owner,...extra})).response.preference?.source.event_id;
        if(prior!=="none") f.seed("wide",at(1),broad,request);
        if(prior==="both") f.seed("narrow",at(2),narrow,request);
        await cancel(f,stop,3);
        f.seed("repeat",at(4),broad,request);
        expect(await read(engine,2)).toBe(prior==="both"?"narrow":prior==="wide"?"wide":undefined);
        expect(await read()).toBeUndefined();
        expect(await read(camera)).toBe("repeat");
        f.seed("same-time",at(3),narrow,request);
        expect(await read()).toBeUndefined();
        f.seed("renew",at(6),narrow,request);
        expect(await read()).toBe("renew");
        expect(await read(camera)).toBe("repeat");
        expect(await read(engine,5)).toBeUndefined();
        expect(await read(engine,8,{companion_details:false})).toBeUndefined();
        expect(await read(engine,8,{withhold_history:true})).toBeUndefined();
        expect(await read(engine,8,{reply_style:"task"})).toBeUndefined();
        f.remove("renew");
        f.remove("same-time");
        if(prior==="both") f.remove("narrow");
        f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
        f.memory.retain();
        expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
        expect(await read()).toBeUndefined();
        expect(await read(camera)).toBe("repeat");
        if(mode==="shared") {
          f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='business:alex' AND action='read'",f.actor.id);
          expect(await read()).toBe("repeat");
          f.store.run("INSERT INTO memory_grants VALUES (?,'business:alex','read')",f.actor.id);
          expect(await read()).toBeUndefined();
        }
        f.remove("stop");
        expect(await read()).toBe("repeat");
      } finally {f.store.close()}
    });
  }

  test("an exception stays specific to its response and subject ("+mode+")",async()=>{
    const f=companionFixture(":memory:",omit);
    try {
      const read=async(q=engine)=>(await f.state(q,at(9),owner)).response.preference?.source.event_id;
      await cancel(f,"I withdraw my request for plain language when you explain engines.",2);
      f.seed("short",at(3),"When you explain things, keep your answers short.",request);
      expect(await read()).toBe("short");
      f.seed("broad",at(4),"From now on, when you explain things, use plain words.",request);
      expect(await read()).toBeUndefined();
      expect(await read(camera)).toBe("broad");
      f.seed("renew",at(5),narrow,request);
      expect(await read()).toBe("renew");
      f.remove("renew");
      expect(await read()).toBeUndefined();
      f.event("stop","I withdraw my request for when you explain cameras.",at(6),{revision:2});
      expect(await f.worker.runOnce()).toBe(true);
      expect(await read()).toBe("broad");
      expect(await read(camera)).toBeUndefined();
    } finally {f.store.close()}
  });

  test("a full "+mode+" window leaves room for an explicit renewal of the same exception",async()=>{
    const f=companionFixture(":memory:",omit);
    try {
      const read=async()=>(await f.state(engine,at(45),owner)).response.preference?.source.event_id;
      await cancel(f,stop,1);
      for(let i=0;i<24;i++)
        await cancel(f,"I withdraw my request for when you explain "+String.fromCharCode(97+i)+"lenses.",2+i,"lens"+i);
      f.seed("wide",at(35),broad,request);
      expect(await read()).toBeUndefined();
      f.seed("specific",at(36),narrow,request);
      expect(await read()).toBe("specific");
      f.remove("specific");
      expect(await read()).toBeUndefined();
      f.remove("stop");
      expect(await read()).toBe("wide");
    } finally {f.store.close()}
  });
}
