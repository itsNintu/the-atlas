import {expect,test} from "bun:test";
import {validateCandidateAssessments} from "../src/memory-reconciliation.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const ask="When I feel overwhelmed, please ask before offering advice.";
const listen="When I feel overwhelmed, listen first.";
const reword="Please listen first whenever I feel overwhelmed.";
const revised="From now on, when I feel overwhelmed, listen first.";
const switchToAdvice="When I feel overwhelmed, give me practical advice instead of just listening.";
const withdrawAll="I withdraw my request for when I feel overwhelmed.";
const withdrawListening="I withdraw my request for listening when I feel overwhelmed.";
const owner={unverified_speaker:false,companion_details:true};
const cue="I feel overwhelmed.";
const question="How did I ask you to respond when I feel overwhelmed?";

// These scripted assessments exercise the graph lifecycle without
// relying on a provider to choose one particular representation.
function history() {
  let select:(text:string)=>string=()=>"unaffected",start:string|undefined;
  const f=companionFixture(":memory:",{
    async curate({event}){
      return {decisions:[{kind:"episode",scope:"agent:wren",subject:"speaker",predicate:"support_preference",
        object:event.content,object_entity:false,valid_from:start??event.occurred_at,valid_to:null,
        confidence:.9,importance:.6,evidence_event_ids:[event.event_id]}]};
    },
    async reconcile({candidates}){
      const assessments=candidates.map((c:{id:string;object:string;valid_from:string})=>{
        const disposition=select(c.object);
        return {id:c.id,disposition,...(disposition.startsWith("later_")?{effective_at:c.valid_from}:{})};
      });
      return validateCandidateAssessments({assessments},assessments.map((a:{id:string})=>a.id));
    },
    async embed(){return {vectors:[],model:"disabled"}},
  });
  const put=async(id:string,text:string,day:number,script:string|typeof select="unaffected",from=day)=>{
    select=typeof script==="string"?()=>script:script;
    start=at(from);
    const job=f.event(id,text,at(day)).job_id!;
    expect(await f.worker.runOnce()).toBe(true);
    const row=f.store.one(`SELECT j.status,j.error_code,s.memory_id,j.event_pk FROM memory_jobs j
      LEFT JOIN memory_supports s ON s.event_pk=j.event_pk WHERE j.id=?`,job);
    expect(row).toMatchObject({status:"succeeded",error_code:null});
    expect(row.memory_id).toBeString();
    return row;
  };
  const read=async(day:number,recorded_at?:string)=>(await f.state(cue,at(day),{...owner,recorded_at})).response.preference;
  const report=async(day:number,recorded_at?:string)=>(await f.state(question,at(day),{...owner,recorded_at})).recollections?.[0];
  const clock=async()=>(await f.recall(cue,at(6),owner)).recorded_at;
  return {...f,put,read,report,clock};
}

for (const reverse of [false,true]) {
  const order=reverse?"newer first":"older first";
  for (const type of ["state_change","retraction","correction"]) {
    test("a named withdrawal cannot revive an older style or change earlier replies ("+type+", "+order+")",async()=>{
      const f=history();
      try {
        await f.put("first",ask,1);
        if (reverse) await f.put("stop",withdrawListening,4);
        await f.put("revision",revised,2,text=>text===withdrawListening?"later_"+type:"unaffected");
        if (!reverse) await f.put("stop",withdrawListening,4,type);
        expect((await f.read(1))?.style).toBe("ask_first");
        expect((await f.read(3))?.style).toBe("listen");
        expect((await f.report(3))?.source.event_id).toBe("revision");
        expect(await f.read(4)).toBeUndefined();
        expect(await f.report(5)).toBeUndefined();
        f.remove("stop");
        expect((await f.read(5))?.style).toBe("listen");
        f.remove("revision");
        expect((await f.read(5))?.style).toBe("ask_first");
      } finally {f.store.close()}
    });

    test("a positive "+type+" preserves the earlier owner request ("+order+")",async()=>{
      const f=history();
      try {
        await f.put("stored",reverse?switchToAdvice:listen,reverse?4:1);
        await f.put("incoming",reverse?listen:switchToAdvice,reverse?1:4,reverse?"later_"+type:type);
        expect((await f.read(3))?.style).toBe("listen");
        expect((await f.read(4))?.style).toBe("advise");
        f.remove(reverse?"stored":"incoming");
        expect((await f.read(4))?.style).toBe("listen");
      } finally {f.store.close()}
    });
  }
}

