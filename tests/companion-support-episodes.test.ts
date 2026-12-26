import {expect,test} from "bun:test";
import {companionEpisodeAllowed,privateExcerpt} from "../src/companion-contract.ts";
import {parseSupport} from "../src/companion-support.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true};
const request="When I’m nervous, please listen first.";
const withdrawal="I withdraw my request for when I'm nervous.";
const question="Do you remember when I was nervous?";
const mood="I’m nervous and excited about tomorrow's piano recital.";
const story="I folded my first festival ticket into a tiny kite and hung it inside the kitchen window.";

test("thanking someone for a response alone does not establish a standing request",()=>{
  for (const content of ["I appreciate you listening to me.","I appreciate you hearing me out.",
    "I appreciate your honesty.","I appreciate you celebrating with me."]) {
    const event={agent_id:"wren",role:"user",author_id:"alex",content};
    const decision={kind:"episode" as const,scope:"agent:wren",subject:"Speaker",object:content,object_entity:false};
    expect(companionEpisodeAllowed({...decision,predicate:"support_preference"},event),content).toBe(false);
    expect(companionEpisodeAllowed({...decision,predicate:"shared_experience"},event),content).toBe(true);
  }
  expect(parseSupport("I appreciate you listening to me when I vent.")?.style).toBe("listen");
  expect(parseSupport("I always appreciate your honesty.")?.style).toBe("candid");
  expect(parseSupport("I generally appreciate you hearing me out.")?.style).toBe("listen");
  expect(parseSupport("I appreciate practical advice.")?.style).toBe("advise");
});

test("a standing request and its withdrawal cannot supply a personal episode",()=>{
  const check=(content:string,object=content,predicate="personal_moment")=>{
    const decision={kind:"episode" as const,scope:"agent:wren",subject:"Speaker",predicate,object,object_entity:false};
    const event={agent_id:"wren",role:"user",author_id:"alex",content};
    const allowed=companionEpisodeAllowed(decision,event);
    expect(privateExcerpt(decision,event)).toBe(allowed?content:null);
    return allowed;
  };
  for (const line of [request,withdrawal,"Please be honest whenever I share my illustrations with you.",
    "I changed my mind. Whenever I am nervous, please ask before giving advice."]) {
    expect(check(line,line,"support_preference"),line).toBe(true);
    expect(check(line),line).toBe(false);
    expect(check(story+" "+line),line).toBe(false);
    expect(check(story+" "+line,line),line).toBe(false);
    expect(check(story+" "+line,story),line).toBe(true);
    const combined=mood+" "+line;
    expect(check(combined,combined,"shared_experience"),line).toBe(false);
    expect(check(combined,mood,"shared_experience"),line).toBe(true);
  }
  const partial="I withdraw that request.";
  const source=partial+" I’m still figuring out what feedback I like on my illustrations.";
  expect(check(source,source,"support_preference")).toBe(true);
  expect(check(source,partial)).toBe(false);
  expect(check(story+" "+source)).toBe(false);
  expect(check("I found a handwritten note on my doorstep. It read “Hello. "+request+" Thanks.”")).toBe(true);
  expect(check("I asked you to help when I was nervous before my violin performance.")).toBe(true);
  expect(check("When I was nervous about my recital, I took a walk around the block.")).toBe(true);
  expect(check(mood+" "+story,mood+" "+story,"shared_experience")).toBe(true);
});

for (const [line,cancel,ask] of [
  [request,withdrawal,question],
  ["When I’m stuck on a riddle, please give me one small step.","I withdraw my preference for when I’m stuck on a riddle.",
    "What did you do when I was stuck on a riddle?"],
]) test("a second predicate cannot bring back the instruction for "+ask,async()=>{
  // Authored proposals exercise the actual worker. Only the approved
  // preference survives, even when proposed beside a personal account.
  const f=companionFixture(":memory:",{
    async embed(){return {model:"disabled",vectors:[]};},
    async curate({event}){
      const predicates=event.event_id==="request"?["support_preference","personal_moment"]:[];
      return {decisions:predicates.map(predicate=>({kind:"episode" as const,scope:"agent:wren",subject:"speaker",
        predicate,object:event.content,object_entity:false,valid_from:event.occurred_at,valid_to:null,
        confidence:.9,importance:.7,evidence_event_ids:[event.event_id]}))};
    },
  });
  try {
    for (const [id,content,day] of [["request",line,1],["cancel",cancel,3]] as const) {
      const receipt=f.event(id,content,at(day));
      expect(await f.worker.runOnce()).toBe(true);
      expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",receipt.job_id).status).toBe("succeeded");
      const p=await f.recall(ask,at(8),owner);
      expect(p.companion?.recollections).toBeUndefined();
      expect(p.agent_context).not.toContain(line);
      expect(p.memories).toEqual([]);
      expect(f.store.all("SELECT predicate FROM memories")).toEqual([{predicate:"support_preference"}]);
    }
    expect(f.store.one("SELECT count(*) n FROM memory_preference_sources WHERE withdrawal_key IS NOT NULL").n).toBe(1);
  } finally {f.store.close();}
});

test("old personal episodes are rechecked against the retained witness after raw expiry",async()=>{
  for (const line of [request,withdrawal]) {
    const f=companionFixture();
    try {
      const {e,id}=f.seed("old",at(1),line,{predicate:"personal_moment"});
      // Recreate a previously accepted verbatim excerpt without relying
      // on the new admission check to write it.
      f.store.run("UPDATE memory_supports SET excerpt=? WHERE memory_id=? AND event_pk=?",line,id,e.id);
      for (const expired of [false,true]) {
        if (expired) {
          f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
          f.memory.retain();
          expect(f.store.one("SELECT content FROM memory_events WHERE id=?",e.id).content).toBeNull();
        }
        expect(f.store.one("SELECT excerpt FROM memory_supports WHERE memory_id=?",id).excerpt).toBe(line);
        const p=await f.recall(question,at(8),owner);
        expect(p.companion?.recollections).toBeUndefined();
        expect(p.agent_context).not.toContain(line);
        expect(p.memories).toEqual([]);
      }
    } finally {f.store.close();}
  }
});
