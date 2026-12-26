import {expect,test} from "bun:test";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Memory} from "../src/memory.ts";
import {Store,now} from "../src/store.ts";
import {at,assistant,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true};
const pro={subject:"night trains",predicate:"agent_favors",object:"we save a night of lodging"};
const con={...pro,predicate:"agent_opposes",object:"late boarding excludes early risers"};
const topic="What do you think about night trains?";
const story="I phoned Ada first after the concert.";
const question="Who did I phone first after the concert?";
const moment={predicate:"personal_moment"};

// Reprocessing is a new decision on an existing revision. A failed
// review is neither an edit to the message nor a new reason to agree.
function setup(path=":memory:") {
  let outcome:"fail"|"skip"|"omit"="fail";
  const f=companionFixture(path,{
    ...offline,
    async audit(){return outcome==="skip" ? {choice:"session_context",confidence:1,model:"authored",elapsed_ms:0} : undefined},
    async curate(){
      if (outcome==="fail") throw Error("Interrupted synthetic review");
      return {decisions:[]};
    },
  });
  const review=(job:string)=>f.memory.reprocess(f.actor,"wren",job,1,"review").job_id;
  const run=async(job:string,next:typeof outcome)=>{
    outcome=next;
    expect(await f.worker.runOnce()).toBeTrue();
    expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",job).status)
      .toBe(next==="skip"?"skipped":next==="fail"?"failed":"succeeded");
  };
  return {...f,review,run};
}

for (const crowded of [false,true]) test("review cannot hide a disputed view or settle a recorded conflict, crowded="+crowded,async()=>{
  const f=setup();
  try {
    if (crowded) f.store.transaction(()=>{
      for (let i=0;i<66;i++) f.seed("filler"+i,at(1),"I visited the lake on trip "+i+".",moment);
    });
    const prior=f.seed("prior",at(2),"I favor night trains because "+pro.object+".",pro,assistant);
    const rival=f.seed("rival",at(3),"I oppose night trains because "+con.object+".",
      {...con,change:{type:"conflict",target_ids:[prior.id]}},assistant);
    const before=now();
    await Bun.sleep(4);
    const check=async()=>{
      for (const recorded_at of [undefined,before]) {
        const views=(await f.state(topic,at(8),{...owner,recorded_at})).opinions;
        expect(views).toMatchObject([{view:"mixed",disputed:true}]);
        expect(views[0].basis.map(b=>b.source.event_id).sort()).toEqual(["prior","rival"]);
      }
      expect((await f.state(topic,at(2),owner)).opinions).toMatchObject([{view:"favor",disputed:false}]);
      expect((await f.state(topic,at(8),{...owner,conversation_scope:"thread",thread_id:"elsewhere"})).opinions).toEqual([]);
    };
    await check();
    const job=f.review(rival.receipt.job_id!);
    await check();
    await f.run(job,"fail");
    await check();
    f.memory.retry(f.actor,"wren",job);
    await f.run(job,"skip");
    await check();
    const retry=f.review(job);
    await check();
    await f.run(retry,"omit");
    await check();
    f.remove("rival");
    expect((await f.state(topic,at(8),{...owner,recorded_at:before})).opinions).toMatchObject([{view:"favor",disputed:false}]);
  } finally {f.store.close();}
});

