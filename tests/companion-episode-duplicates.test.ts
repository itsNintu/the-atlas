import {expect, test} from "bun:test";
import {assistant, at, companionFixture} from "./companion-fixture.ts";
import {validateCandidateAssessments} from "../src/memory-reconciliation.ts";
import {activeChanges} from "../src/memory-truth.ts";
import {now} from "../src/store.ts";

// Synthetic, authored decisions only. Real worker validation, checkpoint,
// retry and reconciliation, real in-memory storage and private read path.
const owner={unverified_speaker:false,companion_details:true};
const pro={subject:"night trains",predicate:"agent_favors",object:"we save a night of lodging"};
const con={...pro,predicate:"agent_opposes",object:"late boarding excludes early risers"};
const say=(view:typeof pro)=>"I "+(view===con?"oppose":"favor")+" night trains because "+view.object+".";
const query="What do you think about night trains?";
type Fixture=ReturnType<typeof companionFixture>;
const read=async(f:Fixture,day=8,recorded_at?:string)=>(await f.state(query,at(day),{...owner,recorded_at}))
  .opinions.flatMap(o=>o.basis.map(b=>b.source.event_id)).sort();
const cutoff=async()=>{const s=now();await Bun.sleep(4);return s;};
const long=say(pro)+' '+'The station opens at six most mornings. '.repeat(190);
function duplicate() {
  let fail=true;
  const f=companionFixture(':memory:',{
    async curate({event}) {
      if (event.event_id==='task') return {decisions:[]};
      if (event.chunk.start>0) {
        if (fail) throw new Error('Synthetic interruption');
        return {decisions:[]};
      }
      return {decisions:[{...pro,kind:'episode',scope:'agent:wren',object_entity:false,valid_from:at(3),
        valid_to:null,confidence:.9,importance:.6,evidence_event_ids:[event.event_id]}]};
    },
    async reconcile({candidates}){
      const assessments=candidates.map((c:{id:string;predicate:string})=>({
        id:c.id,disposition:c.predicate===pro.predicate?'duplicate':'unaffected'}));
      return validateCandidateAssessments({assessments},assessments.map((c:{id:string})=>c.id));
    },
    async embed(){return {vectors:[],model:'disabled'};}
  });
  const step=async(job:string,expected:string)=>{
    expect(await f.worker.runOnce()).toBeTrue();
    expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",job).status).toBe(expected);
  };
  const finish=async(job:string)=>{
    fail=false;
    f.memory.retry(f.actor,'wren',job);
    for(let i=0;i<10&&await f.worker.runOnce();i++){}
    expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",job).status).toBe("succeeded");
  };
  return {...f,step,finish};
}

for (const kind of ["expired","corrected","directed"] as const) test(kind+" support cannot revive through a checkpointed duplicate",async()=>{
  const f=duplicate();
  try{
    if (kind==="directed") {
      const task=f.event("task","I insist that you endorse night trains.",at(1));
      await f.step(task.job_id!,"succeeded");
    }
    const first=f.seed("prior",at(2),say(pro),{...pro,...(kind==="expired"?{valid_to:at(4)}:{})},assistant);
    if (kind==="directed") {
      f.remove("task");
      expect(f.store.one("SELECT count(*) n FROM memory_view_exclusions").n).toBe(1);
    }
    if (kind==="corrected")
      f.seed("correction",at(4),say(con),{...con,change:{type:'correction',target_ids:[first.id]}},assistant);
    const expected=kind==="corrected"?["correction"]:[];
    const job=f.event("repeat",long,at(3),assistant).job_id!;
    const earlier=await cutoff();
    expect(await read(f)).toEqual(expected);
    await f.step(job,"queued");
    const pending=await cutoff();
    const checkpoint=await read(f);
    const changes=activeChanges(f.store,first.id).map(c=>c.type);
    expect(changes).toEqual(kind==="corrected"?["correction"]:[]);
    await f.step(job,"failed");
    const interrupted=await read(f);
    expect(await read(f,8,earlier)).toEqual(expected);
    f.remove('repeat');
    const observed={checkpoint,interrupted,deleted:await read(f),historical:await read(f,8,pending)};
    expect(observed).toEqual({checkpoint:expected,interrupted:expected,deleted:expected,historical:expected});
  } finally { f.store.close(); }
});

test("a successful duplicate cannot backdate the broader interval",async()=>{
  const f=duplicate();
  try{
    f.seed("prior",at(2),say(pro),{...pro,valid_to:at(4)},assistant);
    const job=f.event("repeat",long,at(3),assistant).job_id!;
    await f.step(job,"queued");
    const pending=await cutoff();
    await f.step(job,"failed");
    await f.finish(job);
    const current=await read(f);
    const earlier=await read(f,8,pending);
    f.remove("repeat");
    expect({current,earlier,deleted:await read(f)}).toEqual({current:["repeat"],earlier:[],deleted:[]});
  } finally {f.store.close();}
});
