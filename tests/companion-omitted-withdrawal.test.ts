import {expect,test} from "bun:test";
import {at,companionFixture,offline} from "./companion-fixture.ts";
import type {MemoryInference} from "../src/inference.ts";

// Authored outcomes exercise the worker without a live provider.
// A negative control can suppress only a matching older request. It cannot
// grant a style, generate an answer or supply a new citation.
const request="Whenever I’m stuck on a crossword, give me one small step.";
const withdrawal="I withdraw my preference for when I’m stuck on a crossword.";
const query="I'm stuck on a crossword.";
const opts={unverified_speaker:false,companion_details:true};
const episode={predicate:"support_preference"};
const omit={...offline,async curate(){return {decisions:[]};}};

// Exercise the first successful job. A retry after a no-claim outcome
// already has a refusal marker and would hide a missed withdrawal here.
for (const mode of ["weak","expired","future","changed_preference","personal_moment"] as const) {
  test("a complete private withdrawal still applies when the first claim is "+mode,async()=>{
    const inference:MemoryInference={
      async embed(){return {model:"disabled",vectors:[]};},
      async curate({event}){
        const predicate=mode==="changed_preference" || mode==="personal_moment" ? mode : "support_preference";
        return {decisions:[{kind:"episode",scope:"agent:wren",subject:"speaker",predicate,
          object:event.content,object_entity:false,valid_from:mode==="future"?at(18):event.occurred_at,
          valid_to:mode==="expired"?at(6):null,confidence:mode==="weak"?.35:.9,
          importance:.7,evidence_event_ids:[event.event_id]}]};
      }};
    const f=companionFixture(":memory:",inference);
    try {
      f.seed("listen",at(1),"When I’m nervous, please listen first.",episode);
      f.seed("other",at(1),request,episode);
      const report="How do I usually want you to respond when I’m nervous?";
      const read=(q:string,extra={})=>f.recall(q,at(8),{...opts,...extra});
      const style=async(extra={})=>(await read("I'm nervous.",extra)).companion?.response.preference?.style;
      const receipt=f.event("cancel","I withdraw my request for when I'm nervous.",at(3));
      const before=await read(report);
      expect(before.agent_context).toContain("You asked me to listen first.");
      expect(await style()).toBe("listen");
      await Bun.sleep(2);
      expect(await f.worker.runOnce()).toBe(true);
      const job=f.store.one("SELECT status,event_pk FROM memory_jobs WHERE id=?",receipt.job_id);
      expect(job.status).toBe("succeeded");
      // A standing withdrawal is not an autobiographical event. Its
      // private veto still takes effect after that proposal is dropped.
      expect(f.store.one("SELECT count(*) n FROM memory_supports WHERE event_pk=?",job.event_pk).n)
        .toBe(mode==="personal_moment"?0:1);
      expect(await style()).toBeUndefined();
      const after=await read(report);
      expect(after.agent_context).toBe("");
      expect(after.companion?.recollections).toBeUndefined();
      expect(after.companion?.response.unverified_recall).toBe(true);
      expect(await style({valid_at:at(2)})).toBe("listen");
      expect(await style({recorded_at:before.recorded_at})).toBe("listen");
      expect((await read(query)).companion?.response.preference?.style).toBe("advise");
      f.remove("cancel");
      expect(await style()).toBe("listen");
      expect((await read(report)).agent_context).toBe(before.agent_context);
      f.event("positive","When I’m nervous, please ask me before giving advice.",at(5));
      expect(await f.worker.runOnce()).toBe(true);
      expect(f.store.one("SELECT status FROM memory_events WHERE event_id='positive'").status).toBe("processed");
      expect(await style()).toBe("listen");
      expect(f.store.one("SELECT count(*) n FROM memory_preference_sources").n).toBe(0);
    } finally {f.store.close();}
  });
}

