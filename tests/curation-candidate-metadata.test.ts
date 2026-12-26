import {expect,test} from "bun:test";
import {type Decision,type MemoryInference} from "../src/inference.ts";
import {at,companionFixture} from "./companion-fixture.ts";

type Phase="route"|"curate"|"identity"|"reconcile"|"embed";
const phases:Phase[]=["route","curate","identity","reconcile","embed"];
const type={kind:"assertion",subject:"Lark",predicate:"is_a",object:"orchid"} as const;
const relation={kind:"assertion",subject:"Orangery",predicate:"grows",object:"Lark",object_entity:true} as const;
const incoming:Decision={kind:"assertion",scope:"agent:wren",subject:"Orangery",predicate:"door_color",object:"green",
  object_entity:false,valid_from:at(3),valid_to:null,importance:.7,confidence:.9,evidence_event_ids:["latest"]};

// Only the relation matches the question. Its type annotation comes from
// another source, with independent custody, revision and deletion.
function setup(subject=false) {
  const calls:Phase[]=[],inputs:any[]=[];
  let change:(phase:Phase)=>void=()=>{};
  const step=(phase:Phase,input?:any)=>{
    calls.push(phase);
    if (input) inputs.push(structuredClone(input));
    change(phase);
  };
  const inference:MemoryInference={
    async routeGraphArea(){step("route");return null;},
    async curate(input){step("curate",input);return {decisions:[{...incoming}]};},
    async resolveEntities(input){
      step("identity",input);
      return {identity:{subject:incoming.subject,object:incoming.object,entity_aliases:[]},candidate_identities:[]};
    },
    async reconcile(input){
      step("reconcile",input);
      return [{index:0,duplicate_ids:[],unaffected_ids:input.candidates.map((c:any)=>c.id)}];
    },
    async embed(){step("embed");return {model:"disabled",vectors:[]};},
  };
  const f=companionFixture(":memory:",inference);
  const locate=()=>f.seed("where",at(2),"Lark grows in the Orangery.",subject
    ? {...relation,subject:"Lark",predicate:"grows_in",object:"Orangery",object_entity:false} : relation,{thread_id:"elsewhere"});
  const begin=()=>f.event("latest","I painted the Orangery door green.",at(3));
  const job=(id:string)=>f.store.one("SELECT status,error_code FROM memory_jobs WHERE id=?",id);
  return {...f,locate,begin,job,calls,inputs,during:(at:Phase,act:()=>void)=>{change=phase=>{if (phase===at)act();};}};
}

for (const side of ["subject","object"]) test("a relation cannot retain a withdrawn "+side+" type during routing",async()=>{
  for (const mutation of ["delete","edit","exclude"]) {
    const f=setup(side==="subject");
    try {
      const source=f.seed("type",at(1),"Lark is an orchid.",type,{thread_id:"plants"});
      const where=f.locate(),job=f.begin().job_id!;
      f.during("route",()=>{
        if (mutation==="delete") f.remove("type");
        if (mutation==="edit") f.event("type","Lark is a fern.",at(1),{thread_id:"plants",revision:2});
        if (mutation==="exclude") f.store.run("UPDATE memory_event_controls SET visibility='excluded' WHERE event_pk=?",source.e.id);
      });
      expect(await f.worker.runOnce()).toBe(true);
      expect(f.calls,mutation).toEqual(["route"]);
      expect(f.job(job),mutation).toEqual({status:"retry",error_code:"curation_context_changed"});
      expect(f.memory.communicationSupport(where).map(s=>s.event_id)).toEqual(["where"]);
    } finally { f.store.close(); }
  }
});

