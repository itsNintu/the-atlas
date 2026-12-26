import {expect,test} from "bun:test";
import {episodeSpeaker} from "../src/companion-contract.ts";
import {canonical,hash} from "../src/store.ts";
import {validateCandidateAssessments} from "../src/memory-reconciliation.ts";
import {at,companionFixture} from "./companion-fixture.ts";
import {activeChanges} from "../src/memory-truth.ts";

const owner={unverified_speaker:false,companion_details:true};
const episode={subject:"speaker",predicate:"support_preference"};
const listen="When I feel overwhelmed, listen first.";
const change="When I feel overwhelmed, give me practical advice instead of just listening.";
const withdraw="I withdraw my request for when I feel overwhelmed.";
type Fixture=ReturnType<typeof companionFixture>;
const read=async(f:Fixture,day=7)=>(await f.state("I feel overwhelmed.",at(day),owner)).response.preference;

// A low score can leave an inspectable episode. It cannot supply a
// response style or attach a change to another standing instruction.
function history(confidence:number) {
  const supplied:string[]=[];
  const f=companionFixture(":memory:",{
    async curate({event}){
      return {decisions:[{kind:"episode",scope:"agent:wren",...episode,object:event.content,
        object_entity:false,valid_from:event.occurred_at,valid_to:null,
        confidence:event.content===listen ? .9 : confidence,importance:.6,evidence_event_ids:[event.event_id]}]};
    },
    async reconcile({candidates}){
      const assessments=candidates.map((c:{id:string;object:string;authority:{later:boolean}})=>{
        supplied.push(c.object);
        return c.authority.later ? {id:c.id,disposition:"later_state_change",effective_at:at(4)} :
          {id:c.id,disposition:"state_change"};
      });
      return validateCandidateAssessments({assessments},assessments.map((a:{id:string})=>a.id));
    },
    async embed(){return {vectors:[],model:"disabled"}},
  });
  const submit=async(text:string)=>{
    const job=f.event(text===listen?"early":"late",text,at(text===listen?1:4)).job_id!;
    expect(await f.worker.runOnce()).toBe(true);
    expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",job).status).toBe("succeeded");
  };
  return {...f,submit,supplied};
}

for (const reverse of [false,true]) {
  const order=reverse?"newer first":"older first";
  test("a positive change needs the same confidence as a request ("+order+")",async()=>{
    for (const score of [.49,.5]) {
      const f=history(score);
      try {
        for (const source of reverse?[change,listen]:[listen,change]) await f.submit(source);
        expect(f.supplied).toEqual(score<.5?[]:[reverse?change:listen]);
        expect(f.store.one("SELECT count(*) n FROM memories").n).toBe(2);
        expect(f.store.one("SELECT count(*) n FROM memory_changes").n).toBe(score<.5?0:1);
        expect((await read(f,2))?.style).toBe("listen");
        expect((await read(f))?.style).toBe(score<.5?"listen":"advise");
        f.remove("late");
        expect((await read(f))?.style).toBe("listen");
      } finally {f.store.close()}
    }
  });

  test("an original weak withdrawal can still veto the request ("+order+")",async()=>{
    const f=history(.35);
    try {
      for (const source of reverse?[withdraw,listen]:[listen,withdraw]) await f.submit(source);
      expect(f.store.one("SELECT count(*) n FROM memory_preference_sources").n).toBe(1);
      expect((await read(f,2))?.style).toBe("listen");
      expect(await read(f)).toBeUndefined();
      f.remove("late");
      expect((await read(f))?.style).toBe("listen");
    } finally {f.store.close()}
  });
}

// Install the old key on a real memory. Existing rows must retain their
// own IDs and keep accepting equivalent requests on the same side of .5.
function legacy(f:Fixture,row:ReturnType<Fixture["seed"]>) {
  const claim=f.store.one("SELECT * FROM memories WHERE id=?",row.id);
  const old=hash(canonical({subject:claim.subject_id,predicate:claim.predicate,object:claim.object,
    speaker:episodeSpeaker(row.e),object_entity:false,kind:"episode",valid_from:at(1),valid_to:null,derived_from:[]}));
  f.store.run("UPDATE memories SET fingerprint=? WHERE id=?",old,row.id);
}

for (const existing of [false,true]) for (const reverse of [false,true]) {
  test((existing?"existing":"new")+" IDs separate weak and approved statements ("+(reverse?"newer first":"older first")+")",async()=>{
    for (const weakFirst of [true,false]) {
      const f=companionFixture();
      try {
        const put=(day:number,id:string,confidence:number)=>f.seed(id,at(day),listen,{...episode,valid_from:at(1),confidence});
        const seed=(day:number)=>put(day,"s"+day,(day===1)===weakFirst ? .35 : .9);
        const first=seed(reverse?5:1);
        if (existing) legacy(f,first);
        f.seed("stop",at(3),withdraw,episode);
        const second=seed(reverse?1:5);
        expect(first.id).not.toBe(second.id);
        const [weak,strong]=weakFirst===reverse?[second,first]:[first,second];
        expect((await read(f,2))?.source.event_id).toBe(weakFirst?undefined:"s1");
        expect(await read(f,4)).toBeUndefined();
        expect((await read(f))?.source.event_id).toBe(weakFirst?"s5":undefined);
        expect(put(8,"weak",.49).id).toBe(weak.id);
        expect(put(9,"strong",.5).id).toBe(strong.id);
        expect((await read(f,10))?.source.event_id).toBe("strong");
        f.remove("strong");
        f.remove(strong.e.event_id);
        expect(await read(f,10)).toBeUndefined();
        expect(f.store.one("SELECT confidence FROM memories WHERE id=?",weak.id).confidence).toBe(.35);
      } finally {f.store.close()}
    }
  });
}

test("a legacy low-confidence change cannot close an eligible request",async()=>{
  const f=companionFixture();
  try {
    const first=f.seed("first",at(1),listen,episode);
    const weak=f.seed("weak",at(4),change,{...episode,confidence:.49,
      change:{type:"state_change",target_ids:[first.id]}});
    expect(activeChanges(f.store,first.id)).toEqual([]);
    expect((await read(f))?.style).toBe("listen");
    expect(()=>f.worker.validate([weak.decision],weak.e,["agent:wren"],
      [{...first.decision,id:first.id,supports:[first.e]}])).toThrow("A support change needs");
  } finally {f.store.close()}
});

test("confidence does not split ordinary private episodes",()=>{
  const f=companionFixture();
  try {
    const claim={predicate:"journey",valid_from:at(1)};
    const text="I folded my ticket into a paper crane on the morning ferry.";
    const first=f.seed("first",at(1),text,{...claim,confidence:.49});
    expect(f.seed("again",at(4),text,{...claim,confidence:.9}).id).toBe(first.id);
  } finally {f.store.close()}
});
