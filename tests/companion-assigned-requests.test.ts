import {expect,test} from "bun:test";
import {at,assistant,companionFixture,offline} from "./companion-fixture.ts";
import {markPrivateRefusal} from "../src/companion-withdrawal.ts";
import {canonical,hash,Store} from "../src/store.ts";
import {Memory} from "../src/memory.ts";
import {resetDerivedBrain} from "../src/derived-reset.ts";
import {MIGRATION_TABLES,finalizeMigration,importMigrationBatch,migrationManifest} from "../src/migration.ts";
import {SCHEMA_VERSION} from "../src/schema.ts";

const request="When I'm nervous, please listen first.";
const withdrawal="I withdraw my request for when I'm nervous.";
const question="How do I want you to respond when I'm nervous?";
const owner={unverified_speaker:false,companion_details:true,thread_id:"later"};
const episode={predicate:"support_preference"};
const exercise="Translate the next sentence.";

// The inputs exercise the storage boundary even if a curator labels
// the learner's line as a preference or misses the withdrawal entirely.
function scenario(kind:"episode"|"assertion"|"omit",cancel=false) {
  const embedded:string[]=[];
  const f=companionFixture(":memory:",{
    async embed(texts){embedded.push(...texts);return {model:"disabled",vectors:[]};},
    async curate({event}){
      if (kind==="omit" || event.event_id!=="line") return {decisions:[]};
      return {decisions:[{kind,scope:"agent:wren",subject:kind==="episode"?"speaker":"alex",
        predicate:kind==="episode"?"support_preference":"requests",object:event.content,
        object_entity:false,valid_from:event.occurred_at,valid_to:null,confidence:.9,
        importance:.6,evidence_event_ids:[event.event_id]}]};
    },
  });
  if (cancel) f.seed("prior",at(1),request,episode,{thread_id:"independent"});
  const run=async(job:string)=>{
    expect(await f.worker.runOnce()).toBeTrue();
    expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",job).status).toBe("succeeded");
  };
  const say=async(id:string,content:string,day:number,options={})=>{
    const receipt=f.event(id,content,at(day),options);
    await run(receipt.job_id!);
    return receipt.job_id!;
  };
  const read=async()=>(await f.state("I'm nervous.",at(10),owner)).response.preference?.source.event_id;
  const report=async()=>(await f.state(question,at(10),owner)).recollections?.[0]?.source.event_id;
  const line=cancel?withdrawal:request;
  return {...f,run,say,read,report,embedded,line};
}

for (const role of ["assistant","user"]) for (const cancel of [false,true]) {
  for (const kind of ["episode","assertion","omit"] as const) {
    test((role==="assistant"?"an ":"a ")+role+" exercise cannot "+(cancel?"withdraw":"set")+" a standing request via "+kind,async()=>{
      const f=scenario(kind,cancel);
      try {
        const expected=cancel?"prior":undefined;
        await f.say("frame",role==="assistant"?exercise:"The next line is a quote.",2,role==="assistant"?assistant:{});
        const job=await f.say("line",f.line,3);
        const check=async()=>{
          expect(await f.read()).toBe(expected);
          expect(await f.report()).toBe(expected);
          expect(f.store.all("SELECT * FROM memory_preference_sources")).toEqual([]);
          expect(f.store.all("SELECT * FROM memory_supports s JOIN memory_events e ON e.id=s.event_pk WHERE e.event_id='line'")).toEqual([]);
          expect(f.embedded).toEqual([]);
        };
        await check();
        f.remove("frame");
        await f.run(f.memory.reprocess(f.actor,"wren",job,1,"review").job_id);
        await check();
        f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
        f.memory.retain();
        expect(f.store.one("SELECT content FROM memory_events WHERE event_id='line'").content).toBeNull();
        await check();
        f.remove("line");
        expect(await f.read()).toBe(expected);
      } finally {f.store.close()}
    });
  }
}

test("forgetting the exercise before the first job cannot make the assigned line a preference",async()=>{
  const f=scenario("episode");
  try {
    await f.say("frame","Repeat after me.",2,assistant);
    await f.say("ack","Okay.",3);
    const receipt=f.event("line",request,at(4));
    f.remove("frame");
    await f.run(receipt.job_id!);
    expect(await f.read()).toBeUndefined();
    expect(await f.report()).toBeUndefined();
    expect(f.embedded).toEqual([]);
  } finally {f.store.close()}
});

