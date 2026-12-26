import {expect,test} from "bun:test";
import {assistant,at,companionFixture} from "./companion-fixture.ts";
import {insertReceipt,insertDeliveryLink} from "../src/recall-receipts.ts";
import {type MemoryInference} from "../src/inference.ts";

function excludeSource(f:ReturnType<typeof companionFixture>,event:string) {
  expect(f.store.run("UPDATE memory_event_controls SET visibility='excluded' WHERE event_pk=? AND visibility='private'",event).changes).toBe(1);
}

const owner={unverified_speaker:false,companion_details:true};
const question="What do you think of early trains?";
const claim={subject:"early trains",predicate:"agent_favors",object:"I get to see the sunrise"};
const answer="I favor early trains because I get to see the sunrise.";

for(const stop of ["excluded","expired","withdrawn"] as const)
  test("a second witness cannot restore an assistant source after it is "+stop,async()=>{
    const f=companionFixture();
    try {
      const first=f.seed("a",at(1),answer,claim,assistant);
      const second=f.seed("z",at(1),answer,claim,assistant);
      expect(second.id).toBe(first.id);
      const read=async()=> (await f.state(question,at(4),owner)).opinions.flatMap(o=>o.basis.map(b=>b.source.event_id));
      const before=await read();
      expect(before.length).toBeGreaterThan(0);
      const hidden=before[0]==="a"?first:second;
      const kept=hidden===first?second:first;
      if(stop==="excluded") excludeSource(f,hidden.e.id);
      else {
        f.store.run(insertReceipt,"past",f.actor.id,"wren","home","[]",at(1));
        if(stop==="expired")f.store.run(insertDeliveryLink,"past","dependency",f.actor.id,"agent:wren",at(2));
        f.store.run("INSERT INTO memory_reply_receipts VALUES(?,?)",hidden.e.id,"past");
      }
      expect(f.memory.support(first).map(s=>s.event_id)).toEqual([kept.e.event_id]);
      expect(await read()).toEqual([kept.e.event_id]);
      f.remove(kept.e.event_id);
      expect(await read()).toEqual([]);
    } finally {f.store.close();}
  });

test("a pending source excluded before processing never reaches JEV, extraction or embeddings",async()=>{
  const calls:string[]=[];
  const inference:MemoryInference={
    async audit() {calls.push("audit");throw Error("unexpected audit");},
    async curate() {calls.push("curate");throw Error("unexpected curation");},
    async embed() {calls.push("embed");throw Error("unexpected embedding");},
  };
  const f=companionFixture(":memory:",inference);
  try {
    const r=f.event("pending","My favorite ice cream is mango.",at(1));
    excludeSource(f,f.store.one("SELECT event_pk FROM memory_jobs WHERE id=?",r.job_id).event_pk);
    expect(await f.worker.runOnce()).toBe(true);
    expect(calls).toEqual([]);
    expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",r.job_id).status).toBe("cancelled");
    expect(f.store.one("SELECT count(*) n FROM memories").n).toBe(0);
  } finally {f.store.close();}
});

test("a stale queued job cannot submit the current event under a different job identity",async()=>{
  const calls:string[]=[];
  const f=companionFixture(":memory:",{
    async audit(){calls.push("audit");throw Error("unexpected audit");},
    async curate(){calls.push("curate");throw Error("unexpected curation");},
    async embed(){throw Error("unexpected embedding");},
  });
  try {
    const r=f.event("question","I plan to open the library on Fridays.",at(1));
    f.store.run("UPDATE memory_events SET job_id=NULL WHERE job_id=?",r.job_id);
    expect(await f.worker.runOnce()).toBe(true);
    expect(calls).toEqual([]);
    expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",r.job_id).status).toBe("cancelled");
  } finally { f.store.close(); }
});

test("withdrawing a contextual source during admission stops all downstream provider requests",async()=>{
  const calls:string[]=[];
  let exclude=()=>{};
  const f=companionFixture(":memory:",{
    async audit(){calls.push("audit");exclude();return null;},
    async routeGraphArea(){calls.push("route");return null;},
    async auditRelationship(){calls.push("relationship");return null;},
    async curate(){calls.push("curate");throw Error("unexpected curation");},
    async embed(){throw Error("unexpected embedding");},
  });
  try {
    f.seed("different",at(1),"I repaired a lamp in the workshop.",{subject:"Lamp",predicate:"personal_moment"});
    const prior=f.seed("earlier",at(1),"I fixed my lamp in the workshop.");
    const r=f.event("follow-up","I painted my lamp in the workshop.",at(2));
    exclude=()=>excludeSource(f,prior.e.id);
    expect(await f.worker.runOnce()).toBe(true);
    expect(calls).toEqual(["audit"]);
    expect(f.store.one("SELECT status,error_code FROM memory_jobs WHERE id=?",r.job_id))
      .toEqual({status:"retry",error_code:"curation_context_changed"});
  } finally { f.store.close(); }
});
