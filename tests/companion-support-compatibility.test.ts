import {expect,test} from "bun:test";
import {hash} from "../src/store.ts";
import {parseSupport} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:200};
const direct={predicate:"support_preference"};
const shared={kind:"assertion" as const,subject:"Alex",predicate:"takes_back",
  object:"a prior request",scope:"business:alex"};
const omitted={...offline,async curate(){return {decisions:[]}}};

for (const privateSource of [false,true]) for(const [old,change,action,subject="a telescope"] of [
  [["explanation",""], "I withdraw my request for when I ask how a telescope works.",null],
  [["topic","how a telescope works"], "I withdraw my request for plain language when we talk about how a telescope works.","plain"],
  [["topic","how telescopes work"], "I withdraw my request for plain language when we discuss how telescopes work.","plain"],
  [["topic","how an hourglass works"], "I withdraw my request for plain language when we discuss how an hourglass works.","plain","an hourglass"],
  [["topic","how a university works"], "I withdraw my request for plain language when we discuss how a university works.","plain","a university"],
] as const) {
  test("a surviving "+(privateSource?"private":"shared")+" explanation withdrawal still matches "+old.join(" "),async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      f.seed("lesson",at(1),"Whenever I ask how "+subject+" works, use plain language.",direct);
      const read=async()=>(await f.state("How does "+subject+" work?",at(7),owner)).response.preference?.style;
      expect(await read()).toBe("plain");
      if (privateSource) {
        f.event("cancel",change,at(2));
        expect(await f.worker.runOnce()).toBe(true);
      } else f.seed("cancel",at(2),change,shared);
      const {id}=f.store.one("SELECT id FROM memory_events WHERE event_id='cancel'");
      const parts=[...(privateSource?["private"]:[]),id,JSON.stringify(old),...(action?[action]:[])];
      const key=hash(JSON.stringify(parts));
      f.store.run("UPDATE memory_preference_sources SET withdrawal_key=? WHERE event_pk=?",key,id);
      expect(f.store.one("SELECT withdrawal_key FROM memory_preference_sources WHERE event_pk=?",id).withdrawal_key).toBe(key);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE id=?",id).content).toBeNull();
      expect(await read()).toBeUndefined();
      f.remove("cancel");
      expect(await read()).toBe("plain");
    } finally {f.store.close()}
  });
}

for (const description of ["gentle replies","short replies"]) for (const explicit of [true,false]) {
  test("revoking "+description+" prevents the combined instruction "+(explicit?"with":"without")+" extraction",async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const query="I'm nervous.", change="I take back my request for "+description+" when I am nervous.";
      f.seed("original",at(1),"When I feel nervous, keep your replies brief and gentle.",direct);
      const read=async()=>(await f.state(query,at(8),owner)).response.preference?.style;
      expect(await read()).toBe("brief_gentle");
      expect(parseSupport(change)?.withdrawn).toBe(true);
      if(explicit) f.seed("cancel",at(2),change,direct);
      else {
        f.event("cancel",change,at(2));
        expect(await f.worker.runOnce()).toBe(true);
      }
      expect(await read()).toBeUndefined();
      f.remove("cancel");
      expect(await read()).toBe("brief_gentle");
    } finally {f.store.close()}
  });
}