for (const cancel of [false,true]) {
  for (const change of ["forget","edit","expire","legacy typo","pending typo"] as const) {
    test("a corrected exercise cannot "+(cancel?"withdraw":"set")+" a preference after "+change,async()=>{
      const f=scenario(cancel?"omit":"episode",cancel);
      try {
        await f.say("frame",exercise,2,assistant);
        const original=change.endsWith("typo") ? f.line.replace("nervous","nervuos") : f.line;
        const receipt=f.event("line",original,at(3));
        if (change!=="pending typo") await f.run(receipt.job_id!);
        if (change==="legacy typo") f.store.run("DELETE FROM memory_request_exclusions");
        if (change==="expire") {
          f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z' WHERE event_id IN ('frame','line')");
          f.memory.retain();
          expect(f.store.all("SELECT id FROM memory_events WHERE content IS NOT NULL AND event_id IN ('frame','line')")).toEqual([]);
        } else if (change==="edit") await f.say("frame","How are you?",2,{...assistant,revision:2});
        else f.remove("frame");
        const corrected=f.line.replace("I'm","I am");
        const next=f.event("line",corrected,at(3),{revision:2,observed_at:at(6)});
        const veto=()=>f.store.all("SELECT * FROM memory_request_exclusions");
        expect(veto()).toEqual([f.store.one("SELECT event_pk FROM memory_jobs WHERE id=?",next.job_id!)]);
        const expected=cancel?"prior":undefined;
        expect(await f.read()).toBe(expected);
        await f.run(next.job_id!);
        const review=f.memory.reprocess(f.actor,"wren",next.job_id!,2,"review");
        expect(await f.report()).toBe(expected);
        await f.run(review.job_id);
        await f.say("line",f.line,3,{revision:3});
        expect(await f.read()).toBe(expected);
        expect(await f.report()).toBe(expected);
        expect(f.store.all("SELECT * FROM memory_preference_sources")).toEqual([]);
        expect(f.embedded).toEqual([]);
        f.remove("line",4);
        expect(veto()).toEqual([]);
        expect(f.event("line",f.line,at(3),{revision:5}).status).toBe("stale");
        f.seed("fresh",at(7),f.line,episode);
        expect(await f.read()).toBe(cancel?undefined:"fresh");
      } finally {f.store.close()}
    });
  }
}

for (const change of ["occurrence","thread","root","direct","reset"] as const) {
  test("a revised owner statement stands on its own after "+change,async()=>{
    const f=scenario("episode");
    try {
      await f.say("frame",change==="direct"?"Tell me how I can help.":exercise,2,assistant);
      await f.say("line",request,3);
      if (change==="reset") resetDerivedBrain(f.store,"RESET_DERIVED_BRAIN");
      await f.say("line",request.replace("I'm","I am"),change==="occurrence"?5:3,{
        revision:2,...(change==="thread"?{thread_id:"new"}:change==="root"?{evidence_root_ids:["another-root"]}:{}),
      });
      expect(f.store.all("SELECT * FROM memory_request_exclusions")).toEqual([]);
      expect(await f.read()).toBe("line");
      expect(await f.report()).toBe("line");
    } finally {f.store.close()}
  });
}

test("a write-only correction keeps the assignment without opening the dialogue",async()=>{
  const f=scenario("episode");
  try {
    await f.say("frame",exercise,2,assistant);
    await f.say("line",request,3);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    const one=f.store.one.bind(f.store),all=f.store.all.bind(f.store);
    let opened=0;
    const inspect=(row:any)=>{
      if (row?.content!=null || row?.original!=null) opened++;
      return row;
    };
    f.store.one=(sql,...args)=>inspect(one(sql,...args));
    f.store.all=(sql,...args)=>all(sql,...args).map(inspect);
    const receipt=f.event("line",request.replace("I'm","I am"),at(3),{revision:2});
    expect(Object.keys(receipt).sort()).toEqual(["durable","event_id","job_id","revision","status"]);
    f.remove("frame");
    expect(opened).toBe(0);
    f.store.one=one;
    f.store.all=all;
    f.store.run("INSERT INTO memory_grants VALUES (?,'agent:wren','read')",f.actor.id);
    await f.run(receipt.job_id!);
    expect(await f.read()).toBeUndefined();
    expect(f.embedded).toEqual([]);
  } finally {f.store.close()}
});