for (const words of [listen,reword]) for (const from of [1,5]) {
  test("a renewal stays tied to its own occurrence ("+words+", proposed start "+from+")",async()=>{
    const f=history();
    try {
      const first=await f.put("early",listen,1);
      const before=await f.clock();
      await Bun.sleep(3);
      await f.put("stop",withdrawAll,3,"state_change");
      const stopped=await f.clock();
      await Bun.sleep(3);
      const next=await f.put("again",words,5,text=>text===listen?"duplicate":"unaffected",from);
      expect(first.memory_id===next.memory_id).toBe(words===listen && from===1);
      expect((await f.read(2))?.source.event_id).toBe("early");
      expect(await f.read(4)).toBeUndefined();
      expect((await f.read(6))?.source.event_id).toBe("again");
      expect((await f.read(6,before))?.source.event_id).toBe("early");
      expect(await f.read(6,stopped)).toBeUndefined();
      if (next.memory_id!==first.memory_id)
        expect(f.store.one("SELECT count(*) n FROM memory_changes WHERE target_id=? AND type='state_change'",next.memory_id).n).toBe(0);
      f.remove("again");
      expect(await f.read(6)).toBeUndefined();
      f.remove("stop");
      expect((await f.read(6))?.source.event_id).toBe("early");
    } finally {f.store.close()}
  });
}

test("processing the earlier wording last cannot hide the surviving reworded renewal",async()=>{
  const f=history();
  try {
    await f.put("renew",reword,5,"unaffected",1);
    await f.put("stop",withdrawAll,3);
    await f.put("early",listen,1,text=>text===reword?"duplicate":"unaffected");
    expect((await f.read(2))?.source.event_id).toBe("early");
    expect(await f.read(4)).toBeUndefined();
    expect((await f.read(6))?.source.event_id).toBe("renew");
    f.remove("renew");
    expect(await f.read(6)).toBeUndefined();
  } finally {f.store.close()}
});

test("a named switch cannot inherit a change to a third action through an intermediate revision",async()=>{
  const f=history();
  try {
    const first=await f.put("first",ask,1);
    await f.put("revision",revised,2,"state_change");
    const swap=await f.put("swap",switchToAdvice,4,"state_change");
    expect((await f.read(5))?.style).toBe("advise");
    expect(f.store.one("SELECT count(*) n FROM memory_changes WHERE target_id=? AND event_pk=?",first.memory_id,swap.event_pk).n).toBe(0);
    // Also exercise old graphs that already contain the transitive edge.
    f.store.run("INSERT INTO memory_changes VALUES (?,?,?,?,?,?,?)","legacy",swap.event_pk,first.memory_id,
      swap.memory_id,"state_change",at(4),new Date().toISOString());
    f.remove("revision");
    expect(await f.read(5)).toBeUndefined();
    expect(await f.report(5)).toBeUndefined();
    f.remove("swap");
    expect((await f.read(5))?.style).toBe("ask_first");
  } finally {f.store.close()}
});

for (const reverse of [false,true]) {
  test("a graph decision alone can settle the two owner actions ("+(reverse?"newer":"older")+" first)",async()=>{
    const f=history();
    try {
      await f.put("stored",reverse?listen:ask,reverse?2:1);
      await f.put("incoming",reverse?ask:listen,reverse?1:2,reverse?"later_state_change":"state_change");
      expect((await f.read(1))?.style).toBe("ask_first");
      expect((await f.read(2))?.style).toBe("listen");
      expect((await f.report(3))?.source.event_id).toBe(reverse?"stored":"incoming");
      await f.put("stop",withdrawListening,4,text=>text===listen?"state_change":"unaffected");
      expect(await f.read(4)).toBeUndefined();
      expect(await f.report(5)).toBeUndefined();
      f.remove("stop");
      expect((await f.read(5))?.style).toBe("listen");
      f.remove(reverse?"stored":"incoming");
      expect((await f.read(5))?.style).toBe("ask_first");
    } finally {f.store.close()}
  });
}

