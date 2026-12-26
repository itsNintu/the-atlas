import {expect,test} from "bun:test";
import {validateCandidateAssessments} from "../src/memory-reconciliation.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const episode={subject:"speaker",predicate:"support_preference"};
const old="When I feel overwhelmed, listen first.";
const revise="When I feel overwhelmed, give me practical advice instead of just listening.";
const withdraw="I withdraw my request for when I feel overwhelmed.";
const owner={unverified_speaker:false,companion_details:true};
const borrowed={evidence_root_ids:["story:context"]};
const origins=[
  ["a borrowed root",borrowed],
  ["several roots",{evidence_root_ids:["one","two"]}],
  ["a causal parent",{causal_parent_ids:["story:context"]}],
] as const;

// Authored assessments try to change every offered preference. Both the
// visible candidates and the IDs that survive in the graph matter.
function history(mode:"model"|"direct"|"invented"|"revoked"|"late"="model") {
  const supplied:string[]=[];
  let target="",during:()=>void=()=>{};
  const f=companionFixture(":memory:",{
    async curate({event}){
      return {decisions:[{kind:"episode",scope:"agent:wren",...episode,object:event.content,
        object_entity:false,valid_from:event.occurred_at,valid_to:null,
        confidence:.9,importance:.6,evidence_event_ids:[event.event_id],
        ...(mode==="direct" ? {change:{type:"state_change",target_ids:[target]}} : {})}]};
    },
    reconcile:mode==="direct" ? undefined : async({candidates,sources})=>{
      supplied.push(...sources.map((s:{event_id:string})=>s.event_id));
      if (mode==="invented") return [{index:0,duplicate_ids:[],change:{type:"state_change",target_ids:[target]}}];
      const assessments=candidates.map((c:{id:string;authority:{later:boolean}})=>c.authority.later ?
        {id:c.id,disposition:"later_state_change",effective_at:at(4)} :
        {id:c.id,disposition:"state_change"});
      return validateCandidateAssessments({assessments},assessments.map((a:{id:string})=>a.id));
    },
    async embed(){during();return {vectors:[],model:"disabled"}},
  });
  const other=f.seed("context",at(1),"I painted a little bronze bird.",{predicate:"personal_moment"});
  const seed=(text:string,day:number,options={},start=day)=>{
    const row=f.seed("stored",at(day),text,{...episode,valid_from:at(start)},options);
    target=row.id;
    return row;
  };
  const submit=async(text:string,day:number,options={},error?:string)=>{
    const job=f.event("incoming",text,at(day),options).job_id!;
    if (mode==="late") f.seed("parent",at(2),"I folded a paper crane.",{predicate:"personal_moment"});
    if (mode==="revoked") during=()=>f.store.run(`INSERT INTO memory_source_references
      SELECT event_pk,? FROM memory_jobs WHERE id=?`,other.e.id,job);
    expect(await f.worker.runOnce()).toBe(true);
    expect(f.store.one("SELECT status,error_code FROM memory_jobs WHERE id=?",job))
      .toEqual(error?{status:"retry",error_code:error}:{status:"succeeded",error_code:null});
    expect(f.store.one(`SELECT count(*) n FROM memory_supports s JOIN memory_jobs j ON j.event_pk=s.event_pk
      WHERE j.id=?`,job).n).toBe(error?0:1);
    if (error) {
      expect(f.store.one("SELECT count(*) n FROM memory_reconciliations WHERE job_id=?",job).n).toBe(0);
      expect(f.store.one("SELECT count(*) n FROM memory_preference_sources").n).toBe(0);
    }
  };
  const read=async(day=6)=>(await f.state("I feel overwhelmed.",at(day),owner)).response.preference?.style;
  const changes=()=>f.store.all(`SELECT c.type,c.effective_at,e.event_id FROM memory_changes c
    JOIN memory_events e ON e.id=c.event_pk`);
  return {...f,supplied,seedRequest:seed,submit,read,changes};
}

