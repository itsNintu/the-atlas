import { expect, test } from "bun:test";
import { episodeSpeaker } from "../src/companion-contract.ts";
import { validateCandidateAssessments } from "../src/memory-reconciliation.ts";
import { canonical, hash, now } from "../src/store.ts";
import { assistant, at, companionFixture } from "./companion-fixture.ts";

const owner = { unverified_speaker:false, companion_details:true };
const query = "Could you remind me what I said about trusting you?";
const trust = { subject:"speaker", predicate:"shared_experience", object:"I trust you with my writing." };
const ferry = { subject:"speaker", predicate:"personal_moment",
  object:"I took the first ferry to the island and folded my ticket into an origami crane." };
const pro = { subject:"night trains", predicate:"agent_favors", object:"we save a night of lodging" };
const con = { subject:"night trains", predicate:"agent_opposes", object:"late boarding excludes early risers" };

// Authored proposals exercise both worker paths. Reconcile matching
// proposals as duplicates whenever the worker offers a comparison.
function history(merge=true) {
  let claim=trust, score=0, start=at(4);
  const offered:string[]=[];
  const f=companionFixture(":memory:",{
    async curate({event}) {
      return {decisions:[{...claim,kind:"episode",scope:"agent:wren",object_entity:false,
        valid_from:start,valid_to:null,confidence:score,importance:.6,evidence_event_ids:[event.event_id]}]};
    },
    reconcile:merge ? async({candidates})=>{
      const assessments=candidates.map((c:{id:string;predicate:string})=>{
        offered.push(c.id);
        return {id:c.id,disposition:c.predicate===claim.predicate ? "duplicate" : "correction"};
      });
      return validateCandidateAssessments({assessments},assessments.map((a:{id:string})=>a.id));
    } : undefined,
    async embed(){return {vectors:[],model:"disabled"};},
  });
  const finish=async(jobId:string)=>{
    expect(await f.worker.runOnce()).toBe(true);
    const job=f.store.one("SELECT status,error_code,event_pk FROM memory_jobs WHERE id=?",jobId);
    expect(job).toMatchObject({status:"succeeded",error_code:null});
    return job.event_pk;
  };
  const tell=async(id:string,day:number,confidence:number,proposal=trust,from=4,tail="")=>{
    claim=proposal; score=confidence; start=at(from);
    const voice=claim===pro || claim===con;
    const content=voice ? "I "+(claim===pro?"favor":"oppose")+" night trains because "+claim.object+"." : claim.object+tail;
    const receipt=f.event(id,content,at(day),voice?assistant:{});
    const source=await finish(receipt.job_id!);
    const rows=f.store.all("SELECT memory_id FROM memory_supports WHERE event_pk=?",source);
    expect(rows).toHaveLength(1);
    return rows[0].memory_id as string;
  };
  const again=async(id:string,confidence:number,proposal=trust,from=4)=>{
    claim=proposal; score=confidence; start=at(from);
    const previous=f.store.one("SELECT job_id FROM memory_events WHERE event_id=?",id);
    const {job_id}=f.memory.reprocess(f.actor,"wren",previous.job_id,1,"review");
    await finish(job_id);
    return job_id;
  };
  const review=async(day=9,recorded_at?:string)=>
    (await f.state(query,at(day),{...owner,recorded_at})).reflection?.observations.map(o=>o.source.event_id);
  return {...f,tell,review,again,finish,offered};
}

