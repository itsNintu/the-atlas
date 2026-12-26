import {expect,test} from "bun:test";
import type {MemoryInference} from "../src/inference.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true};
const request="When I’m nervous, please listen first.";
const withdrawal="I withdraw my request for when I’m nervous.";
const report="How do I usually want you to respond when I’m nervous?";
const prior={predicate:"support_preference"};
type Fixture=ReturnType<typeof companionFixture>;
type Form="episode"|"assertion"|"shared";

// Give repeated statements the same valid_from so the worker can reuse the
// same memory. Each distinct utterance still has its own completion time.
function authored(form:Form):MemoryInference {
  return {
    async embed(){return {model:"disabled",vectors:[]};},
    async curate({event}){
      const episode=form==="episode";
      return {decisions:[{kind:episode?"episode":"assertion",subject:episode?"speaker":"Alex",
        scope:form==="shared"?"business:alex":"agent:wren",
        predicate:episode?"support_preference":event.content===request?"requests":"takes_back",
        object:form==="shared"?"that support request":event.content,object_entity:false,
        valid_from:at(1),valid_to:null,confidence:.9,importance:.7,evidence_event_ids:[event.event_id]}]};
    },
  };
}

function capture(f:Fixture,form:Form,key:string,day:number,options={}) {
  const receipt=f.event(key,withdrawal,at(day),options);
  // As in companionFixture.seed, model a historical published assertion
  // explicitly. A new companion capture always starts private.
  if (form==="shared") f.store.run(`UPDATE memory_event_controls SET visibility='shared'
    WHERE event_pk=(SELECT event_pk FROM memory_jobs WHERE id=?)`,receipt.job_id);
  return receipt.job_id!;
}

async function processClaim(f:Fixture,job:string) {
  expect(await f.worker.runOnce()).toBe(true);
  const row=f.store.one(`SELECT j.status,s.memory_id FROM memory_jobs j
    LEFT JOIN memory_supports s ON s.event_pk=j.event_pk WHERE j.id=?`,job);
  expect(row.status).toBe("succeeded");
  expect(row.memory_id).toBeString();
  return row.memory_id;
}

async function check(f:Fixture,active:boolean,recorded_at?:string) {
  const opts={...owner,recorded_at};
  const response=await f.recall("I'm nervous.",at(8),opts);
  const history=await f.recall(report,at(8),opts);
  expect(response.companion?.response.preference?.style).toBe(active?"listen":undefined);
  expect(history.companion?.recollections?.[0]?.source.event_id).toBe(active?"listen":undefined);
  if (!active) expect(history.agent_context).toBe("");
  return history.recorded_at;
}

for (const form of ["episode","assertion","shared"] as const) {
  test("a repeated "+form+" withdrawal requires a completed job on that source at the cutoff",async()=>{
    const f=companionFixture(":memory:",authored(form));
    try {
      const first=await processClaim(f,capture(f,form,"early",1));
      f.seed("listen",at(2),request,prior);
      const job=capture(f,form,"repeat",3);
      const pending=await check(f,true);
      await Bun.sleep(3);
      expect(await processClaim(f,job)).toBe(first);
      const completed=await check(f,false);
      await check(f,true,pending);
      const retry=f.memory.reprocess(f.actor,"wren",job,1,"review");
      await check(f,false,completed);
      await check(f,true,pending);
      expect(await processClaim(f,retry.job_id)).toBe(first);
      await check(f,false,completed);
      await check(f,true,pending);
      f.remove("repeat");
      await check(f,true);
    } finally {f.store.close();}
  });

  for (const [name,options] of [
    ["a borrowed root",{evidence_root_ids:["story:other"]}],
    ["multiple roots",{evidence_root_ids:["one","two"]}],
    ["a causal parent",{causal_parent_ids:["story:other"]}],
  ] as const) {
    test("a stored "+form+" claim cannot turn "+name+" into an original withdrawal",async()=>{
      const f=companionFixture(":memory:",authored(form));
      try {
        f.seed("listen",at(1),request,prior);
        f.seed("other",at(2),"I painted a little brass bird on my gate.",{predicate:"personal_moment"});
        await processClaim(f,capture(f,form,"borrowed",3,options));
        await check(f,true);
        await processClaim(f,capture(f,form,"direct",4));
        await check(f,false);
        f.remove("direct");
        await check(f,true);
      } finally {f.store.close();}
    });
  }
}

