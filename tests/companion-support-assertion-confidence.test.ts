import {expect,test} from "bun:test";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {canonical,hash,Store} from "../src/store.ts";
import {Memory} from "../src/memory.ts";
import {SCHEMA_VERSION} from "../src/schema.ts";
import {MIGRATION_TABLES,finalizeMigration,importMigrationBatch,migrationManifest} from "../src/migration.ts";
import {resetDerivedBrain} from "../src/derived-reset.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";
import {validateCandidateAssessments} from "../src/memory-reconciliation.ts";

const owner={unverified_speaker:false,companion_details:true};
const request="When I feel overwhelmed, listen first.";
const withdrawal="I withdraw my request for when I feel overwhelmed.";
const query="I feel overwhelmed.";
const report="How did I ask you to respond when I feel overwhelmed?";
const ordinary={kind:"assertion" as const,subject:"Alex",predicate:"requests",object:"a listening response",valid_from:at(1)};
const episode={kind:"episode" as const,subject:"speaker",predicate:"support_preference",object:request,valid_from:at(1)};

// The same owner, fact and interval can legitimately reuse a graph ID.
// The score and completion associated with each utterance can differ.
function history(claim:typeof ordinary|typeof episode=ordinary,merge=false) {
  let confidence:number|undefined;
  const f=companionFixture(":memory:",{
    async curate({event}){
      return {decisions:confidence===undefined ? [] : [{...claim,scope:"agent:wren",object_entity:false,
        valid_to:null,confidence,importance:.6,evidence_event_ids:[event.event_id]}]};
    },
    reconcile:merge ? async({candidates})=>{
      const assessments=candidates.map((c:{id:string})=>({id:c.id,disposition:"duplicate"}));
      return validateCandidateAssessments({assessments},assessments.map((a:{id:string})=>a.id));
    } : undefined,
    async embed(){return {vectors:[],model:"disabled"}},
  });
  const finish=async(job:string,score?:number)=>{
    confidence=score;
    expect(await f.worker.runOnce()).toBe(true);
    const row=f.store.one("SELECT status,error_code,event_pk FROM memory_jobs WHERE id=?",job);
    expect(row).toMatchObject({status:"succeeded",error_code:null});
    const claims=f.store.all("SELECT memory_id FROM memory_supports WHERE event_pk=?",row.event_pk);
    if (score!==undefined) expect(claims.length).toBeGreaterThan(0);
    return {job,...row,memory_id:claims.length===1 ? claims[0].memory_id : undefined};
  };
  const submit=(id:string,day:number,score?:number)=>
    finish(f.event(id,id==="stop"?withdrawal:request,at(day)).job_id!,score);
  const again=(job:string,score?:number)=>finish(f.memory.reprocess(f.actor,"wren",job,1,"review").job_id,score);
  const read=async(recorded_at?:string,day=9)=>
    (await f.state(query,at(day),{...owner,recorded_at})).response.preference?.source.event_id;
  const ask=async(recorded_at?:string)=>
    (await f.state(report,at(9),{...owner,recorded_at})).recollections?.[0]?.source.event_id;
  const cutoff=async()=>{
    const recorded=(await f.recall(query,at(9),owner)).recorded_at;
    await Bun.sleep(4);
    return recorded;
  };
  return {...f,submit,again,read,ask,cutoff};
}

for (const merge of [false,true]) for (const weakFirst of [false,true]) {
  test("ordinary approval belongs to its own statement — "+(weakFirst?"weak":"strong")+" first, merge "+merge,async()=>{
    const f=history(ordinary,merge);
    try {
      const first=await f.submit("first",1,weakFirst ? .49 : .9);
      const initial=weakFirst?undefined:"first";
      expect(await f.read()).toBe(initial);
      const before=await f.cutoff();
      await f.submit("stop",3);
      expect(await f.read()).toBeUndefined();
      const stopped=await f.cutoff();
      const second=await f.submit("later",5,weakFirst ? .5 : .49);
      expect(second.memory_id).toBe(first.memory_id);
      expect(f.store.one("SELECT count(*) n FROM memories").n).toBe(1);
      expect(f.store.one("SELECT count(*) n FROM memory_supports WHERE memory_id=?",first.memory_id).n).toBe(2);
      expect(await f.read()).toBe(weakFirst?"later":undefined);
      expect(await f.read(undefined,2)).toBe(initial);
      expect(await f.read(before)).toBe(initial);
      expect(await f.read(stopped)).toBeUndefined();
      expect(await f.ask()).toBeUndefined();
      f.remove("later");
      expect(await f.read()).toBeUndefined();
      f.remove("stop");
      expect(await f.read()).toBe(initial);
    } finally {f.store.close()}
  });
}