for (const weakFirst of [false,true]) {
  const order=weakFirst?"weak first":"strong first";
  test("a clipped experience cannot approve a full weak statement, "+order,async()=>{
    for (const merge of [false,true]) {
      const f=history(merge);
      try {
        const clip=()=>f.tell("clip",4,.9,trust,4," I have a reading tomorrow.");
        const weak=()=>f.tell("weak",4,.2);
        const [a,b]=weakFirst ? [await weak(),await clip()] : [await clip(),await weak()];
        expect(await f.review()).toEqual([]);
        expect(a).not.toBe(b);
        expect(f.offered).toEqual([]);
        const strong=await f.tell("full",5,.5);
        expect(strong).toBe(weakFirst?b:a);
        expect(f.offered).toEqual(merge?[strong]:[]);
        expect(await f.review(4)).toEqual([]);
        expect(await f.review()).toEqual(["full"]);
        f.remove("full");
        expect(await f.review()).toEqual([]);
      } finally { f.store.close(); }
    }
  });

  test("a duplicate cannot transfer evidence or retire a stronger claim, "+order,async()=>{
    for (const from of [4,5]) {
      const f=history();
      try {
        const strong=()=>f.tell("strong",4,.5);
        const weak=()=>f.tell("weak",5,.49,trust,from);
        if (weakFirst) { await weak(); await strong(); }
        else { await strong(); await weak(); }
        expect(await f.review()).toEqual(["strong"]);
        expect(f.offered).toEqual([]);
        expect(f.store.one("SELECT count(*) n FROM memory_supports").n).toBe(2);
        expect(f.store.one("SELECT count(*) n FROM memory_changes").n).toBe(0);
        f.remove("strong");
        expect(await f.review()).toEqual([]);
      } finally { f.store.close(); }
    }
  });

  test("existing personal moments reuse a compatible ID only, "+order,async()=>{
    const f=history();
    try {
      const first=await f.tell("first",4,weakFirst ? .49 : .9,ferry);
      const m=f.store.one("SELECT * FROM memories WHERE id=?",first);
      const e=f.store.one("SELECT * FROM memory_events WHERE event_id='first'");
      const legacy=hash(canonical({subject:m.subject_id,predicate:m.predicate,object:m.object,
        speaker:episodeSpeaker(e),object_entity:false,kind:"episode",valid_from:at(4),valid_to:null,derived_from:[]}));
      f.store.run("UPDATE memories SET fingerprint=? WHERE id=?",legacy,first);
      const second=await f.tell("second",5,weakFirst ? .5 : .2,ferry);
      expect(second).not.toBe(first);
      expect(await f.tell("repeat",6,weakFirst ? .1 : .5,ferry)).toBe(first);
      const read=async()=>(await f.state("What did I tell you about the first ferry to the island?",at(7),owner))
        .recollections?.map(r=>r.source.memory_id);
      expect(await read()).toEqual([weakFirst?second:first]);
      f.remove(weakFirst?"second":"first");
      if (!weakFirst) f.remove("repeat");
      expect(await read()).toBeUndefined();
    } finally { f.store.close(); }
  });
}

test("an assistant view changes on a strong correction and returns when that correction is deleted",async()=>{
  const f=history();
  try {
    const read=async()=>(await f.state("What do you think about night trains?",at(8),owner))
      .opinions.map(o=>o.basis[0].source.event_id);
    await f.tell("weak",4,.25,pro);
    const approved=await f.tell("approved",5,.9,pro);
    await f.tell("doubt",6,.49,con,6);
    expect(await read()).toEqual(["approved"]);
    await f.tell("change",7,.5,con,6);
    expect(f.offered).toEqual([approved]);
    expect(await read()).toEqual(["change"]);
    f.remove("change");
    expect(await read()).toEqual(["approved"]);
  } finally { f.store.close(); }
});

test("a single-pass curator cannot attach a weak correction to an approved episode",()=>{
  const f=companionFixture();
  try {
    const prior=f.seed("first",at(4),trust.object);
    const next=f.seed("second",at(6),"I don't trust you anymore.",{confidence:.49});
    const validate=(confidence:number)=>f.worker.validate([{...next.decision,confidence,
      change:{type:"correction",target_ids:[prior.id]}}],next.e,["agent:wren"],
      [{...prior.decision,id:prior.id,supports:[prior.e]}]);
    expect(()=>validate(.49)).toThrow("A weak episode cannot change another claim");
    expect(()=>validate(.5)).not.toThrow();
  } finally { f.store.close(); }
});

// Keep successive successful decisions apart even on a fast in-memory store.
async function cutoff() {
  const time=now();
  await Bun.sleep(4);
  return time;
}

for (const merge of [false,true]) {
  test("reprocessing a weak account cannot backdate its approval, reconciliation "+merge,async()=>{
    const f=history(merge);
    try {
      const id=await f.tell("clip",4,.9,trust,4," I have a reading tomorrow.");
      await f.tell("full",5,.2);
      const weak=await cutoff();
      const approved=await f.again("full",.5);
      const beforeReview=await cutoff();
      await f.again("full",.8);
      expect(await f.review(9,weak)).toEqual([]);
      expect(await f.review(9,beforeReview)).toEqual(["full"]);
      const witness=()=>f.store.one(`SELECT approval_job_id FROM memory_request_witnesses w
        JOIN memory_events e ON e.id=w.event_pk WHERE w.memory_id=? AND e.event_id='full'`,id);
      expect(witness()?.approval_job_id).toBe(approved);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(await f.review(9,weak)).toEqual([]);
      expect(await f.review()).toEqual(["full"]);
      f.remove("full");
      expect(witness()).toBeNull();
      expect(await f.review(9,beforeReview)).toEqual([]);
    } finally { f.store.close(); }
  });
}