for (const form of ["episode","assertion"] as const) {
  test("a "+form+" request needs its own original statement even with a strong claim",async()=>{
    const f=companionFixture(":memory:",authored(form));
    try {
      f.seed("other",at(1),"I took my old tripod to the station and set it up by the clock.",{predicate:"personal_moment"});
      for (const [key,options] of [
        ["borrowed",{evidence_root_ids:["story:other"]}],
        ["mixed",{evidence_root_ids:["a","b"]}],
        ["reply",{causal_parent_ids:["story:other"]}],
      ] as const) {
        await processClaim(f,f.event(key,request,at(2),options).job_id!);
        await check(f,false);
      }
      await processClaim(f,f.event("direct",request,at(3)).job_id!);
      expect((await f.state("I'm nervous.",at(8),owner)).response.preference?.source.event_id).toBe("direct");
      f.remove("direct");
      await check(f,false);
    } finally {f.store.close();}
  });

  test("a repeated "+form+" request cannot restore a withdrawn style before its own completion",async()=>{
    const f=companionFixture(":memory:",authored(form));
    try {
      const first=await processClaim(f,f.event("initial",request,at(1)).job_id!);
      f.seed("cancel",at(2),withdrawal,prior);
      const job=f.event("renewal",request,at(3)).job_id!;
      const pending=await check(f,false);
      await Bun.sleep(3);
      expect(await processClaim(f,job)).toBe(first);
      const current=await f.state("I'm nervous.",at(8),owner);
      expect(current.response.preference?.source.event_id).toBe("renewal");
      const history=await f.state(report,at(8),owner);
      expect(history.recollections?.[0]?.source.event_id).toBe(form==="episode"?"renewal":undefined);
      await check(f,false,pending);
      f.remove("renewal");
      await check(f,false);
    } finally {f.store.close();}
  });
}

for (const outcome of ["omitted","weak"]) {
  test("a withdrawal still blocks inferred advice pacing after removing the original request ("+outcome+" claim)",async()=>{
    const f=companionFixture(":memory:",{
      async embed(){return {model:"disabled",vectors:[]};},
      async curate({event}){
        return {decisions:outcome==="omitted"?[]:[{kind:"episode",scope:"agent:wren",subject:"speaker",
          predicate:"support_preference",object:event.content,object_entity:false,valid_from:event.occurred_at,
          valid_to:null,confidence:.35,importance:.7,evidence_event_ids:[event.event_id]}]};
      },
    });
    try {
      const read=()=>f.recall("Should I ask my manager for time off?",at(20),{...owner,thread_id:"new"});
      f.seed("one",at(1),"I was relieved when you listened to me before offering advice.");
      f.seed("two",at(3),"I'm grateful you checked with me before giving me suggestions.");
      // An unrelated withdrawal leaves the evidence about timing intact.
      f.event("unrelated",withdrawal,at(4));
      expect(await f.worker.runOnce()).toBe(true);
      expect((await read()).agent_context).toContain("aim first");
      f.seed("grant",at(5),"When I ask for advice, please be direct.",prior);
      expect((await read()).companion?.response.preference?.style).toBe("candid");
      f.event("cancel","I withdraw my request about when I ask for advice.",at(6));
      expect(await f.worker.runOnce()).toBe(true);
      const before=await read();
      expect(before.companion?.response.preference).toBeUndefined();
      expect(before.companion?.reflection).toBeNull();
      f.remove("grant");
      const after=await read();
      expect(after.companion?.response.preference).toBeUndefined();
      expect(after.companion?.reflection).toBeNull();
      expect(after.agent_context).not.toContain("aim first");
      f.remove("cancel");
      expect((await read()).agent_context).toContain("aim first");
    } finally {f.store.close();}
  });
}
