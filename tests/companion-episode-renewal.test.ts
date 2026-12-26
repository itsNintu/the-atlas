import {expect,test} from "bun:test";
import {validateCandidateAssessments} from "../src/memory-reconciliation.ts";
import {activeChanges} from "../src/memory-truth.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

// Authored synthetic decisions exercise worker reconciliation. An
// older statement and a later repetition need separate authority.
const owner={unverified_speaker:false,companion_details:true};
const pro={subject:"night trains",predicate:"agent_favors",object:"we save a night of lodging"};
const con={...pro,predicate:"agent_opposes",object:"late boarding excludes early risers"};
const say=(view:typeof pro)=>"I "+(view===con?"oppose":"favor")+" night trains because "+view.object+".";
const query="What do you think about night trains?";
const history="What was your original view on night trains?";
type Fixture=ReturnType<typeof companionFixture>;
const views=async(f:Fixture,day=8,recorded_at?:string)=>(await f.state(query,at(day),{...owner,recorded_at})).opinions
  .flatMap(o=>o.basis.map(b=>b.source.event_id)).sort();
async function finish(f:Fixture,job:string) {
  expect(await f.worker.runOnce()).toBeTrue();
  expect(f.store.one("SELECT status,error_code FROM memory_jobs WHERE id=?",job))
    .toEqual({status:"succeeded",error_code:null});
  return f.store.one(`SELECT s.memory_id FROM memory_supports s JOIN memory_jobs j
    ON j.event_pk=s.event_pk WHERE j.id=?`,job)?.memory_id as string;
}

for (const changed of [true,false]) for (const reword of [true,false])
test("an earlier closure cannot erase a renewed opinion, explicit change="+changed+", reword="+reword,async()=>{
  const renewal=reword?{...pro,object:"we can save on a hotel room"}:pro;
  const f=companionFixture(":memory:",{
    async curate({event}) {
      return {decisions:[{...renewal,kind:"episode",scope:"agent:wren",object_entity:false,valid_from:at(7),
        valid_to:null,confidence:.9,importance:.6,evidence_event_ids:[event.event_id]}]};
    },
    async reconcile({candidates}) {
      const assessments=candidates.map((c:{id:string;predicate:string})=>({id:c.id,
        disposition:c.predicate===pro.predicate?"duplicate":changed?"state_change":"unaffected"}));
      return validateCandidateAssessments({assessments},assessments.map((c:{id:string})=>c.id));
    },
    async embed(){return {vectors:[],model:"disabled"};}
  });
  try {
    const a=f.seed("a",at(1),say(pro),pro,assistant);
    const b=f.seed("b",at(5),say(con),{...con,change:{type:"state_change",target_ids:[a.id]}},assistant);
    const before=f.store.one("SELECT completed_at FROM memory_jobs WHERE id=?",b.receipt.job_id).completed_at;
    await Bun.sleep(4);
    const renewed=await finish(f,f.event("repeat",say(renewal),at(7),assistant).job_id!);
    expect(renewed).not.toBe(a.id);
    expect(activeChanges(f.store,renewed)).toEqual([]);
    expect(activeChanges(f.store,a.id).map(c=>c.type)).not.toContain("superseded");
    expect(await views(f,3)).toEqual(["a"]);
    expect(await views(f,6)).toEqual(["b"]);
    expect(await views(f,8,before)).toEqual(["b"]);
    expect(await views(f)).toEqual(changed?["repeat"]:["b","repeat"]);
    if (changed) expect((await f.state(history,at(8),owner)).earlier_opinions
      ?.map(o=>[o.source.event_id,o.replaced_by.event_id])).toEqual([["b","repeat"],["a","b"]]);
    // An assessment about the new interval must not be vetoed by
    // "unaffected" on a distinct earlier interval with identical text.
    const candidates=[a.id,renewed].map(id=>{
      const row=f.store.one("SELECT * FROM memories WHERE id=?",id);
      return {...row,supports:f.memory.communicationSupport(row)};
    });
    expect(f.worker.claimGroupTargets([renewed],candidates)).toEqual([renewed]);
    f.remove("repeat");
    expect(await views(f)).toEqual(["b"]);
  } finally {f.store.close();}
});