test("a later duplicate cannot move an approval to an earlier recorded time",async()=>{
  const f=history();
  try {
    const first=await f.tell("clip",4,.9,trust,4," I have a reading tomorrow.");
    await f.tell("full",5,.2,trust,5);
    const weak=await cutoff();
    const job=await f.again("full",.9,trust,5);
    // The repeated wording cannot transfer a full witness to the
    // earlier interval, even if a later job chooses that claim again.
    expect(await f.tell("another",6,.8,trust,4," I am still nervous.")).toBe(first);
    expect(await f.review(9,weak)).toEqual([]);
    expect(await f.review()).toEqual(["full"]);
    expect(f.store.all(`SELECT m.valid_from,e.event_id FROM memory_request_witnesses w
      JOIN memories m ON m.id=w.memory_id JOIN memory_events e ON e.id=w.event_pk
      WHERE w.approval_job_id=?`,job)).toEqual([{valid_from:at(5),event_id:"full"}]);
    expect(f.store.one("SELECT count(*) n FROM memory_supports WHERE memory_id=?",first).n).toBe(2);
    f.remove("full");
    expect(await f.review()).toEqual([]);
  } finally { f.store.close(); }
});

test("a newly accepted repeat and a legacy source each need their own successful job",async()=>{
  const f=history();
  try {
    const claim=await f.tell("clip",4,.9,trust,4," I have a reading tomorrow.");
    const event=f.event("full",trust.object,at(5));
    const pending=await cutoff();
    await f.finish(event.job_id!);
    const approved=await cutoff();
    expect(await f.review(9,pending)).toEqual([]);
    expect(await f.review(9,approved)).toEqual(["full"]);
    // Legacy stores have no job link for this pair. Keep the historical
    // claim and successful event completion without guessing an approval.
    f.store.run("DELETE FROM memory_request_witnesses WHERE memory_id=?",claim);
    await f.again("full",.9);
    expect(f.store.one("SELECT count(*) n FROM memory_request_witnesses").n).toBe(0);
    expect(await f.review(9,pending)).toEqual([]);
    expect(await f.review(9,approved)).toEqual(["full"]);
  } finally { f.store.close(); }
});

test("an assistant statement needs its own approval in this conversation",async()=>{
  const f=history();
  try {
    const read=async(recorded_at?:string)=>(await f.state("What do you think about night trains?",at(8),
      {...owner,recorded_at,conversation_scope:"thread"})).opinions.map(o=>o.basis[0].source.event_id);
    const other=f.seed("other",at(4),"I favor night trains because "+pro.object+".",pro,{...assistant,thread_id:"away"});
    await f.tell("home",5,.2,pro);
    const weak=await cutoff();
    const approved=await f.again("home",.5,pro);
    expect(await read(weak)).toEqual([]);
    expect(await read()).toEqual(["home"]);
    f.store.run("UPDATE memory_request_witnesses SET approval_job_id=? WHERE approval_job_id=?",other.receipt.job_id,approved);
    expect(await read()).toEqual([]);
  } finally { f.store.close(); }
});

test("a later approval cannot retrospectively remove a prior project checkpoint",async()=>{
  const f=history(false);
  try {
    const changed={...ferry,object:"I replaced both chains yesterday."};
    const started={...ferry,object:"I still need to replace both chains on my porch swing."};
    const read=async(recorded_at?:string)=>(await f.state("Where did I leave off with the porch swing?",at(9),
      {...owner,recorded_at})).recollections?.map(r=>r.source.event_id);
    await f.tell("old",1,.9,changed,1);
    await f.tell("project",2,.9,started,2);
    await f.tell("later",5,.2,changed,1);
    const weak=await cutoff();
    expect(await read(weak)).toEqual(["project"]);
    await f.again("later",.9,changed,1);
    expect(await read(weak)).toEqual(["project"]);
    expect(await read()).toBeUndefined();
  } finally { f.store.close(); }
});

test("a retained prompt can verify an earlier reaction only after its own approval",async()=>{
  const f=history(false);
  try {
    const prompt={...trust,object:"I feel safe talking to you."};
    const read=async(recorded_at?:string)=>(await f.state("How have your feelings about me changed?",at(9),
      {...owner,recorded_at})).reflection?.observations.map(o=>o.source.event_id);
    await f.tell("first",4,.9,prompt);
    await f.tell("prompt",5,.2,prompt);
    f.seed("answer",at(6),"I'm worried about you.",{},assistant);
    const weak=await cutoff();
    await f.again("prompt",.9,prompt);
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(await read(weak)).toEqual([]);
    expect(await read()).toEqual(["answer"]);
  } finally { f.store.close(); }
});
