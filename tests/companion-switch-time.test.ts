import {expect,test} from "bun:test";
import {validateCandidateAssessments} from "../src/memory-reconciliation.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const episode={subject:"speaker",predicate:"support_preference"};
const owner={unverified_speaker:false,companion_details:true};
const earlier="When I feel overwhelmed, listen first.";
const later="When I feel overwhelmed, give me practical advice instead of just listening.";

// Exercise the real job and audit paths with explicitly authored proposals.
// The two messages occur on days 1 and 4, whichever job runs first.
function history(reverse:boolean,proposed:string) {
  const f=companionFixture(":memory:",{
    async curate({event}){
      return {decisions:[{kind:"episode",scope:"agent:wren",...episode,object:event.content,
        object_entity:false,valid_from:reverse ? event.occurred_at : proposed,valid_to:null,
        confidence:.9,importance:.6,evidence_event_ids:[event.event_id]}]};
    },
    async reconcile({candidates}) {
      const assessments=candidates.map((c:{id:string;object:string})=>
        c.object!==later && reverse ? {id:c.id,disposition:"duplicate"} :
        reverse ? {id:c.id,disposition:"later_state_change",effective_at:proposed} :
          {id:c.id,disposition:"state_change"});
      return validateCandidateAssessments({assessments},assessments.map((a:{id:string})=>a.id));
    },
    async embed(){return {vectors:[],model:"disabled"}},
  });
  const submit=async(accepted:boolean)=>{
    const job=f.event("incoming",reverse ? earlier : later,at(reverse ? 1 : 4)).job_id!;
    expect(await f.worker.runOnce()).toBe(true);
    expect(f.store.one("SELECT status,error_code FROM memory_jobs WHERE id=?",job)).toEqual(accepted
      ? {status:"succeeded",error_code:null} : {status:"retry",error_code:"curator_time_violation"});
    expect(f.store.all(`SELECT c.type,c.effective_at,e.event_id FROM memory_changes c
      JOIN memory_events e ON e.id=c.event_pk`)).toEqual(accepted
      ? [{type:"state_change",effective_at:at(4),event_id:reverse?"stored":"incoming"}] : []);
    if (!accepted) {
      expect(f.store.one("SELECT count(*) n FROM memory_reconciliations WHERE job_id=?",job).n).toBe(0);
      expect(f.store.one(`SELECT count(*) n FROM memory_supports s JOIN memory_events e ON e.id=s.event_pk
        WHERE e.event_id='incoming'`).n).toBe(0);
    }
  };
  const read=async(day:number)=>(await f.state("I feel overwhelmed.",at(day),owner)).response.preference?.style;
  return {...f,submit,read};
}

for (const reverse of [false,true]) {
  const order=reverse?"newer first":"older first";
  test("a proposed date cannot move a change in support before or after its source ("+order+")",async()=>{
    for (const proposed of [at(1),at(2),at(4,11),at(4,13),at(5)]) {
      const f=history(reverse,proposed);
      try {
        f.seed("stored",at(reverse?4:1),reverse?later:earlier,episode);
        await f.submit(false);
        expect(await f.read(3)).toBe(reverse ? undefined : "listen");
        expect(await f.read(4)).toBe(reverse ? "advise" : "listen");
      } finally {f.store.close()}
    }
  });

  test("a supported date preserves both sides of a change after raw expiry ("+order+")",async()=>{
    const f=history(reverse,at(4).replace(".000Z","Z"));
    try {
      f.seed("stored",at(reverse?4:1),reverse?later:earlier,episode);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stored'").content).toBeNull();
      await f.submit(true);
      expect(await f.read(3)).toBe("listen");
      expect(await f.read(4)).toBe("advise");
      f.remove(reverse?"stored":"incoming");
      expect(await f.read(4)).toBe("listen");
    } finally {f.store.close()}
  });
}

test("a repeated switch uses its first later occurrence",async()=>{
  for (const proposed of [2,4,6]) {
    const f=history(true,at(proposed));
    try {
      const claim={...episode,valid_from:at(2)};
      const repeat=f.seed("repeat",at(6),later,claim);
      expect(f.seed("stored",at(4),later,claim).id).toBe(repeat.id);
      await f.submit(proposed===4);
      expect(await f.read(3)).toBe(proposed===4?"listen":undefined);
      expect(await f.read(4)).toBe("advise");
      if (proposed===4) {
        f.remove("stored");
        expect(await f.read(5)).toBe("listen");
        expect(await f.read(6)).toBe("advise");
      }
    } finally {f.store.close()}
  }
});

test("a later state change cannot close an incoming claim repeated at or after that change",async()=>{
  for (const day of [2,4,6]) {
    const f=history(true,at(4));
    try {
      f.seed("stored",at(4),later,episode);
      f.seed("repeat",at(day),earlier,{...episode,valid_from:at(1)});
      await f.submit(day<4);
      expect(await f.read(3)).toBe(day<4?"listen":undefined);
      expect(await f.read(6)).toBe(day<4?"advise":undefined);
    } finally {f.store.close()}
  }
});

test("a later request must be active at the stated change",async()=>{
  for (const bounds of [{valid_from:at(5)},{valid_from:at(2),valid_to:at(4)}]) {
    const f=history(true,at(4));
    try {
      f.seed("stored",at(4),later,{...episode,...bounds});
      await f.submit(false);
      expect(await f.read(4)).toBeUndefined();
    } finally {f.store.close()}
  }
});

test("a later replacement cannot retire an equivalent wording that also follows the change",async()=>{
  const f=history(true,at(4));
  try {
    f.seed("stored",at(4),later,episode);
    f.seed("equivalent",at(5),"Whenever I feel overwhelmed, please listen first.",{...episode,valid_from:at(1)});
    await f.submit(false);
    expect(await f.read(4)).toBe("advise");
    expect(await f.read(5)).toBeUndefined();
  } finally {f.store.close()}
});

test("a direct state change must use the same date as its owner statement",()=>{
  const f=companionFixture();
  try {
    const old=f.seed("old",at(1),earlier,episode);
    const change=f.seed("change",at(4),later,episode);
    const candidates=[{id:old.id,...old.decision,supports:[old.e]}];
    const check=(day:number)=>f.worker.validate([{...change.decision,valid_from:at(day),
      change:{type:"state_change",target_ids:[old.id]}}],change.e,["agent:wren"],candidates);
    expect(()=>check(2)).toThrow("A support change must take effect");
    expect(()=>check(5)).toThrow("A support change must take effect");
    expect(()=>check(4)).not.toThrow();
  } finally {f.store.close()}
});
