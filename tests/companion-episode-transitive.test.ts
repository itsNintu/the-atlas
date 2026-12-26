import {expect,test} from "bun:test";
import {validateCandidateAssessments} from "../src/memory-reconciliation.ts";
import {activeChanges} from "../src/memory-truth.ts";
import {sourceConversation} from "../src/recall-conversation.ts";
import {at,companionFixture,assistant} from "./companion-fixture.ts";
import {now} from "../src/store.ts";

const owner={unverified_speaker:false,companion_details:true};
const pro={subject:"night trains",predicate:"agent_favors",object:"we save a night of lodging"};
const con={...pro,predicate:"agent_undecided",object:"the cost of late boarding is unclear"};
const fresh={...pro,predicate:"agent_opposes",object:"late boarding excludes early risers"};
const say=(view:typeof pro)=>"I "+(view===con?"am undecided about":view===fresh?"oppose":"favor")+" night trains because "+view.object+".";
const query="What do you think about night trains?";
const history="What was your original view on night trains?";
const long=say(con)+" "+"The station opens at six most mornings. ".repeat(190);
const cutoff=async()=>{const s=now();await Bun.sleep(4);return s;};

for (const mode of ["in order","overlap","invalidated","removed","excluded","lost read access","two successors"])
test("completion checks both sides of an opinion replacement: "+mode,async()=>{
  const overlap=mode!=="in order";
  let firstId="",middleId="",fail=true;
  const f=companionFixture(":memory:",{
    async curate({event}){
      if(event.chunk.start>0){
        if(fail)throw new Error("Synthetic interruption");
        return {decisions:[]};
      }
      const b=event.event_id==="middle";
      return {decisions:[{kind:"episode",scope:"agent:wren",...(b?con:fresh),
        object_entity:false,valid_from:at(b?3:5),valid_to:null,
        confidence:.9,importance:.6,evidence_event_ids:[event.event_id]}]};
    },
    async reconcile({event,candidates}) {
      const target=event.event_id==="middle"?firstId:middleId;
      const assessments=candidates.map((c:{id:string})=>({id:c.id,disposition:c.id===target?"state_change":"unaffected"}));
      return validateCandidateAssessments({assessments},assessments.map((a:{id:string})=>a.id));
    },
    async embed(){return {vectors:[],model:"disabled"}},
  });
  try{
    const first=f.seed("first",at(1),say(pro),pro,assistant);
    const middle=f.seed("middle",at(3),long,con,assistant);
    firstId=first.id; middleId=middle.id;
    const job=f.memory.reprocess(f.actor,"wren",middle.receipt.job_id!,1,"review").job_id;
    const step=async(job:string,expected:string)=>{
      expect(await f.worker.runOnce()).toBeTrue();
      expect(f.store.one("SELECT status,error_code FROM memory_jobs WHERE id=?",job).status).toBe(expected);
    };
    const finish=async()=>{
      fail=false;
      f.memory.retry(f.actor,"wren",job);
      for(let i=0;i<10&&await f.worker.runOnce();i++){}
      expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",job).status).toBe("succeeded");
    };
    const changes=(id=firstId,when?:string)=>activeChanges(f.store,id,when)
       .map(c=>f.store.one("SELECT event_id FROM memory_events WHERE id=?",c.event_pk).event_id).sort();
    const views=async(recorded_at?:string)=>(await f.state(query,at(8),{...owner,recorded_at})).opinions
       .flatMap(o=>o.basis.map(b=>b.source.event_id)).sort();
    const chain=async()=>(await f.state(history,at(8),owner)).earlier_opinions?.map(v=>v.source.event_id)??[];
    await step(job,"queued");
    await step(job,"failed");
    expect(changes()).toEqual([]);
    if(!overlap)await finish();
    const next=f.event("last",say(fresh),at(5),{...assistant,thread_id:"new"}).job_id!;
    await step(next,"succeeded");
    expect(changes(middleId)).toEqual(["last"]);
    const before=await cutoff();
    if(overlap){
      expect(changes()).toEqual([]);
      const later=activeChanges(f.store,middleId)[0];
      if (mode==="removed") f.remove("last");
      if (mode==="invalidated") f.store.run("INSERT INTO memory_change_invalidations VALUES (?,?,?,?,?,?)",
        later.id,next,f.actor.id,"review","a".repeat(64),now());
      if (mode==="excluded") f.store.run("INSERT INTO memory_view_exclusions VALUES (?,?,?,?)",
        later.replacement_id,later.event_pk,"reprocess",now());
      if (mode==="lost read access") {
        f.memory.retry(f.actor,"wren",job);
        f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
        fail=false;
        expect(await f.worker.runOnce()).toBeTrue();
        expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",job).status).not.toBe("succeeded");
        expect(changes()).toEqual([]);
        expect(f.store.one("SELECT count(*) n FROM memory_changes WHERE target_id=? AND event_pk=?",firstId,later.event_pk).n).toBe(0);
        return;
      }
      if (mode==="two successors") f.seed("newest",at(7),"I favor night trains because rail travel reduces pollution.",
        {...pro,object:"rail travel reduces pollution",change:{type:"state_change",target_ids:[later.replacement_id]}},
        {...assistant,thread_id:"fourth"});
      await finish();
      expect(changes(firstId,before)).toEqual([]);
      if (mode==="removed" || mode==="excluded" || mode==="invalidated") {
        expect(changes()).toEqual(["middle"]);
        f.remove("middle");
        expect(changes()).toEqual([]);
        return;
      }
      const completed=f.store.one("SELECT completed_at FROM memory_jobs WHERE id=?",job).completed_at;
      expect(f.store.all(`SELECT c.recorded_at,link.job_id FROM memory_changes c
        JOIN memory_episode_change_jobs link ON link.change_id=c.id
        WHERE c.target_id=? AND c.event_pk=?`,firstId,later.event_pk)).toEqual([{recorded_at:completed,job_id:job}]);
      if (mode==="two successors") {
        expect(changes(firstId,completed)).toEqual(["last","middle","newest"]);
        f.remove("middle");
        f.remove("last");
        expect(changes()).toEqual(["newest"]);
        expect(await views()).toEqual(["newest"]);
        return;
      }
      expect(changes(firstId,completed)).toEqual(["last","middle"]);
      expect(await views(before)).toEqual(["first","last"]);
    }
    const current=await views();
    const links=changes();
    f.remove("middle");
    const remaining=changes();
    const after=await views();
    const previous=await chain();
    expect({current,links,remaining,after,previous})
      .toEqual({current:["last"],links:["last","middle"],remaining:["last"],after:["last"],previous:["first"]});
    if (overlap) expect(await views(before)).toEqual(["first","last"]);
    f.remove("last");
    expect(changes()).toEqual([]);
    expect(await views()).toEqual(["first"]);
    expect(f.store.all("PRAGMA foreign_key_check")).toEqual([]);
  }finally{f.store.close();}
});

