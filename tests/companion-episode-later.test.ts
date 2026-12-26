import {expect,test} from "bun:test";
import {validateCandidateAssessments} from "../src/memory-reconciliation.ts";
import {laterOwnerSource,relationWindow} from "../src/curation-window.ts";
import {activeChanges} from "../src/memory-truth.ts";
import {at,companionFixture} from "./companion-fixture.ts";
const owner={unverified_speaker:false,companion_details:true};
const moment={subject:"speaker",predicate:"personal_moment"};
const earlier="I took the first ferry to the island and folded my ticket into a paper boat.";
const later="I took the first ferry to the island and folded my ticket into an origami crane.";
const query="What did I tell you about the first ferry to the island?";
for(const deleted of ["failed","approved"]) test("a delayed correction can cite only the approved source that the worker saw, then forget "+deleted,async()=>{
  let supplied:string[]=[];
  const f=companionFixture(":memory:",{
    async curate({event}){
      if(event.chunk.start>0) throw new Error("Synthetic interruption");
      const isEarlier=event.event_id==="early";
      return {decisions:[{kind:"episode",scope:"agent:wren",...moment,object:isEarlier?earlier:later,
        object_entity:false,valid_from:at(isEarlier?1:3),valid_to:null,
        confidence:.9,importance:.6,evidence_event_ids:[event.event_id]}]};
    },
    async reconcile({event,candidates,sources}) {
      const assessment=event.event_id==="early"?"later_correction":"unaffected";
      if(assessment==="later_correction") supplied=sources.map((s:any)=>s.event_id);
      const assessments=candidates.map((c:{id:string})=>({id:c.id,disposition:assessment,...(assessment==="later_correction"?{effective_at:at(5)}:{})}));
      return validateCandidateAssessments({assessments},assessments.map((a:{id:string})=>a.id));
    },
    async embed(){return {vectors:[],model:"disabled"}},
  });
  try{
    const approved=f.seed("approved",at(5),later,{...moment,valid_from:at(3)});
    const job=f.event("failed",later+" "+"The station opens at six most mornings. ".repeat(190),at(4),{thread_id:"later"}).job_id!;
    expect(await f.worker.runOnce()).toBeTrue();
    expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",job).status).toBe("queued");
    expect(await f.worker.runOnce()).toBeTrue();
    expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",job).status).toBe("failed");
    const m=f.store.one("SELECT * FROM memories WHERE id=?",approved.id);
    expect(f.memory.communicationSupport(m).map(x=>x.event_id)).toEqual(["approved"]);
    const inc=f.event("early",earlier,at(1),{thread_id:"early"}).job_id!;
    expect(await f.worker.runOnce()).toBeTrue();
    expect(f.store.one("SELECT status,error_code FROM memory_jobs WHERE id=?",inc)).toEqual({status:"succeeded",error_code:null});
    expect(supplied).toEqual(["approved"]);
    const link=f.store.one("SELECT c.target_id,e.event_id FROM memory_changes c JOIN memory_events e ON e.id=c.event_pk WHERE c.type='correction'");
    const read=async()=>(await f.state(query,at(8),owner)).recollections?.map(o=>o.source.event_id)??[];
    const before=await read();
    f.remove(deleted);
    const remaining=activeChanges(f.store,link.target_id).map(c=>c.type);
    const after=await read();
    const left=deleted==="failed";
    expect({cited:link.event_id,before,after,remaining})
      .toEqual({cited:"approved",before:["approved"],after:left?["approved"]:["early"],remaining:left?["correction"]:[]});
  }finally{f.store.close();}
});

// More than two approved utterances can support the same account.
// In that case chronology alone cannot justify a source outside the
// bounded comparison, even when that source was earlier.
test("a later change chooses from the two statements supplied for comparison",()=>{
  const incoming={client_id:"story",event_id:"incoming",revision:1,occurred_at:at(1)};
  const supports=[8,6,5].map(day=>({...incoming,event_id:"later-"+day,job_id:"job-"+day,
    role:"user",author_id:"alex",occurred_at:at(day)}));
  for (const predicate of ["personal_moment","owns","support_preference"]) {
    const decision={...moment,kind:predicate==="owns"?"assertion" as const:"episode" as const,predicate,object:earlier};
    const candidate={id:"example",predicate,supports};
    const {input}=relationWindow(incoming,incoming,[],decision,[decision],[candidate],4096,async()=>0);
    const expected=predicate==="support_preference"?["later-5","later-6"]:["later-8","later-6"];
    expect(input.sources.map((s:{event_id:string})=>s.event_id)).toEqual(expected);
    expect(laterOwnerSource(incoming,candidate).event_id).toBe(predicate==="support_preference"?"later-5":"later-6");
  }
});
