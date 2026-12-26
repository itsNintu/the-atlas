import {expect,test} from "bun:test";
import {relationWindow} from "../src/curation-window.ts";
import {validateCandidateAssessments} from "../src/memory-reconciliation.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const episode={kind:"episode" as const,scope:"agent:wren",subject:"speaker",predicate:"support_preference"};
const listen="When I feel overwhelmed, listen first.";
const swap="When I feel overwhelmed, give me practical advice instead of just listening.";
const owner={unverified_speaker:false,companion_details:true};
const source=(event_id:string,day:number,client_id="story",revision=1)=>({
  event_id,client_id,revision,role:"user",author_id:"alex",occurred_at:at(day),
});
const current=source("current",4);

function offered(supports:ReturnType<typeof source>[],predicate=episode.predicate) {
  const incoming=predicate==="owns" ? {kind:"assertion" as const,predicate,subject:"Jo",object:"the shop"} :
    {...episode,predicate,object:listen};
  const candidate={...incoming,id:"prior",object:swap,supports};
  const frame=relationWindow(current,current,[],incoming,[incoming],[candidate],4096,async()=>0);
  const {sources,candidates}=frame.input;
  expect(candidates[0].sources).toEqual(sources.map((s:{key:string})=>s.key));
  return {ids:sources.map((s:typeof current)=>[s.client_id,s.event_id,s.revision]),later:candidates[0].authority.later};
}

test("a bounded window keeps the current statement and first later owner proof in any storage order",()=>{
  const later=[source("last",8),source("middle",6),source("first",5),source("tie",4),source("early",2)];
  for(const order of [later,later.toReversed()]) {
    expect(offered(order)).toEqual({ids:[["story","first",1],["story","middle",1]],later:true});
    expect(offered([...order,current])).toEqual({ids:[["story","current",1],["story","first",1]],later:true});
  }
  for (const predicate of ["shared_experience","owns"])
    expect(offered(later,predicate).ids).toEqual([["story","last",1],["story","middle",1]]);
});

test("a later retelling cannot displace a qualifying owner statement",()=>{
  const reply={...source("reply",5),role:"assistant",author_id:"agent:wren"};
  const visitor={...source("visitor",6),author_id:"guest"};
  const prior=source("prior",3);
  expect(offered([reply,visitor,prior,source("owner",7)])).toEqual({
    ids:[["story","owner",1],["story","prior",1]],later:true,
  });
  expect(offered([reply,visitor,prior]).later).toBe(false);
});

test("source time ties keep a deterministic identity and never confer later authority",()=>{
  const tied=[source("a",4,"z"),source("b",4),source("a",4,"story",2),source("a",4)];
  for(const order of [tied,tied.toReversed()]) {
    expect(offered([source("early",1),source("yesterday",3),...order])).toEqual({
      ids:[["story","a",1],["story","a",2]],later:false,
    });
    expect(offered(order.map(s=>({...s,occurred_at:at(5)})))).toEqual({
      ids:[["story","a",1],["story","a",2]],later:true,
    });
  }
});

for(const reverse of [false,true]) {
  test("the stored change agrees with the two supplied statements ("+(reverse?"newer first":"older first")+")",async()=>{
    const supplied:string[]=[];
    // Authored assessments use only the statement times in the worker's input.
    const f=companionFixture(":memory:",{
      async curate({event}){
        return {decisions:[{...episode,object:event.content,object_entity:false,valid_from:event.occurred_at,
          valid_to:null,confidence:.9,importance:.6,evidence_event_ids:[event.event_id]}]};
      },
      async reconcile({sources,candidates}){
        supplied.push(...sources.map((s:typeof current)=>s.event_id));
        const assessments=candidates.map(({id,authority}:{id:string;authority:{later:boolean}})=>authority.later
          ? {id,disposition:"later_state_change",effective_at:sources[0].occurred_at}
          : {id,disposition:"state_change"});
        return validateCandidateAssessments({assessments},assessments.map((a:{id:string})=>a.id));
      },
      async embed(){return {vectors:[],model:"disabled"};},
    });
    try {
      const claim={...episode,valid_from:at(reverse?2:1)};
      const days=reverse ? [8,6,4,4] : [1,2,3,3];
      for(const [i,id] of ["remote","middle","tie-b","tie-a"].entries())
        f.seed(id,at(days[i]),reverse?swap:listen,claim,{thread_id:id});
      const job=f.event("incoming",reverse?listen:swap,at(reverse?1:4)).job_id!;
      expect(await f.worker.runOnce()).toBe(true);
      expect(supplied).toEqual(["tie-a","tie-b"]);
      expect(f.store.one("SELECT status,error_code FROM memory_jobs WHERE id=?",job))
        .toEqual({status:"succeeded",error_code:null});
      expect(f.store.all(`SELECT c.type,c.effective_at,e.event_id FROM memory_changes c
        JOIN memory_events e ON e.id=c.event_pk`)).toEqual([
          {type:"state_change",effective_at:at(4),event_id:reverse?"tie-a":"incoming"}]);
      const read=async(day:number)=>(await f.state("I feel overwhelmed.",at(day),owner)).response.preference?.style;
      expect(await read(3)).toBe("listen");
      expect(await read(4)).toBe("advise");
    } finally {f.store.close();}
  });
}