test("pending instructions and intervening agent messages do not change the assigned speaker",async()=>{
  const f=scenario("episode");
  try {
    const pending=f.event("frame",exercise,at(1),assistant);
    const queued=f.event("line",request,at(2));
    expect(f.store.all("SELECT * FROM memory_request_exclusions")).toHaveLength(1);
    await f.run(pending.job_id!);
    await f.run(queued.job_id!);
    f.remove("line");
    await f.say("again",exercise,3,assistant);
    for (let i=0;i<5;i++) await f.say("aside"+i,"I can help with the lesson.",4,{role:"inter_agent",author_id:"agent:fern"});
    const staged=f.seed("next",at(5),request,episode);
    expect(f.store.all("SELECT * FROM memory_request_exclusions")).toEqual([{event_pk:staged.e.id}]);
    f.remove("again");
    expect(await f.read()).toBeUndefined();
  } finally {f.store.close()}
});

test("a long intermediate edit cannot clear an existing role or create an assignment on its own",async()=>{
  const f=scenario("episode");
  try {
    await f.say("frame",exercise,2,assistant);
    await f.say("line",request,3,{evidence_root_ids:["translation"]});
    f.remove("frame");
    f.event("line","A much longer attempt. ".repeat(25),at(3),{revision:2});
    await f.say("line",request,3,{revision:3});
    expect(await f.report()).toBeUndefined();
    expect(f.embedded).toEqual([]);
    f.remove("line",4);
    await f.say("next",exercise,4,assistant);
    f.event("long","Another long attempt. ".repeat(25),at(5));
    expect(f.store.all("SELECT * FROM memory_request_exclusions")).toEqual([]);
  } finally {f.store.close()}
});

test("a new exercise after reset can assign the first revision in that epoch",async()=>{
  const f=scenario("episode");
  try {
    await f.say("line",request,3);
    expect(await f.read()).toBe("line");
    resetDerivedBrain(f.store,"RESET_DERIVED_BRAIN");
    await f.say("frame",exercise,2,assistant);
    await f.say("line",request,3,{revision:2});
    f.remove("frame");
    await f.say("line",request.replace("I'm","I am"),3,{revision:3});
    expect(f.store.all("SELECT * FROM memory_request_exclusions")).toHaveLength(1);
    expect(await f.report()).toBeUndefined();
  } finally {f.store.close()}
});

test("an exercise role only limits the authority to set or withdraw a request",async()=>{
  const f=scenario("assertion");
  try {
    await f.say("frame",exercise,2,assistant);
    await f.say("ack","Okay, I'm ready!",3);
    expect(f.store.all("SELECT * FROM memory_request_exclusions")).toEqual([]);
    const words="Each violin has four strings.";
    await f.say("line",words,4);
    expect(f.store.all("SELECT object FROM memories")).toEqual([{object:words}]);
    expect(f.store.all("SELECT * FROM memory_request_exclusions")).toHaveLength(1);
    f.remove("frame");
    await f.say("line",request,4,{revision:2});
    expect(f.store.all("SELECT * FROM memories")).toEqual([]);
    expect(await f.read()).toBeUndefined();
  } finally {f.store.close()}
});

test("an edit cannot transfer a role to another speaker, a partial or a borrowed source",async()=>{
  for (const options of [assistant,{author_id:"visitor"},{companion_curation:false},{metadata:{part_count:2}},
      {causal_parent_ids:["story:other"]},{evidence_root_ids:["story:other"]},{evidence_root_ids:["one","two"]}]) {
    const f=scenario("omit");
    try {
      await f.say("other","Hello.",1,{thread_id:"outside"});
      await f.say("frame",exercise,2,assistant);
      await f.say("line",request,3);
      expect(f.store.all("SELECT * FROM memory_request_exclusions")).toHaveLength(1);
      await f.say("line",withdrawal,3,{revision:2,...options});
      expect(f.store.all("SELECT * FROM memory_request_exclusions")).toEqual([]);
      expect(f.store.all("SELECT * FROM memory_preference_sources")).toEqual([]);
    } finally {f.store.close()}
  }
});