const text=(side:string)=>"I kept my concert tickets in the "+side+" pocket.";
const moment={subject:"speaker",predicate:"personal_moment"};
function delayed(renewal:"independent"|"duplicate"|"later") {
  let middle="",original="";
  const f=companionFixture(":memory:",{
    async curate({event}) {
      if (event.event_id==="parent") return {decisions:[]};
      return {decisions:[{...moment,object:event.content,scope:"agent:wren",kind:"episode",object_entity:false,
        valid_from:event.event_id==="copy"?at(4):at(1),valid_to:null,confidence:.9,importance:.6,evidence_event_ids:[event.event_id]}]};
    },
    async reconcile({candidates,event}) {
      const assessments=candidates.map((c:{id:string})=>event.event_id==="copy" && renewal==="duplicate"
        ? {id:c.id,disposition:c.id===original?"duplicate":"unaffected"}
        : c.id===middle ? {id:c.id,disposition:"later_state_change",effective_at:at(5)}
        : renewal==="later" && c.id===original ? {id:c.id,disposition:"duplicate"}
        : {id:c.id,disposition:"unaffected"});
      return validateCandidateAssessments({assessments},assessments.map((a:{id:string})=>a.id));
    },
    async embed(){return {vectors:[],model:"disabled"};}
  });
  original=f.seed("a",at(renewal==="later"?7:1),text("front"),moment).id;
  middle=f.seed("b",at(5),text("back"),moment).id;
  const replace=()=>f.seed("c",at(7),text("side"),{...moment,change:{type:"state_change",target_ids:[middle]}});
  const changes=(id:string,recordedAt?:string)=>activeChanges(f.store,id,recordedAt).map(c=>
    f.store.one("SELECT event_id FROM memory_events WHERE id=?",c.event_pk).event_id).sort();
  return {...f,original,middle,replace,changes};
}

test("a delayed account cannot close another interval with the same wording",async()=>{
  const f=delayed("later");
  try {
    const copy=await finish(f,f.event("copy",text("front"),at(4)).job_id!);
    expect(f.changes(copy)).toEqual(["b"]);
    expect(f.changes(f.original)).toEqual([]);
    f.remove("b");
    expect(f.changes(copy)).toEqual([]);
  } finally {f.store.close();}
});

for(const source of ["independent","borrowed","legacy"]) test("a duplicate respects the original decision, source="+source,async()=>{
  const f=delayed("duplicate");
  try {
    await finish(f,f.event("parent","I talked about a concert.",at(2)).job_id!);
    const job=f.event("early",text("front"),at(3),source==="borrowed"?{evidence_root_ids:["story:parent"]}:{}).job_id!;
    expect(await finish(f,job)).toBe(f.original);
    if(source==="legacy")f.store.run("DELETE FROM memory_episode_change_jobs WHERE job_id=?",job);
    const copy=await finish(f,f.event("copy",text("front"),at(4)).job_id!);
    expect(copy).not.toBe(f.original);
    expect(f.changes(f.original)).toEqual(["b"]);
    expect(f.changes(copy)).toEqual(source==="independent"?["b"]:[]);
    f.remove("parent");
    f.replace();
    f.remove("b");
    expect(f.changes(copy)).toEqual(source==="independent"?["c"]:[]);
    expect(f.store.all("PRAGMA foreign_key_check")).toEqual([]);
  } finally {f.store.close();}
});

for(const order of ["de","ed"]) test("both inputs can independently approve the same later evidence: "+order,async()=>{
  const f=delayed("independent");
  try {
    await finish(f,f.event("parent","I talked about a concert.",at(2)).job_id!);
    let first="";
    for(const id of order) {
      const job=f.event(id,text("front"),at(id==="d"?3:4),id==="d"?{evidence_root_ids:["story:parent"]}:{}).job_id!;
      expect(await finish(f,job)).toBe(f.original);
      first ||= f.store.one("SELECT completed_at FROM memory_jobs WHERE id=?",job).completed_at;
      await Bun.sleep(4);
    }
    expect(f.changes(f.original,first)).toEqual(["b"]);
    const a=f.store.one("SELECT * FROM memories WHERE id=?",f.original);
    // Two approvals for one closure are one change to a reader.
    expect(f.memory.visibleChanges(a,at(600))).toHaveLength(1);
    f.replace();
    f.remove("parent");
    expect(f.changes(f.original,first)).toEqual(order==="ed"?["b"]:[]);
    expect(f.changes(f.original)).toEqual(["b","c"]);
    f.remove("b");
    expect(f.changes(f.original)).toEqual(["c"]);
  } finally {f.store.close();}
});