test("an approved owner story survives review until the message is edited",async()=>{
  const f=setup();
  try {
    const first=f.seed("call",at(2),story,moment);
    const old=now();
    const check=async()=>{
      for (const recorded_at of [undefined,old]) {
        const state=await f.state(question,at(4),{...owner,recorded_at});
        expect(state.recollections?.map(r=>r.source.event_id)).toEqual(["call"]);
      }
      for (const options of [{withhold_history:true},{companion_details:false},{unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"}])
        expect((await f.state(question,at(4),{...owner,...options})).recollections).toBeUndefined();
    };
    await check();
    const job=f.review(first.receipt.job_id!);
    await check();
    await f.run(job,"fail");
    await check();
    f.memory.retry(f.actor,"wren",job);
    await f.run(job,"skip");
    await check();
    const next=f.review(job);
    await check();
    await f.run(next,"omit");
    await check();
    f.event("call","I phoned Ava first after the concert.",at(2),{revision:2});
    expect((await f.state(question,at(4),owner)).recollections).toBeUndefined();
    expect((await f.state(question,at(4),{...owner,recorded_at:old})).recollections).toBeUndefined();
  } finally {f.store.close();}
});

test("another claim on a reviewed message needs its own successful checkpoint",async()=>{
  const f=setup();
  try {
    const first=f.seed("letter",at(2),"I trust you with my writing.",{...moment,valid_to:at(3)});
    const read=async(recorded_at?:string)=>(await f.state("Could you remind me what I said about trusting you?",
      at(4),{...owner,recorded_at})).reflection?.observations.map(o=>o.source.event_id);
    expect(await read()).toEqual([]);
    const job=f.review(first.receipt.job_id!);
    const source=f.store.one("SELECT * FROM memory_events WHERE id=?",first.e.id);
    const added=f.worker.apply(source,{...first.decision,predicate:"shared_experience",valid_to:null},
      undefined,"disabled",f.memory.authorize(f.actor,"wren"));
    expect(added).not.toBe(first.id);
    expect(f.store.one("SELECT approval_job_id FROM memory_request_witnesses WHERE memory_id=?",added))
      .toEqual({approval_job_id:job});
    expect(await read()).toEqual([]);
    await f.run(job,"fail");
    const failed=now();
    await Bun.sleep(4);
    expect(await read()).toEqual([]);
    f.memory.retry(f.actor,"wren",job);
    await f.run(job,"omit");
    expect(await read()).toEqual(["letter"]);
    expect(await read(failed)).toEqual([]);
  } finally {f.store.close();}
});

for (const reconsider of ["prompt","answer"]) test("reviewing the "+reconsider+" preserves evidence for a reaction",async()=>{
  const f=setup();
  try {
    const prompt=f.seed("question",at(1),"I feel safe talking to you.");
    const answer=f.seed("answer",at(2),"I'm worried about you.",{},assistant);
    const read=async(recorded_at?:string)=>(await f.state("How have your feelings about me changed?",
      at(4),{...owner,recorded_at})).reflection?.observations.map(o=>o.source.event_id);
    const before=now();
    expect(await read()).toEqual(["answer"]);
    const job=f.review((reconsider==="prompt"?prompt:answer).receipt.job_id!);
    if (reconsider==="answer") {
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z' WHERE event_id='question'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='question'").content).toBeNull();
    }
    expect(await read()).toEqual(["answer"]);
    await f.run(job,"fail");
    expect(await read(before)).toEqual(["answer"]);
    f.memory.retry(f.actor,"wren",job);
    await f.run(job,"skip");
    expect(await read()).toEqual(["answer"]);
    f.remove("question");
    expect(await read(before)).toEqual([]);
  } finally {f.store.close();}
});

test("opening an existing store keeps the same episode approval during a queued review",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"atlas-reviewed-episode-"));
  let store:Store|undefined;
  try {
    const path=join(dir,"history.sqlite");
    const f=setup(path);
    store=f.store;
    const first=f.seed("call",at(2),story,moment);
    const job=f.review(first.receipt.job_id!);
    const before=store.all("SELECT * FROM memory_request_witnesses");
    const indexes=store.all("SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'memory_curated_speaker%'");
    for (const row of indexes) store.db.exec("DROP INDEX "+row.name);
    store.db.exec(`CREATE INDEX memory_curated_speaker ON memory_events(workspace_id,agent_id,role,author_id,occurred_at DESC,id)
      WHERE operation='upsert' AND status='processed' AND companion_curation=1`);
    store.close();
    store=new Store(path);
    const packet=await new Memory(store,offline).recall(store.authenticate(f.owner.token),
      {agent_id:"wren",thread_id:"back",query:question,valid_at:at(4),companion:true,embedding_wait_ms:0,...owner});
    expect(packet.companion?.recollections?.map(r=>r.source.event_id)).toEqual(["call"]);
    expect(store.all("SELECT * FROM memory_request_witnesses")).toEqual(before);
    expect(store.one("SELECT status FROM memory_jobs WHERE id=?",job).status).toBe("queued");
    expect(store.all("PRAGMA foreign_key_check")).toEqual([]);
    expect(store.one("PRAGMA quick_check").quick_check).toBe("ok");
  } finally {store?.close();rmSync(dir,{recursive:true,force:true});}
});