test("an owner exclusion also retires the private refusal at the review time",async()=>{
  const f=companionFixture(":memory:",{
    async embed(){return {model:"disabled",vectors:[]};},
    async curate({event}){
      return {decisions:[{kind:"episode",scope:"agent:wren",subject:"speaker",predicate:"changed_preference",
        object:event.content,object_entity:false,valid_from:event.occurred_at,valid_to:null,
        confidence:.9,importance:.7,evidence_event_ids:[event.event_id]}]};
    },
  });
  try {
    f.seed("prior",at(1),request,episode);
    const read=(extra={})=>f.recall(query,at(8),{...opts,...extra});
    const receipt=f.event("cancel",withdrawal,at(2));
    expect(await f.worker.runOnce()).toBe(true);
    const first=await read();
    expect(first.companion?.response.preference).toBeUndefined();
    await Bun.sleep(2);
    const row=f.store.one(`SELECT s.memory_id FROM memory_supports s JOIN memory_jobs j ON j.event_pk=s.event_pk
      WHERE j.id=?`,receipt.job_id);
    f.memory.reviewAdmission(f.actor,"wren",receipt.job_id!,row.memory_id,1,"execution_content_owner_exclusion");
    expect((await read()).companion?.response.preference?.style).toBe("advise");
    expect((await read({recorded_at:first.recorded_at})).companion?.response.preference).toBeUndefined();
  } finally {f.store.close();}
});

for (const mode of ["support","other","weak","skip"]) {
  test("a completed withdrawal survives a second "+mode+" decision without changing historical reads",async()=>{
    let second=false;
    const inference:MemoryInference={
      async embed(){return {model:"disabled",vectors:[]};},
      async audit(){return second && mode==="skip" ?
        {choice:"session_context",model:"authored",confidence:1,elapsed_ms:0} : undefined;},
      async curate({event}){
        if (!second) return {decisions:[]};
        return {decisions:[{kind:"episode",scope:"agent:wren",subject:"speaker",
          predicate:mode==="other"?"changed_preference":"support_preference",
          object:event.content,object_entity:false,valid_from:event.occurred_at,valid_to:null,
          confidence:mode==="weak"?.35:.9,importance:.7,evidence_event_ids:[event.event_id]}]};
      }};
    const f=companionFixture(":memory:",inference);
    try {
      f.seed("prior",at(1),request,episode);
      const read=(extra={})=>f.recall(query,at(8),{...opts,...extra});
      const receipt=f.event("cancel",withdrawal,at(2));
      const before=await read();
      await Bun.sleep(2);
      expect(await f.worker.runOnce()).toBe(true);
      const first=await read();
      expect(first.companion?.response.preference).toBeUndefined();
      second=true;
      await Bun.sleep(2);
      const job=f.memory.reprocess(f.actor,"wren",receipt.job_id!,1,"review");
      expect(await f.worker.runOnce()).toBe(true);
      expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",job.job_id).status)
        .toBe(mode==="skip"?"skipped":"succeeded");
      expect((await read({recorded_at:before.recorded_at})).companion?.response.preference?.style).toBe("advise");
      expect((await read({recorded_at:first.recorded_at})).companion?.response.preference).toBeUndefined();
      expect((await read()).companion?.response.preference).toBeUndefined();
      f.remove("cancel");
      expect((await read()).companion?.response.preference?.style).toBe("advise");
    } finally {f.store.close();}
  });
}

test("an unrelated thread stops contributing a withdrawal when a visitor joins it, even after erasure",async()=>{
  const f=companionFixture(":memory:",omit);
  try {
    const style=async()=> (await f.state(query,at(8),opts)).response.preference?.style;
    f.seed("prior",at(1),request,episode);
    f.event("cancel",withdrawal,at(2),{thread_id:"away"});
    expect(await f.worker.runOnce()).toBe(true);
    expect(await style()).toBeUndefined();
    const visitor={thread_id:"away",author_id:"guest"};
    f.event("visit","I am visiting.",at(3),visitor);
    expect(await style()).toBe("advise");
    f.event("visit","",at(4),{...visitor,operation:"delete",revision:2});
    expect(await style()).toBe("advise");
  } finally {f.store.close();}
});