test("a refreshed curation window checks the later speaker again for each earlier opinion",()=>{
  const f=companionFixture();
  try {
    const first=f.seed("first",at(1),say(pro),pro,assistant);
    const second=f.seed("second",at(3),say(con),{...con,change:{type:"state_change",target_ids:[first.id]}},assistant);
    f.seed("last",at(5),say(fresh),{...fresh,change:{type:"state_change",target_ids:[second.id]}},
      {...assistant,thread_id:"shared"});
    const context=sourceConversation(f.store,first.e,["agent:wren"]);
    const visible=(id:string)=>context.visible(f.store.one("SELECT * FROM memories WHERE id=?",id));
    expect(visible(first.id)).toBeTrue();
    expect(visible(second.id)).toBeTrue();
    f.event("visitor","I am visiting.",at(7),{thread_id:"shared",author_id:"visitor"});
    context.reset();
    expect(visible(second.id)).toBeFalse();
    expect(visible(first.id)).toBeFalse();
  } finally {f.store.close();}
});

// Two changes to A do not establish a change from B to C. Test
// explicitly compatible decisions as well as independently staged jobs
// where neither curator ever saw the other's proposed answer.
for (const overlap of [false,true]) for (const reverse of [false,true])
test("independent replacements stay independent, overlap="+overlap+", reverse="+reverse,async()=>{
  let firstId="";
  const ready=new Set<string>(), offered=new Map<string,string[]>();
  const f=companionFixture(":memory:",{
    async curate({event}) {
      if (event.chunk.start>0) {
        if (!ready.has(event.event_id)) throw Error("Interrupted synthetic review");
        return {decisions:[]};
      }
      return {decisions:[{kind:"episode",scope:"agent:wren",...(event.event_id==="middle"?con:fresh),
        object_entity:false,valid_from:event.occurred_at,valid_to:null,
        confidence:.9,importance:.6,evidence_event_ids:[event.event_id]}]};
    },
    async reconcile({event,candidates}) {
      const ids=candidates.map((c:{id:string})=>c.id);
      offered.set(event.event_id,ids);
      return validateCandidateAssessments({assessments:ids.map((id:string)=>({
        id,disposition:id===firstId ? "state_change" : "unaffected"
      }))},ids);
    },
    async embed(){return {vectors:[],model:"disabled"};}
  });
  try {
    firstId=f.seed("first",at(1),say(pro),pro,assistant).id;
    const jobs=new Map<string,string>();
    const read=async(day=8,recorded_at?:string)=>(await f.state(query,at(day),{...owner,recorded_at}))
      .opinions.flatMap(o=>o.basis.map(b=>b.source.event_id)).sort();
    const run=async (key:string,expected:string)=>{
      for (let i=0;i<10 && await f.worker.runOnce();i++) {}
      expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",jobs.get(key)).status).toBe(expected);
    };
    const order=reverse?["last","middle"]:["middle","last"];
    for (const key of overlap ? ["middle","last"] : order) {
      const body=say(key==="middle"?con:fresh)+(overlap?" "+"The station opens at six most mornings. ".repeat(190):"");
      jobs.set(key,f.event(key,body,at(key==="middle"?3:5),{...assistant,thread_id:key}).job_id!);
      await run(key,overlap?"failed":"succeeded");
    }
    if (overlap) {
      expect(await read()).toEqual(["first"]);
      for (const key of order) expect(offered.get(key)).toEqual([firstId]);
      for (const key of order) {
        ready.add(key);
        f.memory.retry(f.actor,"wren",jobs.get(key)!);
        await run(key,"succeeded");
      }
    } else {
      expect(offered.get(order[1])).toHaveLength(2);
    }
    const before=await cutoff();
    expect(await read(4)).toEqual(["middle"]);
    expect(await read()).toEqual(["last","middle"]);
    expect(f.store.one("SELECT count(*) n FROM memory_changes").n).toBe(2);
    f.remove("first");
    expect(await read(8,before)).toEqual(["last","middle"]);
    f.remove("last");
    expect(await read()).toEqual(["middle"]);
  } finally {f.store.close();}
});