const episode={predicate:"support_preference"};
function fillPage(f:ReturnType<typeof history>) {
  f.store.transaction(()=>{
    for (let i=0;i<24;i++) {
      const name="Kai"+String.fromCharCode(97+i);
      f.seed("other-"+i,at(4+i),"When I'm furious with "+name+", please listen before giving advice.",episode);
    }
  });
}

for (const type of ["state_change","correction","retraction"] as const) {
  test("an old text match cannot outlive a "+type+" outside the page",async()=>{
    const f=history();
    try {
      const original=f.seed("old",at(1),ask,episode);
      fillPage(f);
      const before=await f.clock();
      await Bun.sleep(4);
      f.seed("update",at(2),"When I'm nervous, listen first.",{...episode,change:{type,target_ids:[original.id]}});
      expect((await f.read(3))?.style).toBe("listen");
      expect((await f.read(60,before))?.style).toBe("ask_first");
      expect(await f.read(60)).toBeUndefined();
      expect(await f.report(60)).toBeUndefined();
      const renewal=f.seed("renewed",at(40),ask,{...episode,valid_from:at(1)});
      expect(renewal.id).toBe(original.id);
      expect((await f.read(60))?.source.event_id).toBe("renewed");
      f.remove("renewed");
      expect(await f.read(60)).toBeUndefined();
      f.remove("update");
      expect((await f.read(60))?.source.event_id).toBe("old");
    } finally {f.store.close()}
  });
}

for (const reverse of [false,true]) {
  test("a live same-style dispute blocks either side even outside the page ("+(reverse?"later":"earlier")+" match)",async()=>{
    const f=history();
    const alternate="When I'm nervous, listen first.";
    try {
      const a=f.seed("first",at(1),reverse?alternate:listen,episode);
      const before=await f.clock();
      await Bun.sleep(4);
      f.seed("other",at(2),reverse?listen:alternate,{...episode,change:{type:"conflict",target_ids:[a.id]}});
      expect((await f.read(1))?.source.event_id).toBe("first");
      expect((await f.read(3,before))?.source.event_id).toBe("first");
      expect(await f.read(3)).toBeUndefined();
      expect(await f.report(3)).toBeUndefined();
      fillPage(f);
      expect(await f.read(60)).toBeUndefined();
      f.remove(reverse?"first":"other");
      expect((await f.read(60))?.source.event_id).toBe(reverse?"other":"first");
    } finally {f.store.close()}
  });
}

test("a graph change cannot start before the claim attached to its owner statement",async()=>{
  const f=history();
  try {
    const a=f.seed("first",at(1),ask,episode);
    f.seed("other",at(2),listen,{...episode,valid_from:at(3),change:{type:"state_change",target_ids:[a.id]}});
    f.store.run("UPDATE memory_changes SET effective_at=? WHERE target_id=?",at(2),a.id);
    expect((await f.read(2))?.style).toBe("ask_first");
    // Both claims can be active from day 3. The bad edge cannot settle them.
    expect(await f.read(4)).toBeUndefined();
    expect(await f.report(4)).toBeUndefined();
  } finally {f.store.close()}
});

test("an ineligible source cannot borrow private visibility from a later repeat",async()=>{
  const f=history();
  try {
    const a=f.seed("first",at(1),ask,episode);
    const b=f.seed("other",at(2),listen,{...episode,change:{type:"state_change",target_ids:[a.id]}});
    const repeat=f.seed("repeat",at(8),listen,{...episode,valid_from:at(2)});
    expect(repeat.id).toBe(b.id);
    f.store.run("UPDATE memory_event_controls SET visibility='shared' WHERE event_pk=?",b.e.id);
    expect((await f.read(5))?.source.event_id).toBe("first");
    expect((await f.report(5))?.source.event_id).toBe("first");
    expect(await f.read(8)).toBeUndefined();
  } finally {f.store.close()}
});