test("a successful private no-claim job honors a scoped withdrawal without learning a claim",async()=>{
  const f=companionFixture(":memory:",omit);
  try {
    f.seed("prior",at(1),request,episode);
    f.seed("other",at(1),"Please be honest whenever I share my illustrations with you.",episode);
    const read=(extra={})=>f.recall(query,at(8),{...opts,...extra});
    const style=async(extra={})=>(await read(extra)).companion?.response.preference?.style;
    expect(await style()).toBe("advise");
    const receipt=f.event("take-back",withdrawal,at(3),{thread_id:"away"});
    const previous=await read();
    expect(previous.companion?.response.preference?.style).toBe("advise");
    await Bun.sleep(2);
    expect(await f.worker.runOnce()).toBe(true);
    const e=f.store.one("SELECT * FROM memory_events WHERE job_id=?",receipt.job_id);
    expect(e.status).toBe("processed");
    expect(f.store.one("SELECT count(*) n FROM memory_supports WHERE event_pk=?",e.id).n).toBe(0);
    expect(f.store.one("SELECT count(*) n FROM memories").n).toBe(2);
    expect(await style()).toBeUndefined();
    expect(await style({recorded_at:previous.recorded_at})).toBe("advise");
    expect(await style({valid_at:at(2)})).toBe("advise");
    expect(await style({conversation_scope:"thread"})).toBe("advise");
    expect((await f.state("What do you think of my illustrations?",at(8),opts)).response.preference?.style).toBe("candid");
    const key=f.store.one("SELECT withdrawal_key FROM memory_preference_sources WHERE event_pk=?",e.id)?.withdrawal_key;
    expect(key).toMatch(/^[a-f0-9]{64}$/);
    const packet=await read();
    expect(JSON.stringify(packet)).not.toContain(key);
    expect(JSON.stringify(packet)).not.toContain(withdrawal);
    expect(JSON.stringify(packet)).not.toContain("take-back");
    const next=f.memory.reprocess(f.actor,"wren",receipt.job_id!,1,"review");
    expect(await style()).toBeUndefined();
    expect(await f.worker.runOnce()).toBe(true);
    expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",next.job_id).status).toBe("succeeded");
    expect(await style()).toBeUndefined();
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(f.store.one("SELECT content FROM memory_events WHERE id=?",e.id).content).toBeNull();
    expect(await style()).toBeUndefined();
    f.remove("take-back");
    expect(f.store.one("SELECT count(*) n FROM memory_preference_sources").n).toBe(0);
    expect(await style()).toBe("advise");
  } finally {f.store.close();}
});

test("a withdrawal omitted from extraction can withhold a report but cannot create an answer",async()=>{
  const f=companionFixture(":memory:",omit);
  const ask="How do I usually want you to respond when I’m nervous?";
  const read=()=>f.recall(ask,at(9),opts);
  try {
    f.seed("listen",at(1),"When I’m nervous, please listen first.",episode);
    expect((await read()).agent_context).toContain("listen first");
    f.event("cancel","I withdraw my request for when I'm nervous.",at(2));
    await f.worker.runOnce();
    expect((await read()).agent_context).toBe("");
    f.event("nothing","When I'm nervous, please ask me before giving advice.",at(4));
    await f.worker.runOnce();
    expect((await read()).agent_context).toBe("");
    f.seed("later",at(5),"When I’m nervous, please ask me before giving advice.",episode);
    expect((await read()).agent_context).toContain("check with you");
    f.remove("later");
    expect((await read()).agent_context).toBe("");
    f.event("cancel","I'm looking at the rain.",at(3),{revision:2});
    expect((await read()).agent_context).toContain("listen first");
  } finally {f.store.close();}
});

test("an omitted positive, unapproved, borrowed, partial or staged message cannot change support",async()=>{
  const f=companionFixture(":memory:",omit);
  try {
    f.seed("prior",at(1),request,episode);
    const cases=[
      [withdrawal,{companion_curation:false}],
      [withdrawal,{metadata:{part_count:2,part_index:0}}],
      [withdrawal,{metadata:{atlas_partial_statement:true}}],
      [withdrawal,{evidence_root_ids:["story:prior"]}],
      [withdrawal,{role:"assistant",author_id:"agent:wren"}],
      ["When I’m stuck on a crossword, ask before giving advice.",{}],
      ["She wrote “"+withdrawal+"”",{}],
      [withdrawal+" That was a rehearsal.",{}],
      ["I love crosswords.",{metadata:{withdrawal_key:"guess",preference_source:true}}],
    ] as const;
    for(const [i,[message,options]] of cases.entries()) {
      f.event("control"+i,message,at(3),options);
      expect(await f.worker.runOnce(),String(i)).toBe(true);
      expect((await f.state(query,at(8),opts)).response.preference?.style,String(i)).toBe("advise");
    }
    expect(f.store.one("SELECT count(*) n FROM memory_preference_sources").n).toBe(0);
  } finally {f.store.close();}
});