for (const claim of [ordinary,episode]) for (const previous of [undefined,.45]) {
  test("an "+claim.kind+" renewal has its own completion after a "+(previous?"weak":"claim-free")+" job",async()=>{
    const f=history(claim);
    try {
      const first=await f.submit("first",1,.9);
      await f.submit("stop",3);
      const event=await f.submit("later",5,previous);
      const before=await f.cutoff();
      const approval=await f.again(event.job,.9);
      expect((await f.state(query,at(9),owner)).response.preference?.source)
        .toMatchObject({memory_id:first.memory_id,event_id:"later"});
      expect(await f.read(before)).toBeUndefined();
      expect(await f.ask(before)).toBeUndefined();
      const approved=await f.cutoff();
      await f.again(approval.job);
      expect(await f.read(before)).toBeUndefined();
      expect(await f.read(approved)).toBe("later");
      expect(await f.read()).toBe("later");
      expect(await f.ask()).toBe(claim===episode?"later":undefined);
      f.remove("later");
      expect(await f.read()).toBeUndefined();
      expect(await f.read(approved)).toBeUndefined();
    } finally {f.store.close()}
  });
}

for (const predicate of ["requests","asks","asks wren","prefer","prefers when flustered"]) {
  test("private repetitions keep eligibility through raw expiry and crowding — "+predicate,async()=>{
    const f=history();
    try {
      const claim={...ordinary,predicate};
      const first=f.seed("first",at(1),request,{...claim,confidence:.49});
      const second=f.seed("second",at(2),request,{...claim,confidence:.5});
      expect(first.id).toBe(second.id);
      for (let i=0;i<15;i++)
        f.seed("weak"+i,at(4,i),request,{...claim,confidence:.1});
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE id=?",second.e.id).content).toBeNull();
      expect(await f.read()).toBe("second");
      expect(await f.ask()).toBeUndefined();
      f.remove("second");
      expect(await f.read()).toBeUndefined();
    } finally {f.store.close()}
  });
}

test("a copied support cannot gain a standing instruction from a different assertion",async()=>{
  const f=history();
  try {
    const weak=f.seed("later",at(5),request,{...ordinary,confidence:.49});
    const strong=f.seed("first",at(1),request,{...ordinary,object:"listen before advising"});
    // Both assertions can already share a direct witness from an older
    // store. The copy must neither revoke it nor approve the weak repeat.
    const id=f.worker.apply(strong.e,{...strong.decision,object:ordinary.object,confidence:.49},
      undefined,"disabled",f.memory.authorize(f.actor,"wren"));
    expect(id).toBe(weak.id);
    f.store.run("DELETE FROM memory_request_witnesses WHERE memory_id=?",strong.id);
    f.worker.applyReconciliation({id:strong.receipt.job_id},strong.e,strong.id,
      {index:0,duplicate_ids:[weak.id]},[{id:weak.id,object:ordinary.object}]);
    expect(f.store.one("SELECT COUNT(*) n FROM memory_supports WHERE memory_id=?",strong.id).n).toBe(2);
    expect(f.store.all("SELECT event_pk,approval_job_id FROM memory_request_witnesses WHERE memory_id=?",strong.id))
      .toEqual([{event_pk:weak.e.id,approval_job_id:null}]);
    expect(await f.read()).toBe("first");
    await f.submit("stop",3);
    expect(await f.read()).toBeUndefined();
    f.remove("first");
    expect(await f.read()).toBeUndefined();
  } finally {f.store.close()}
});

test("ordinary approvals keep the original audience, competing statements and current grants",async()=>{
  const f=history();
  try {
    const first=f.seed("weak",at(1),request,{...ordinary,confidence:.1});
    const later=f.seed("own",at(4),request,ordinary,{thread_id:"private"});
    expect(first.id).toBe(later.id);
    expect(await f.read()).toBe("own");
    for(const opts of [{withhold_history:true},{companion_details:false},{conversation_scope:"thread"},
        {unverified_speaker:true,conversation_scope:"thread"},{reply_style:"task"},{token_budget:1}])
      expect((await f.state(query,at(9),{...owner,...opts})).response.preference).toBeUndefined();
    const today=await f.state(query+" For today, please suggest one thing I can do now.",at(9),owner);
    expect(today.response.posture).toBe("advise");
    expect(today.response.preference).toBeUndefined();
    const other="When I feel overwhelmed, give me practical advice.";
    f.seed("competing",at(4),other,{predicate:"support_preference"});
    expect(await f.read()).toBeUndefined();
    expect(await f.ask()).toBeUndefined();
    f.remove("competing");
    expect(await f.read()).toBe("own");
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    await expect(f.read()).rejects.toMatchObject({status:403,code:"memory_grant_required"});
    f.store.run("INSERT INTO memory_grants VALUES (?,'agent:wren','read')",f.actor.id);
    expect(await f.read()).toBe("own");
    f.event("visitor","Hello.",at(6),{author_id:"guest",thread_id:"private"});
    expect(await f.read()).toBeUndefined();
    expect((await f.recall(query,at(9),owner)).agent_context).not.toContain("Standing preference");
  } finally {f.store.close()}
});