test("a crowded page still excludes a borrowed or guest-thread change",async()=>{
  for (const borrowed of [false,true]) {
    const f=history();
    try {
      const a=f.seed("first",at(1),ask,episode);
      f.seed("other",at(2),"When I'm nervous, listen first.",{...episode,change:{type:"state_change",target_ids:[a.id]}},
        borrowed?{evidence_root_ids:["story:first"]}:{thread_id:"visited"});
      if (!borrowed) f.event("visitor","I arrived.",at(3),{thread_id:"visited",author_id:"guest"});
      fillPage(f);
      expect((await f.read(60))?.source.event_id).toBe("first");
      expect((await f.state(cue,at(60),{...owner,companion_details:false})).response.preference).toBeUndefined();
    } finally {f.store.close()}
  }
});

test("the withdrawal probe cannot consume a positive change containing a typographic quote",async()=>{
  const f=history();
  try {
    const a=f.seed("first",at(1),ask,episode);
    f.seed("other",at(2),"Please listen first whenever I’m nervous.",{...episode,change:{type:"state_change",target_ids:[a.id]}});
    fillPage(f);
    expect(await f.read(60)).toBeUndefined();
  } finally {f.store.close()}
});

test("deleting a repeat leaves the original event replaced even with a copied support",async()=>{
  const f=history();
  try {
    const first=await f.put("early",ask,1);
    await f.put("replacement",listen,2,"state_change");
    const repeat=await f.put("repeat",ask,5,text=>text===ask?"duplicate":"unaffected");
    expect(repeat.memory_id).not.toBe(first.memory_id);
    expect(f.store.all("SELECT event_pk FROM memory_supports WHERE memory_id=?",repeat.memory_id))
      .toEqual([{event_pk:repeat.event_pk}]);
    f.store.run("INSERT INTO memory_supports SELECT ?,event_pk,roots_json,excerpt FROM memory_supports WHERE memory_id=?",
      repeat.memory_id,first.memory_id);
    expect((await f.read(3))?.style).toBe("listen");
    expect(await f.read(6)).toBeUndefined();
    f.remove("repeat");
    expect((await f.read(6))?.style).toBe("listen");
    expect((await f.report(6))?.source.event_id).toBe("replacement");
  } finally {f.store.close()}
});

test("a second full page of direct changes cannot clear an older text match",async()=>{
  const f=history();
  try {
    const a=f.seed("first",at(1),ask,episode);
    const updates=Array.from({length:25},(_,i)=>"update-"+i);
    f.store.transaction(()=>updates.forEach((id,i)=>
      f.seed(id,at(2,i),"When I'm nervous, listen first.",{...episode,change:{type:"state_change",target_ids:[a.id]}})));
    fillPage(f);
    expect((await f.read(3))?.style).toBe("listen");
    expect(await f.read(60)).toBeUndefined();
    for (const id of updates) f.remove(id);
    expect((await f.read(60))?.source.event_id).toBe("first");
  } finally {f.store.close()}
});

// A wording change can move the replacement in or out of the text
// search. Neither that wording nor unrelated history changes the order
// of the three original statements.
for (const type of ["state_change","correction","retraction"]) {
  for (const words of [listen,"When I'm nervous, listen first."]) {
    test("an exact renewal follows its directly linked "+type+" across pages — "+words,async()=>{
      const f=history();
      try {
        const first=await f.put("first",ask,1);
        await f.put("next",words,2,type);
        const before=await f.clock();
        await Bun.sleep(3);
        const renewal=await f.put("again",ask,40,text=>text===ask?"duplicate":"unaffected",1);
        expect(renewal.memory_id).toBe(first.memory_id);
        expect((await f.read(1))?.source.event_id).toBe("first");
        expect((await f.read(39))?.source.event_id).toBe("next");
        expect((await f.read(60,before))?.source.event_id).toBe("next");
        expect((await f.read(40))?.source.event_id).toBe("again");
        expect((await f.report(60))?.source.event_id).toBe("again");
        fillPage(f);
        expect((await f.read(60))?.source.event_id).toBe("again");
        expect((await f.read(60,before))?.source.event_id).toBe("next");
        // Reports require a complete primary window.
        expect(await f.report(60)).toBeUndefined();
        f.remove("again");
        expect((await f.read(60))?.source.event_id).toBe(words===listen?"next":undefined);
        expect((await f.read(3))?.source.event_id).toBe("next");
      } finally {f.store.close()}
    });
  }
}