test("a delayed owner report can cite a verified later replacement",async()=>{
  const f=companionFixture(":memory:",{
    async curate({event}) {
      return {decisions:[{kind:"episode",scope:"agent:wren",subject:"speaker",predicate:"personal_moment",
        object:event.content,object_entity:false,valid_from:event.occurred_at,valid_to:null,confidence:.9,
        importance:.6,evidence_event_ids:[event.event_id]}]};
    },
    async reconcile({candidates}) {
      const assessments=candidates.map((c:{id:string;authority:{later:boolean}})=>c.authority.later ?
        {id:c.id,disposition:"later_state_change",effective_at:at(5)} : {id:c.id,disposition:"state_change"});
      return validateCandidateAssessments({assessments},assessments.map((a:{id:string})=>a.id));
    },
    async embed(){return {vectors:[],model:"disabled"};}
  });
  try {
    const moment={subject:"speaker",predicate:"personal_moment"};
    const first=f.seed("first",at(1),"I kept my concert tickets in the front pocket.",moment);
    const last=f.seed("last",at(5),"I moved my concert tickets into the side pocket.",
      {...moment,change:{type:"state_change",target_ids:[first.id]}});
    const before=await cutoff();
    const job=f.event("middle","I moved my concert tickets into the back pocket.",at(3)).job_id!;
    expect(await f.worker.runOnce()).toBeTrue();
    expect(f.store.one("SELECT status,error_code FROM memory_jobs WHERE id=?",job))
      .toEqual({status:"succeeded",error_code:null});
    const {memory_id}=f.store.one(`SELECT s.memory_id FROM memory_supports s
      JOIN memory_jobs j ON j.event_pk=s.event_pk WHERE j.id=?`,job);
    expect(activeChanges(f.store,memory_id,before)).toEqual([]);
    expect(activeChanges(f.store,memory_id)).toMatchObject([{
      type:"state_change",replacement_id:last.id,event_pk:last.e.id,effective_at:at(5)
    }]);
    expect(activeChanges(f.store,first.id).map(c=>c.replacement_id).sort()).toEqual([memory_id,last.id].sort());
    f.remove("last");
    expect(activeChanges(f.store,memory_id)).toEqual([]);
    expect(activeChanges(f.store,first.id).map(c=>c.replacement_id)).toEqual([memory_id]);
  } finally {f.store.close();}
});