test("a change to an independent type stops the next phase and the final write",async()=>{
  for (const phase of phases.slice(1)) {
    const f=setup();
    try {
      f.seed("type",at(1),"Lark is an orchid.",type,{thread_id:"plants"});
      const where=f.locate(),job=f.begin().job_id!;
      f.during(phase,()=>f.remove("type"));
      expect(await f.worker.runOnce()).toBe(true);
      expect(f.calls,phase).toEqual(phases.slice(0,phases.indexOf(phase)+1));
      expect(f.job(job),phase).toEqual({status:"retry",error_code:"curation_context_changed"});
      for (const input of f.inputs) {
        expect(input.candidates.map((c:any)=>c.id)).toEqual([where.id]);
        expect(input.candidates[0].object_types).toEqual(["orchid"]);
      }
      expect(f.store.all("SELECT id FROM memories")).toEqual([{id:where.id}]);
      // The ordinary retry rebuilds the same relation without the lost
      // annotation. An unrelated fact stays available throughout.
      f.store.run("UPDATE memory_jobs SET available_at=0 WHERE id=?",job);
      f.calls.length=f.inputs.length=0;
      f.during("route",()=>{});
      expect(await f.worker.runOnce()).toBe(true);
      expect(f.job(job)).toEqual({status:"succeeded",error_code:null});
      expect(f.calls).toEqual(phases);
      for (const input of f.inputs) {
        expect(input.candidates.map((c:any)=>c.id)).toEqual([where.id]);
        expect(input.candidates[0].object_types).toEqual([]);
      }
    } finally {f.store.close();}
  }
});

test("an implicit type needs a current claim and a witness no later than the incoming event",async()=>{
  for (const mode of ["earlier","same","later","backdated","later-start","expired","guest","borrowed","restricted"]) {
    const f=setup();
    try {
      const when=mode==="same" ? at(3) : mode==="later" || mode==="backdated" ? at(4) : at(1);
      const dates=mode==="backdated" ? {valid_from:at(1)} : mode==="later-start" ? {valid_from:at(4)}
        : mode==="expired" ? {valid_to:at(2)} : {};
      if (mode==="borrowed") f.seed("guest",at(1),"I grew an orchid.",{predicate:"personal_moment"},
        {thread_id:"away",author_id:"visitor"});
      const source=f.seed("type",when,"Lark is an orchid.",{...type,...dates},{
        thread_id:"plants",...(mode==="guest" ? {author_id:"visitor"} : {}),
        ...(mode==="borrowed" ? {evidence_root_ids:["story:guest"]} : {}),
      });
      if (mode==="restricted") f.store.run("UPDATE memory_event_controls SET visibility='shared' WHERE event_pk=?",source.e.id);
      const where=f.locate(),job=f.begin().job_id!;
      expect(await f.worker.runOnce()).toBe(true);
      expect(f.job(job),mode).toEqual({status:"succeeded",error_code:null});
      expect(f.calls,mode).toEqual(phases);
      for (const input of f.inputs) {
        expect(input.candidates.map((c:any)=>c.id),mode).toEqual([where.id]);
        expect(input.candidates[0].object_types,mode).toEqual(mode==="earlier" || mode==="same" ? ["orchid"] : []);
      }
    } finally {f.store.close();}
  }
});

test("a later witness cannot keep an earlier annotation live when the original source goes away",async()=>{
  const f=setup();
  try {
    const first=f.seed("early",at(1),"Lark is an orchid.",type,{thread_id:"plants"});
    const later=f.seed("later",at(4),"Lark is an orchid.",{...type,valid_from:at(1)},{thread_id:"plants"});
    expect(later.id).toBe(first.id);
    f.locate();
    const job=f.begin().job_id!;
    f.during("route",()=>f.remove("early"));
    expect(await f.worker.runOnce()).toBe(true);
    expect(f.calls).toEqual(["route"]);
    expect(f.job(job)).toEqual({status:"retry",error_code:"curation_context_changed"});
    expect(f.memory.communicationSupport(later).map(s=>s.event_id)).toEqual(["later"]);
  } finally {f.store.close();}
});

test("reconciliation can inspect a later dated candidate without annotating earlier candidates with its type",async()=>{
  const f=setup();
  try {
    const later=f.seed("type",at(4),"The Orangery is a conservatory.",{...type,subject:"Orangery",object:"conservatory"},
      {thread_id:"plants"});
    const where=f.locate(),job=f.begin().job_id!;
    expect(await f.worker.runOnce()).toBe(true);
    expect(f.job(job)).toEqual({status:"succeeded",error_code:null});
    expect(f.calls).toEqual(phases);
    const [extraction,...windows]=f.inputs;
    expect(extraction.candidates.map((c:any)=>c.id)).toEqual([where.id]);
    expect(extraction.candidates[0].subject_types).toEqual([]);
    for (const input of windows) {
      expect(input.candidates.find((c:any)=>c.id===later.id)).toMatchObject({
        subject:"Orangery",predicate:"is_a",object:"conservatory",authority:{later:true},
      });
      expect(input.candidates.find((c:any)=>c.id===where.id).subject_types).toEqual([]);
    }
  } finally {f.store.close();}
});