for (const reverse of [false,true]) {
  const order=reverse?"newer first":"older first";
  for (const [name,options] of origins) {
    test(name+" cannot change or withdraw an original request ("+order+")",async()=>{
      for (const change of [revise,withdraw]) {
        const f=history();
        try {
          f.seedRequest(reverse?change:old,reverse?4:1,reverse?options:{});
          await f.submit(reverse?old:change,reverse?1:4,reverse?{}:options);
          expect(f.supplied).toEqual([]);
          expect(f.changes()).toEqual([]);
          expect(await f.read(2)).toBe("listen");
          expect(await f.read()).toBe("listen");
          expect(f.store.one("SELECT count(*) n FROM memory_preference_sources").n).toBe(0);
        } finally {f.store.close()}
      }
    });
  }

  test("an original withdrawal still closes a request at its own date ("+order+")",async()=>{
    const f=history();
    try {
      f.seedRequest(reverse?withdraw:old,reverse?4:1);
      await f.submit(reverse?old:withdraw,reverse?1:4);
      expect(f.supplied).toEqual(["stored"]);
      expect(f.changes()).toEqual([{type:"state_change",effective_at:at(4),event_id:reverse?"stored":"incoming"}]);
      expect(await f.read(3)).toBe("listen");
      expect(await f.read()).toBeUndefined();
      if (!reverse) expect(f.store.one("SELECT count(*) n FROM memory_preference_sources").n).toBe(1);
      f.remove(reverse?"stored":"incoming");
      expect(await f.read()).toBe("listen");
    } finally {f.store.close()}
  });
}

test("a borrowed repetition cannot supply the time or audit source for the original switch",async()=>{
  const f=history();
  try {
    const first=f.seed("borrowed",at(2),revise,episode,borrowed);
    expect(f.seedRequest(revise,4,{},2).id).toBe(first.id);
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stored'").content).toBeNull();
    await f.submit(old,1);
    expect(f.supplied).toEqual(["stored"]);
    expect(f.changes()).toEqual([{type:"state_change",effective_at:at(4),event_id:"stored"}]);
    expect(await f.read(3)).toBe("listen");
    expect(await f.read()).toBe("advise");
    f.remove("stored");
    expect(await f.read()).toBe("listen");
  } finally {f.store.close()}
});

for (const [mode,error] of [["direct","curator_attribution_violation"],
    ["invented","curator_target_violation"],["revoked","curation_context_changed"]] as const) {
  test("an unsupported change rolls back the job ("+mode+")",async()=>{
    const f=history(mode);
    try {
      f.seedRequest(old,1);
      await f.submit(withdraw,4,mode==="revoked"?{}:borrowed,error);
      expect(f.changes()).toEqual([]);
      expect(await f.read()).toBe("listen");
    } finally {f.store.close()}
  });
}

test("a parent arriving before curation can resolve a custom root without repeated retries",async()=>{
  for (const name of ["parent","own"]) {
    const f=history("late");
    try {
      f.seedRequest(old,1);
      await f.submit(revise,4,{evidence_root_ids:[name]});
      expect(f.supplied).toEqual(name==="parent"?[]:["stored"]);
      expect(f.changes()).toHaveLength(name==="parent"?0:1);
      expect(await f.read()).toBe(name==="parent"?"listen":"advise");
    } finally {f.store.close()}
  }
});

test("a later passage needs its own successful job and original words before it can change a request",async()=>{
  for (const issue of ["unfinished","excerpt","roots"]) {
    const f=history();
    try {
      const later=f.seedRequest(revise,4);
      if (issue==="unfinished")
        f.store.run("UPDATE memory_jobs SET status='failed',completed_at=NULL WHERE id=?",later.receipt.job_id);
      else if (issue==="excerpt")
        f.store.run("UPDATE memory_supports SET excerpt=? WHERE memory_id=?",old,later.id);
      else f.store.run("UPDATE memory_supports SET roots_json='[]' WHERE memory_id=?",later.id);
      await f.submit(old,1);
      expect(f.supplied).toEqual([]);
      expect(f.changes()).toEqual([]);
      expect(await f.read()).toBe("listen");
    } finally {f.store.close()}
  }
});

test("a borrowed copy of a retired wording cannot restore its representation",async()=>{
  const f=history();
  try {
    const initial=f.seedRequest(revise,4);
    const next=f.seed("next",at(5),revise.replace("give","please give"),{...episode,valid_from:at(4)});
    f.worker.applyReconciliation({id:next.receipt.job_id},next.e,next.id,
      {index:0,duplicate_ids:[initial.id]},[{id:initial.id,object:revise}]);
    const before=f.changes();
    expect(before).toEqual([{type:"superseded",effective_at:at(5),event_id:"next"}]);
    await f.submit(revise,4,borrowed);
    expect(f.supplied).toEqual([]);
    expect(f.changes()).toEqual(before);
    expect(await f.read()).toBe("advise");
  } finally {f.store.close()}
});