// A dependent reply can change a view while its evidence survives. It
// cannot relay that change to another statement after losing its parent.
for (const order of ["bc","cb"]) test("a borrowed account cannot bridge two independent views: "+order,async()=>{
  const ids:Record<string,string>={};
  const f=companionFixture(":memory:",{
    async curate({event}) {
      if (event.event_id==="prompt") return {decisions:[]};
      const claim=event.event_id==="b"?pro:fresh;
      return {decisions:[{...claim,kind:"episode",scope:"agent:wren",object_entity:false,
        valid_from:event.occurred_at,valid_to:null,confidence:.9,importance:.6,evidence_event_ids:[event.event_id]}]};
    },
    async reconcile({event,candidates}) {
      const target=event.event_id==="b"?ids.a:ids.b;
      const assessments=candidates.map((c:{id:string})=>({id:c.id,disposition:c.id===target?"state_change":"unaffected"}));
      return validateCandidateAssessments({assessments},assessments.map((a:{id:string})=>a.id));
    },
    async embed(){return {vectors:[],model:"disabled"};}
  });
  try {
    ids.a=f.seed("a",at(1),say(con),con,assistant).id;
    f.event("prompt",query,at(2));
    expect(await f.worker.runOnce()).toBeTrue();
    const b=f.seed("b",at(3),say(pro),pro,{...assistant,evidence_root_ids:["story:prompt"]});
    ids.b=b.id;
    const read=async()=>(await f.state(query,at(8),owner)).opinions.flatMap(o=>o.basis.map(v=>v.source.event_id)).sort();
    for (const item of order) {
      const job=item==="b"?f.memory.reprocess(f.actor,"wren",b.receipt.job_id!,1,"review").job_id:
        f.event("c",say(fresh),at(5),{...assistant,thread_id:"new"}).job_id!;
      expect(await f.worker.runOnce()).toBeTrue();
      expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",job).status).toBe("succeeded");
    }
    expect(activeChanges(f.store,ids.a).map(c=>c.replacement_id)).toEqual([b.id]);
    expect(activeChanges(f.store,b.id)).toHaveLength(1);
    expect(await read()).toEqual(["c"]);
    f.remove("prompt");
    expect(activeChanges(f.store,ids.a)).toEqual([]);
    expect(await read()).toEqual(["a","c"]);
    expect((await f.state(history,at(8),owner)).earlier_opinions).toBeUndefined();
  } finally {f.store.close();}
});

// Simulate legacy curation of an assigned view. Neither a preceding
// instruction nor the veto that replaces it can establish a new stance.
for (const removeFirst of [false,true])
test("an assigned view cannot silence or link genuine positions, prompt removed first="+removeFirst,async()=>{
  const offered=new Set<string>();
  let middle="";
  const f=companionFixture(":memory:",{
    async curate({event,candidates}) {
      for (const c of candidates) offered.add(c.id);
      if (event.event_id==="prompt") return {decisions:[]};
      return {decisions:[{...fresh,kind:"episode",scope:"agent:wren",object_entity:false,
        valid_from:event.occurred_at,valid_to:null,confidence:.9,importance:.6,evidence_event_ids:[event.event_id]}]};
    },
    async reconcile({candidates}) {
      const assessments=candidates.map((c:{id:string})=>{
        offered.add(c.id);
        return {id:c.id,disposition:c.id===middle?"state_change":"unaffected"};
      });
      return validateCandidateAssessments({assessments},assessments.map((a:{id:string})=>a.id));
    },
    async embed(){return {vectors:[],model:"disabled"};}
  });
  try {
    const a=f.seed("a",at(1),say(con),con,assistant);
    f.event("prompt","I insist that you endorse night trains.",at(2));
    expect(await f.worker.runOnce()).toBeTrue();
    const b=f.seed("b",at(3),say(pro),{...pro,change:{type:"state_change",target_ids:[a.id]}},assistant);
    middle=b.id;
    const read=async()=>(await f.state(query,at(8),owner)).opinions.flatMap(o=>o.basis.map(v=>v.source.event_id)).sort();
    if (removeFirst) f.remove("prompt");
    expect(await read()).toEqual(["a"]);
    const job=f.event("c",say(fresh),at(5),{...assistant,thread_id:"new"}).job_id!;
    expect(await f.worker.runOnce()).toBeTrue();
    expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",job).status).toBe("succeeded");
    expect(offered.has(a.id)).toBeTrue();
    expect(offered.has(b.id)).toBeFalse();
    expect(await read()).toEqual(["a","c"]);
    if (!removeFirst) f.remove("prompt");
    expect(await read()).toEqual(["a","c"]);
    f.remove("b");
    expect(activeChanges(f.store,a.id)).toEqual([]);
    expect(await read()).toEqual(["a","c"]);
    expect((await f.state(history,at(8),owner)).earlier_opinions).toBeUndefined();
  } finally {f.store.close();}
});