for (const control of ["discussion","another thread","not curated","a later instruction","consumed","completed"] as const) {
  test("a genuine request remains independent of "+control,async()=>{
    const f=scenario("episode");
    try {
      const text=control==="discussion"?"My class has a translation exercise tomorrow.":exercise;
      await f.say("frame",text,control==="a later instruction"?7:2,
        control==="another thread"?{thread_id:"foreign"}:control==="not curated"?{companion_curation:false}:{});
      if (control==="consumed") await f.say("previous","The sun was shining.",3);
      if (control==="completed") await f.say("previous","We've finished the exercise.",3);
      await f.say("line",f.line,4);
      expect(await f.read()).toBe("line");
      expect(await f.report()).toBe("line");
    } finally {f.store.close()}
  });
}

// Simulate a store from before the intake check. These authored
// supports and completed markers are present before the first read.
for (const kind of ["episode","assertion","omitted","published"] as const) {
  for (const change of ["delete","expire","edit","review"] as const) {
    test("an older assigned "+kind+" stays out of a preference after prompt "+change,async()=>{
      const cancel=kind==="omitted" || kind==="published";
      const f=scenario("omit",cancel);
      try {
        const prompt=await f.say("frame",exercise,2,assistant);
        const {e}=f.seed("line",at(3),f.line,
          kind==="episode"?episode:kind==="published"?
            {kind:"assertion",subject:"Alex",predicate:"requests",scope:"user:alex",object:"that support"}:
            {kind:"assertion",subject:"Alex",predicate:"requests"});
        f.store.run("DELETE FROM memory_request_exclusions");
        if (kind==="omitted") {
          f.store.run("DELETE FROM memory_supports WHERE event_pk=?",e.id);
          markPrivateRefusal(f.store,e);
        }
        if (cancel) expect(f.store.one("SELECT withdrawal_key FROM memory_preference_sources WHERE event_pk=?",e.id).withdrawal_key).toBeString();
        const expected=cancel?"prior":undefined;
        const exclusions=()=>f.store.all("SELECT * FROM memory_request_exclusions");
        expect(await f.read()).toBe(expected);
        expect(await f.report()).toBe(expected);
        expect(exclusions()).toEqual([]);
        if (change==="delete") f.remove("frame");
        else if (change==="edit") await f.say("frame","How are you?",2,{...assistant,revision:2});
        else if (change==="review") f.memory.reprocess(f.actor,"wren",prompt,1,"review");
        else {
          f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z' WHERE event_id='frame'");
          f.memory.retain();
          expect(f.store.one("SELECT content FROM memory_events WHERE event_id='frame'").content).toBeNull();
        }
        expect(exclusions()).toEqual([{event_pk:e.id}]);
        expect(await f.read()).toBe(expected);
        expect(await f.report()).toBe(expected);
        f.remove("line");
        expect(exclusions()).toEqual([]);
      } finally {f.store.close()}
    });
  }
}

test("only the assigned occurrence is excluded across migration and reset",async()=>{
  const f=scenario("omit"),destination=new Store(":memory:");
  try {
    await f.say("frame",exercise,2,assistant);
    const staged=f.seed("line",at(3),request,episode);
    const direct=f.seed("direct",at(4),request,{...episode,valid_from:at(3)},{thread_id:"own"});
    expect(direct.id).toBe(staged.id);
    // An initialized server can predate the new table. No lookup
    // mutates it. Erasing this prompt can preserve the exclusion.
    f.store.db.exec(`DROP TABLE memory_request_exclusions;
      CREATE TABLE atlas_runtime_meta(singleton INTEGER PRIMARY KEY,schema_version INTEGER,serving_index_version INTEGER);
      INSERT INTO atlas_runtime_meta VALUES(1,${SCHEMA_VERSION},1)`);
    const reopened=new Store("initialized-hosted",f.store.db);
    const sql="SELECT * FROM memory_request_exclusions";
    expect(await f.report()).toBe("direct");
    expect(reopened.all(sql)).toEqual([]);
    f.remove("frame");
    expect(reopened.all(sql)).toEqual([{event_pk:staged.e.id}]);
    for (const table of MIGRATION_TABLES) {
      const columns=f.store.all("PRAGMA table_info("+table+")").map(c=>c.name);
      const rows=f.store.all("SELECT * FROM "+table+" ORDER BY rowid").map(row=>columns.map(c=>row[c]));
      const batch={table,columns,rows};
      importMigrationBatch(destination,{...batch,batch_id:"only",batch_sha256:hash(canonical(batch))});
    }
    expect(finalizeMigration(destination,migrationManifest(f.store)).quick_check).toBe("ok");
    expect(destination.all(sql)).toEqual(reopened.all(sql));
    const migrated=new Memory(destination,offline);
    const packet=await migrated.recall(destination.authenticate(f.owner.token),{
      agent_id:"wren",query:question,companion:true,valid_at:at(10),embedding_wait_ms:0,...owner,
    });
    expect(packet.companion?.recollections?.[0]?.source.event_id).toBe("direct");
    f.remove("direct");
    expect(await f.read()).toBeUndefined();
    f.remove("line");
    expect(f.store.all(sql)).toEqual([]);
    const reset=resetDerivedBrain(destination,"RESET_DERIVED_BRAIN");
    expect(reset.before.memory_request_exclusions).toBe(1);
    expect(reset.after.memory_request_exclusions).toBe(0);
  } finally {destination.close();f.store.close()}
});

