import {expect,test} from "bun:test";
import {validateCandidateAssessments} from "../src/memory-reconciliation.ts";
import {activeChanges} from "../src/memory-truth.ts";
import {now} from "../src/store.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true};
const pro={subject:"night trains",predicate:"agent_favors",object:"we save a night of lodging"};
const con={...pro,predicate:"agent_opposes",object:"late boarding excludes early risers"};
const other={...pro,object:"we avoid paying for a hotel"};
const words=(view:typeof pro)=>"I "+(view===con?"oppose":"favor")+" night trains because "+view.object+".";
const topic="What do you think about night trains?";
type Change="state_change"|"correction"|"retraction"|"conflict"|"duplicate";

// A real checkpointed job with authored decisions. Fail the next
// section and retry it without curating the first section again.
function fragmented(type:Change,merge:boolean,review=false) {
  let prior="",fail=true,first=0;
  const claim=type==="duplicate"?other:con;
  const f=companionFixture(":memory:",{
    async curate({event}) {
      if (event.chunk.start>0) {
        if (fail) throw new Error("Interrupted synthetic curation");
        return {decisions:[]};
      }
      first++;
      return {decisions:[{...claim,kind:"episode",scope:"agent:wren",object_entity:false,
        valid_from:at(5),valid_to:null,confidence:.9,importance:.6,evidence_event_ids:[event.event_id],
        ...(merge || type==="duplicate"?{}:{change:{type,target_ids:[prior]}})}]};
    },
    reconcile:merge?async({candidates})=>{
      const assessments=candidates.map((c:{id:string})=>({id:c.id,disposition:c.id===prior?type:"unaffected"}));
      return validateCandidateAssessments({assessments},assessments.map((c:{id:string})=>c.id));
    }:undefined,
    async embed(){return {vectors:[],model:"disabled"};},
  });
  prior=f.seed("prior",at(4),words(pro),pro,assistant).id;
  const text=words(claim)+" "+"The station opens at six most mornings. ".repeat(190);
  // A previous success can already support the same claim without
  // having made this decision about the earlier position.
  const job=review ? f.memory.reprocess(f.actor,"wren",
    f.seed("update",at(5),text,claim,assistant).receipt.job_id!,1,"review").job_id
    : f.event("update",text,at(5),assistant).job_id!;
  const read=async(recorded_at?:string)=>(await f.state(topic,at(8),{...owner,recorded_at})).opinions;
  const status=()=>f.store.one("SELECT status,completed_at FROM memory_jobs WHERE id=?",job);
  const checkpoint=async()=>{
    expect(await f.worker.runOnce()).toBeTrue();
    expect(status().status).toBe("queued");
    expect(f.store.one("SELECT offset_chars FROM memory_chunk_progress").offset_chars).toBeGreaterThan(0);
    return now();
  };
  const interrupted=async()=>{
    expect(await f.worker.runOnce()).toBeTrue();
    expect(status().status).toBe("failed");
    const time=now();
    await Bun.sleep(4);
    return time;
  };
  const retry=async()=>{
    fail=false;
    f.memory.retry(f.actor,"wren",job);
    for (let i=0;i<10 && await f.worker.runOnce();i++) {}
    expect(status().status).toBe("succeeded");
    expect(first).toBe(1);
    return status().completed_at as string;
  };
  return {...f,prior,job,read,checkpoint,interrupted,retry};
}

const previous=[{view:"favor",disputed:false,basis:[{source:{event_id:"prior"}}]}];

for (const merge of [false,true]) for (const type of ["correction","state_change","retraction","conflict","duplicate"] as const) {
  if (!merge && type==="duplicate") continue;
  test("a checkpoint cannot change an earlier view before completion: "+type+", reconciliation "+merge,async()=>{
    const f=fragmented(type,merge);
    try {
      const changes=(time?:string)=>activeChanges(f.store,f.prior,time).map(c=>c.type);
      expect(await f.read()).toMatchObject(previous);
      const pending=await f.checkpoint();
      expect(await f.read()).toMatchObject(previous);
      expect(changes()).toEqual([]);
      const failed=await f.interrupted();
      expect(await f.read()).toMatchObject(previous);
      expect(changes()).toEqual([]);
      const ready=await f.retry();
      for (const cutoff of [pending,failed]) {
        expect(changes(cutoff)).toEqual([]);
        expect(await f.read(cutoff)).toMatchObject(previous);
      }
      expect(changes(ready)).toEqual([type==="duplicate"?"superseded":type]);
      const current=await f.read(ready);
      if (type==="conflict") expect(current).toMatchObject([{view:"mixed",disputed:true}]);
      else expect(current).toMatchObject([{view:type==="duplicate"?"favor":"oppose",basis:[{source:{event_id:"update"}}]}]);
      f.remove("update");
      expect(changes()).toEqual([]);
      expect(await f.read()).toMatchObject(previous);
    } finally { f.store.close(); }
  });
}

for (const merge of [false,true]) test("reprocessing cannot borrow the statement's first approval for a new change, reconciliation "+merge,async()=>{
  const f=fragmented("correction",merge,true);
  try {
    const pending=await f.checkpoint();
    const failed=await f.interrupted();
    const ready=await f.retry();
    for (const cutoff of [pending,failed]) {
      expect(activeChanges(f.store,f.prior,cutoff)).toEqual([]);
      expect((await f.read(cutoff)).flatMap(view=>view.basis.map(item=>item.source.event_id)).sort())
        .toEqual(["prior","update"]);
    }
    expect(activeChanges(f.store,f.prior,ready).map(c=>c.type)).toEqual(["correction"]);
    expect(await f.read(ready)).toMatchObject([{view:"oppose",basis:[{source:{event_id:"update"}}]}]);
  } finally { f.store.close(); }
});