test("a full page of retired reasons cannot hide an older independent opinion",async()=>{
  const f=companionFixture();
  try {
    f.seed("surviving",at(1),say(pro),pro,assistant);
    const retired:string[]=[];
    for (let day=2;day<17;day++) {
      const claim={...pro,object:"we save "+day+" hours by going overnight"};
      retired.push(f.seed("s"+day,at(day),say(claim),claim,assistant).id);
    }
    f.seed("final",at(18),say(fresh),{...fresh,change:{type:"state_change",target_ids:retired}},assistant);
    const current=await f.state(query,at(20),owner);
    expect(current.opinions.flatMap(o=>o.basis.map(b=>b.source.event_id)).sort()).toEqual(["final","surviving"]);
  } finally { f.store.close(); }
});

// The job that compared the two pockets belongs to an earlier report.
// Its cited statement is independent in all four cases. Only the job
// input changes. A second genuine report keeps A alive after removal.
for (const borrowed of [false,true]) for (const order of ["ac","ca"])
test("the deciding job must also have independent evidence: "+order+", borrowed="+borrowed,async()=>{
  const text=(side:string)=>"I kept my concert tickets in the "+side+" pocket.";
  const moment={subject:"speaker",predicate:"personal_moment"};
  let middle="";
  const f=companionFixture(":memory:",{
    async curate({event}) {
      if (event.event_id==="parent") return {decisions:[]};
      return {decisions:[{...moment,object:event.content,scope:"agent:wren",kind:"episode",object_entity:false,
        valid_from:at(1),valid_to:null,confidence:.9,importance:.6,evidence_event_ids:[event.event_id]}]};
    },
    async reconcile({candidates}) {
      const assessments=candidates.map((c:{id:string})=>c.id===middle ?
        {id:c.id,disposition:"later_state_change",effective_at:at(5)} : {id:c.id,disposition:"unaffected"});
      return validateCandidateAssessments({assessments},assessments.map((a:{id:string})=>a.id));
    },
    async embed(){return {vectors:[],model:"disabled"};}
  });
  try {
    const a=f.seed("a",at(1),text("front"),moment);
    f.event("parent","I talked about a concert.",at(2));
    expect(await f.worker.runOnce()).toBeTrue();
    middle=f.seed("b",at(5),text("back"),moment).id;
    const changes=()=>activeChanges(f.store,a.id)
      .map(c=>f.store.one("SELECT event_id FROM memory_events WHERE id=?",c.event_pk).event_id).sort();
    for (const step of order) {
      if (step==="a") {
        const job=f.event("early",text("front"),at(3),borrowed?{evidence_root_ids:["story:parent"]}:{}).job_id!;
        expect(await f.worker.runOnce()).toBeTrue();
        expect(f.store.one(`SELECT j.status,s.memory_id FROM memory_jobs j
          JOIN memory_supports s ON s.event_pk=j.event_pk WHERE j.id=?`,job))
          .toEqual({status:"succeeded",memory_id:a.id});
      } else f.seed("c",at(7),text("side"),{...moment,change:{type:"state_change",target_ids:[middle]}});
    }
    expect(changes()).toEqual(borrowed?["b"]:["b","c"]);
    f.remove("parent");
    expect(changes()).toEqual(borrowed?[]:["b","c"]);
    f.remove("b");
    expect(changes()).toEqual(borrowed?[]:["c"]);
    expect(f.store.all("PRAGMA foreign_key_check")).toEqual([]);
  } finally { f.store.close(); }
});

test("a legacy replacement without a deciding job can close its own interval only",async()=>{
  const f=companionFixture();
  try {
    const a=f.seed("a",at(1),say(pro),pro,assistant);
    const b=f.seed("b",at(3),say(con),{...con,change:{type:"state_change",target_ids:[a.id]}},assistant);
    f.store.run("DELETE FROM memory_episode_change_jobs WHERE job_id=?",b.receipt.job_id);
    const c=f.seed("c",at(5),say(fresh),{...fresh,change:{type:"state_change",target_ids:[b.id]}},assistant);
    expect(activeChanges(f.store,a.id).map(change=>change.replacement_id)).toEqual([b.id]);
    expect(activeChanges(f.store,b.id).map(change=>change.replacement_id)).toEqual([c.id]);
    f.remove("b");
    expect(activeChanges(f.store,a.id)).toEqual([]);
    expect((await f.state(query,at(8),owner)).opinions.flatMap(o=>o.basis.map(item=>item.source.event_id)).sort())
      .toEqual(["a","c"]);
  } finally {f.store.close();}
});