for (const reason of ["tie","different interval","no change","dispute","other occurrence","unlinked request"]) {
  test("a repeat with a competing request stays unresolved across pages — "+reason,async()=>{
    const f=history();
    try {
      const first=f.seed("first",at(1),ask,episode);
      const alternate="When I'm nervous, listen first.";
      const next=f.seed("next",at(2),alternate,reason==="no change"?episode:{
        ...episode,change:{type:reason==="dispute"?"conflict":"state_change",target_ids:[first.id]}});
      if (reason==="other occurrence") {
        const copy=f.seed("copy",at(3),alternate,{...episode,valid_from:at(2)});
        expect(copy.id).toBe(next.id);
      }
      if (reason==="unlinked request")
        f.seed("separate",at(3),"When I'm nervous, give me practical advice.",episode);
      const renewed=f.seed("again",at(reason==="tie"?2:40),ask,{...episode,valid_from:at(reason==="different interval"?40:1)});
      expect(renewed.id===first.id).toBe(reason!=="different interval");
      expect(await f.read(60)).toBeUndefined();
      expect(await f.report(60)).toBeUndefined();
      fillPage(f);
      expect(await f.read(60)).toBeUndefined();
    } finally {f.store.close()}
  });
}

test("an intervening dispute and a later revision keep their own authority",async()=>{
  const f=history();
  try {
    const first=f.seed("first",at(1),ask,episode);
    const next=f.seed("next",at(2),"When I'm nervous, listen first.",{
      ...episode,change:{type:"state_change",target_ids:[first.id]}});
    f.seed("dispute",at(3),"When I feel overwhelmed, ask me before giving advice.",{
      ...episode,change:{type:"conflict",target_ids:[next.id]}});
    f.seed("again",at(40),ask,{...episode,valid_from:at(1)});
    expect(await f.read(60)).toBeUndefined();
    f.remove("dispute");
    expect((await f.read(60))?.source.event_id).toBe("again");
    f.seed("latest",at(41),revised,episode);
    expect((await f.read(60))?.source.event_id).toBe("latest");
    f.seed("stop",at(42),withdrawListening,episode);
    expect(await f.read(60)).toBeUndefined();
    fillPage(f);
    expect(await f.read(60)).toBeUndefined();
    expect((await f.read(41))?.source.event_id).toBe("latest");
    expect((await f.read(40))?.source.event_id).toBe("again");
  } finally {f.store.close()}
});

test("withdrawing the renewed action cannot revive the intervening request",async()=>{
  const f=history();
  try {
    const first=f.seed("first",at(1),ask,episode);
    f.seed("next",at(2),listen,{...episode,change:{type:"state_change",target_ids:[first.id]}});
    f.seed("again",at(40),ask,{...episode,valid_from:at(1)});
    f.seed("stop",at(41),"I withdraw my request for you to ask before offering advice when I feel overwhelmed.",episode);
    expect((await f.read(40))?.source.event_id).toBe("again");
    expect(await f.read(41)).toBeUndefined();
    expect(await f.report(60)).toBeUndefined();
    fillPage(f);
    expect(await f.read(60)).toBeUndefined();
    f.remove("stop");
    expect((await f.read(60))?.source.event_id).toBe("again");
  } finally {f.store.close()}
});

for (const reason of ["shared","guest thread"]) {
  test("an ineligible repeat cannot renew the earlier action — "+reason,async()=>{
    const f=history();
    try {
      const first=f.seed("first",at(1),ask,episode);
      f.seed("next",at(2),listen,{...episode,change:{type:"state_change",target_ids:[first.id]}});
      const again=f.seed("again",at(40),ask,{...episode,valid_from:at(1)},{thread_id:"visited"});
      expect(again.id).toBe(first.id);
      if (reason==="shared")
        f.store.run("UPDATE memory_event_controls SET visibility='shared' WHERE event_pk=?",again.e.id);
      else f.event("visitor","I arrived.",at(39),{thread_id:"visited",author_id:"guest"});
      expect((await f.read(60))?.source.event_id).toBe("next");
      expect((await f.report(60))?.source.event_id).toBe("next");
      fillPage(f);
      expect((await f.read(60))?.source.event_id).toBe("next");
    } finally {f.store.close()}
  });
}