for (const root of ["prompt","story:prompt"]) test("a custom root can resolve after the apparent change: "+root,async()=>{
  const f=companionFixture();
  try {
    const a=f.seed("a",at(1),say(pro),pro,assistant);
    const b=f.seed("b",at(3),say(con),{...con,change:{type:"state_change",target_ids:[a.id]}},
      {...assistant,evidence_root_ids:[root]});
    const undecided={...pro,predicate:"agent_undecided",object:"we need better fares"};
    f.seed("c",at(5),"I am undecided about night trains because we need better fares.",
      {...undecided,change:{type:"state_change",target_ids:[b.id]}},{...assistant,thread_id:"new"});
    expect(await views(f)).toEqual(["c"]);
    f.event("prompt",query,at(2),{thread_id:"elsewhere"});
    f.remove("prompt");
    expect(activeChanges(f.store,a.id)).toEqual([]);
    expect(await views(f)).toEqual(["a","c"]);
    expect((await f.state(history,at(8),owner)).earlier_opinions).toBeUndefined();
  } finally {f.store.close();}
});

// Old stores had no per-statement approval record. The weaker
// replacement is still identifiable by its stored confidence.
for (const type of ["state_change","correction","retraction","conflict"] as const)
test("a weak legacy "+type+" cannot retire or dispute an approved view",async()=>{
  const f=companionFixture();
  try {
    const a=f.seed("a",at(1),say(pro),pro,assistant);
    const b=f.seed("b",at(5),say(con),{...con,confidence:.49,change:{type,target_ids:[a.id]}},assistant);
    f.store.run("DELETE FROM memory_episode_change_jobs");
    f.store.run("DELETE FROM memory_request_witnesses");
    const expected=[{disputed:false,basis:[{source:{event_id:"a"}}]}];
    for (const expired of [false,true]) {
      if (expired) {
        f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
        f.memory.retain();
      }
      expect((await f.state(query,at(8),owner)).opinions).toMatchObject(expected);
      expect(activeChanges(f.store,a.id)).toEqual([]);
      expect(f.memory.effective(f.store.one("SELECT * FROM memories WHERE id=?",a.id),at(8),at(600)))
        .toMatchObject({conflict:false,changes:[]});
      expect(f.store.one("SELECT id FROM memory_changes WHERE replacement_id=?",b.id)).toBeTruthy();
    }
    f.remove("b");
    expect((await f.state(query,at(8),owner)).opinions).toMatchObject(expected);
  } finally {f.store.close();}
});

for (const order of ["early","middle"]) test("an independent chain can also approve a later witness, first="+order,async()=>{
  const f=companionFixture(":memory:",{
    async curate({event}) {
      if (event.event_id==="parent") return {decisions:[]};
      return {decisions:[{...moment,object:event.content,scope:"agent:wren",kind:"episode",object_entity:false,
        valid_from:at(event.event_id==="early"?1:5),valid_to:null,confidence:.9,importance:.6,
        evidence_event_ids:[event.event_id]}]};
    },
    async reconcile({candidates,event}) {
      const assessments=candidates.map((c:{id:string;object:string})=>c.object===text("side")
        ? {id:c.id,disposition:"later_state_change",effective_at:at(7)}
        : {id:c.id,disposition:event.event_id==="middle" && c.object===text("front")?"state_change":"unaffected"});
      return validateCandidateAssessments({assessments},assessments.map((a:{id:string})=>a.id));
    },
    async embed(){return {vectors:[],model:"disabled"};}
  });
  try {
    const a=f.seed("a",at(1),text("front"),moment);
    await finish(f,f.event("parent","I talked about a concert.",at(2)).job_id!);
    const c=f.seed("c",at(7),text("side"),moment);
    for (const id of order==="early"?["early","middle"]:["middle","early"]) {
      await finish(f,id==="early"
        ? f.event(id,text("front"),at(3),{evidence_root_ids:["story:parent"]}).job_id!
        : f.event(id,text("back"),at(5)).job_id!);
    }
    f.remove("parent");
    f.remove("middle");
    expect(activeChanges(f.store,a.id).map(change=>change.replacement_id)).toEqual([c.id]);
    f.remove("c");
    expect(activeChanges(f.store,a.id)).toEqual([]);
  } finally { f.store.close(); }
});
