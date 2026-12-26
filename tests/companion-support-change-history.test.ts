import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {activeChanges} from "../src/memory-truth.ts";

const episode={predicate:"support_preference"};
const old="When I feel overwhelmed, listen first.";
const revise="When I feel overwhelmed, give me practical advice instead of just listening.";
const withdraw="I withdraw my request for when I feel overwhelmed.";
const owner={unverified_speaker:false,companion_details:true};

// Seed legacy graph edges directly. An unsupported change can remain in
// the source audit without affecting current or historic presentation.
function history(options={},type:"state_change"|"correction"|"retraction"|"conflict"="state_change",request=revise) {
  const f=companionFixture();
  f.seed("context",at(1),"I painted a little bronze bird.",{predicate:"personal_moment"});
  const first=f.seed("first",at(1),old,episode);
  const other=f.seed("other",at(4),request,{...episode,change:{type,target_ids:[first.id]}},options);
  const style=async(day=6,recorded_at?:string)=>(await f.state("I feel overwhelmed.",at(day),{...owner,recorded_at})).response.preference;
  const report=async(recorded_at?:string)=>(await f.state("How did I ask you to respond when I feel overwhelmed?",at(6),
    {...owner,recorded_at})).recollections?.[0]?.source.event_id;
  const check=async(recorded_at?:string)=>{
    expect(f.store.one("SELECT count(*) n FROM memory_changes WHERE target_id=?",first.id).n).toBe(1);
    expect(activeChanges(f.store,first.id,recorded_at)).toEqual([]);
    expect(await style(2,recorded_at)).toMatchObject({style:"listen",source:{event_id:"first"}});
    expect(await style(6,recorded_at)).toMatchObject({style:"listen",source:{event_id:"first"}});
    expect(await report(recorded_at)).toBe("first");
  };
  return {...f,first,other,style,check};
}

for (const type of ["state_change","correction","retraction","conflict"] as const) {
  test("a legacy "+type+" cannot borrow authority from another request",async()=>{
    for (const options of [{evidence_root_ids:["story:context"]},{evidence_root_ids:["one","two"]},
        {causal_parent_ids:["story:context"]}]) {
      const f=history(options,type,type==="retraction"?withdraw:revise);
      try {await f.check()} finally {f.store.close()}
    }
  });
}

for (const ref of ["late","story:late"]) {
  test("a parent arriving after the jobs removes a retelling's authority ("+ref+")",async()=>{
    for (const text of [revise,withdraw]) {
      const f=history({evidence_root_ids:[ref]},"state_change",text);
      try {
        expect(activeChanges(f.store,f.first.id)).toHaveLength(1);
        expect((await f.style())?.style).toBe(text===withdraw?undefined:"advise");
        f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
        f.memory.retain();
        expect(f.store.one("SELECT content FROM memory_events WHERE id=?",f.other.e.id).content).toBeNull();
        f.event("late","I folded a paper crane.",at(2));
        await f.check();
      } finally {f.store.close()}
    }
  });
}

test("a generated source identity stays independent of a later matching bare ID",async()=>{
  const f=history();
  try {
    f.event("story:other","I folded a paper crane.",at(2),{client_id:"second"});
    expect(activeChanges(f.store,f.first.id)).toHaveLength(1);
    expect((await f.style(2))?.style).toBe("listen");
    expect((await f.style())?.style).toBe("advise");
  } finally {f.store.close()}
});

test("a support closure needs the same original excerpt, roots and complete message as its statement",async()=>{
  for (const issue of ["excerpt","roots","partial"]) {
    const f=history();
    try {
      if (issue==="excerpt") f.store.run("UPDATE memory_supports SET excerpt=? WHERE memory_id=?",old,f.other.id);
      if (issue==="roots") f.store.run("UPDATE memory_supports SET roots_json='[]' WHERE memory_id=?",f.other.id);
      if (issue==="partial") f.store.run("UPDATE memory_events SET metadata_json=? WHERE id=?",
        JSON.stringify({atlas_partial_statement:true}),f.other.e.id);
      await f.check();
    } finally {f.store.close()}
  }
});

test("a change cannot predate its source's own completion at the recorded cutoff",async()=>{
  const f=history();
  try {
    const before=(await f.recall("I feel overwhelmed.",at(6),owner)).recorded_at;
    await Bun.sleep(4);
    f.store.run("UPDATE memory_jobs SET completed_at=? WHERE id=?",new Date().toISOString(),f.other.receipt.job_id);
    await f.check(before);
    expect(activeChanges(f.store,f.first.id)).toHaveLength(1);
    expect((await f.style())?.style).toBe("advise");
  } finally {f.store.close()}
});

test("an owner review removes the authority to close a request at the review cutoff",async()=>{
  const f=history();
  try {
    const before=(await f.recall("I feel overwhelmed.",at(6),owner)).recorded_at;
    await Bun.sleep(4);
    f.memory.reviewAdmission(f.actor,"wren",f.other.receipt.job_id!,f.other.id,1,"execution_content_owner_exclusion");
    await f.check();
    expect(activeChanges(f.store,f.first.id,before)).toHaveLength(1);
    expect((await f.style(6,before))?.style).toBe("advise");
  } finally {f.store.close()}
});

test("a legacy backdated change cannot end a preference before the later owner statement",async()=>{
  const f=history();
  try {
    f.store.run("UPDATE memory_changes SET effective_at=? WHERE target_id=?",at(2),f.first.id);
    expect(activeChanges(f.store,f.first.id)).toEqual([]);
    expect((await f.style(3))?.style).toBe("listen");
    expect((await f.style(4))?.style).toBe("advise");
  } finally {f.store.close()}
});