test("a job on another event cannot supply the approval missing on this assertion",async()=>{
  const f=history();
  try {
    const first=await f.submit("first",1,.9);
    await f.submit("stop",3);
    const next=await f.submit("later",4,.49);
    f.store.run("UPDATE memory_request_witnesses SET approval_job_id=? WHERE event_pk=?",first.job,next.event_pk);
    expect(await f.read()).toBeUndefined();
    expect(await f.read(undefined,2)).toBe("first");
  } finally {f.store.close()}
});

test("a new approval of the copied assertion takes effect only after its direct job",async()=>{
  const f=history();
  try {
    const weak=f.seed("later",at(5),request,{...ordinary,confidence:.49,object:"hear me out"});
    const other=f.seed("first",at(1),request,ordinary);
    f.worker.applyReconciliation({id:other.receipt.job_id},other.e,other.id,
      {index:0,duplicate_ids:[weak.id]},[{id:weak.id,object:weak.decision.object}]);
    await f.submit("stop",3);
    expect(await f.read()).toBeUndefined();
    const before=await f.cutoff();
    await f.again(weak.receipt.job_id!,.9);
    expect(await f.read()).toBe("later");
    expect(await f.read(before)).toBeUndefined();
    f.remove("later");
    expect(await f.read()).toBeUndefined();
  } finally {f.store.close()}
});

async function readStore(store:Store,token:string) {
  const actor=store.authenticate(token);
  const packet=await new Memory(store,offline).recall(actor,{
    agent_id:"wren",thread_id:"home",query,valid_at:at(9),companion:true,embedding_wait_ms:0,...owner});
  return packet.companion?.response.preference?.source.event_id;
}

test("a local upgrade preserves legacy confidence and stores no guessed approvals",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"atlas-request-"));
  try {
    const path=join(dir,"store.sqlite"),f=companionFixture(path);
    try {
      f.seed("strong",at(1),request,ordinary);
      f.seed("weak",at(4),request,{...ordinary,confidence:.25,valid_from:at(4)});
      f.store.db.exec("DROP TABLE memory_request_witnesses");
    } finally {f.store.close()}
    const reopened=new Store(path);
    try {
      expect(reopened.all("SELECT * FROM memory_request_witnesses")).toEqual([]);
      expect(await readStore(reopened,f.owner.token)).toBe("strong");
      expect(reopened.all("PRAGMA foreign_key_check")).toEqual([]);
    } finally {reopened.close()}
  } finally {rmSync(dir,{recursive:true,force:true})}
});

test("an initialized store, migration, deletion and reset preserve the witness boundary",async()=>{
  const f=history(),destination=new Store(":memory:");
  try {
    const first=await f.submit("first",1,.9);
    f.store.db.exec(`DROP TABLE memory_request_witnesses;
      CREATE TABLE atlas_runtime_meta(singleton INTEGER PRIMARY KEY,schema_version INTEGER,serving_index_version INTEGER);
      INSERT INTO atlas_runtime_meta VALUES(1,${SCHEMA_VERSION},1)`);
    const reopened=new Store("initialized-hosted",f.store.db);
    const proofs="SELECT * FROM memory_request_witnesses ORDER BY event_pk";
    expect(reopened.all(proofs)).toEqual([]);
    const weak=await f.submit("weak",7,.4);
    const strong=await f.submit("strong",5,.5);
    expect(weak.memory_id).toBe(first.memory_id);
    expect(strong.memory_id).toBe(first.memory_id);
    expect(await f.read()).toBe("strong");
    expect(f.store.all(proofs)).toHaveLength(2);
    expect(f.store.one("SELECT approval_job_id FROM memory_request_witnesses WHERE event_pk=?",weak.event_pk).approval_job_id).toBeNull();
    for(const table of MIGRATION_TABLES) {
      const columns=f.store.all("PRAGMA table_info("+table+")").map(c=>c.name);
      const rows=f.store.all("SELECT * FROM "+table+" ORDER BY rowid").map(row=>columns.map(c=>row[c]));
      const batch={table,columns,rows};
      importMigrationBatch(destination,{...batch,batch_id:"only",batch_sha256:hash(canonical(batch))});
    }
    expect(finalizeMigration(destination,migrationManifest(f.store)).quick_check).toBe("ok");
    expect(destination.all(proofs)).toEqual(f.store.all(proofs));
    expect(await readStore(destination,f.owner.token)).toBe("strong");
    f.remove("strong");
    expect(f.store.all(proofs)).toHaveLength(1);
    expect(await f.read()).toBe("first");
    f.remove("weak");
    expect(f.store.all(proofs)).toEqual([]);
    const reset=resetDerivedBrain(destination,"RESET_DERIVED_BRAIN");
    expect(reset.before.memory_request_witnesses).toBe(2);
    expect(reset.after.memory_request_witnesses).toBe(0);
  } finally {destination.close();f.store.close()}
});