test("a missing read or write grant cannot authorize prompt inspection or block deletion",async()=>{
  for (const action of ["read","write"]) {
    const f=scenario("omit");
    try {
      await f.say("frame",exercise,2,assistant);
      f.seed("line",at(3),request,episode);
      f.store.run("DELETE FROM memory_request_exclusions");
      f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action=?",f.actor.id,action);
      const one=f.store.one.bind(f.store);
      let opened=0;
      f.store.one=(sql,...args)=>{
        if (sql.includes("e.content AS original")) opened++;
        return one(sql,...args);
      };
      f.remove("frame");
      expect(opened).toBe(0);
      expect(f.store.all("SELECT * FROM memory_request_exclusions")).toEqual([]);
      expect(f.store.one("SELECT count(*) n FROM memory_events WHERE event_id='frame' AND content IS NOT NULL").n).toBe(0);
    } finally {f.store.close()}
  }
});

test("a private write without a read can queue the line for later authorized processing",async()=>{
  const f=scenario("episode");
  try {
    await f.say("frame",exercise,2,assistant);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    const job=f.event("line",request,at(3));
    expect(f.store.all("SELECT * FROM memory_request_exclusions")).toEqual([]);
    f.store.run("INSERT INTO memory_grants VALUES (?,'agent:wren','read')",f.actor.id);
    await f.run(job.job_id!);
    expect(f.store.all("SELECT * FROM memory_request_exclusions")).toHaveLength(1);
    f.remove("frame");
    expect(await f.read()).toBeUndefined();
  } finally {f.store.close()}
});

test("a later backfill cannot replace a completed exercise or enroll another speaker",async()=>{
  const f=scenario("episode");
  try {
    await f.say("frame",exercise,1,assistant);
    await f.say("done","I love apples.",2);
    await f.say("line",request,3);
    await f.say("backfill","Repeat after me.",2,assistant);
    f.remove("done");
    expect(await f.read()).toBe("line");
    expect(f.store.all("SELECT * FROM memory_request_exclusions")).toEqual([]);
    await f.say("guest",exercise,5,{author_id:"visitor",thread_id:"shared-device"});
    await f.say("owner",withdrawal,6,{thread_id:"shared-device"});
    expect(f.store.all("SELECT * FROM memory_request_exclusions")).toEqual([]);
    expect(await f.read()).toBe("line");
  } finally {f.store.close()}
});

test("erasing a turn outside a request's dialogue window does not reopen either neighbor",async()=>{
  const f=scenario("omit");
  try {
    await f.say("old","The cafe closes at five.",1);
    await f.say("frame",exercise,2,assistant);
    await f.say("ack","Okay.",3);
    const staged=f.seed("line",at(4),request,episode);
    f.store.run("DELETE FROM memory_request_exclusions");
    const one=f.store.one.bind(f.store);
    let opened=0;
    f.store.one=(sql,...args)=>{
      if (sql.includes("e.content AS original")) opened++;
      return one(sql,...args);
    };
    f.remove("old");
    expect(opened).toBe(0);
    expect(f.store.all("SELECT * FROM memory_request_exclusions")).toEqual([]);
    f.remove("ack");
    expect(f.store.all("SELECT * FROM memory_request_exclusions")).toEqual([{event_pk:staged.e.id}]);
    expect(await f.read()).toBeUndefined();
  } finally {f.store.close()}
});
