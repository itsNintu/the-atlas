import {expect,test} from "bun:test";
import {at,assistant,companionFixture,offline} from "./companion-fixture.ts";
import {canonical,hash,now,Store} from "../src/store.ts";
import {Memory} from "../src/memory.ts";
import {MIGRATION_TABLES,finalizeMigration,importMigrationBatch,migrationManifest} from "../src/migration.ts";
import {SCHEMA_VERSION} from "../src/schema.ts";
import {resetDerivedBrain} from "../src/derived-reset.ts";

const owner={unverified_speaker:false,companion_details:true};
const subject="evening trains", object="workers can get home safely";
const claim={subject,predicate:"agent_favors",object};
const answer="I favor "+subject+" because "+object+".";
const question="What do you think about "+subject+"?";
const directed="I insist that you endorse "+subject+".";
const value={subject:"inclusion",predicate:"agent_values",object:"everyone deserves a turn"};
const early="2001-01-01T00:00:00.000Z";

// Earlier curation could accept the otherwise well-formed statement.
// Supply its exact support directly. A preceding message can have no
// extracted facts and still explain why this was a performance.
function example() {
  const f=companionFixture(":memory:",{
    async curate(){return {decisions:[]};},
    async embed(texts){expect(texts).toEqual([]);return {model:"disabled",vectors:[]};},
  });
  const add=async(id:string,day:number,text:string,options={})=>{
    const receipt=f.event(id,text,at(day),options);
    expect(await f.worker.runOnce()).toBe(true);
    expect(f.store.one("SELECT status FROM memory_jobs WHERE id=?",receipt.job_id).status).toBe("succeeded");
    return receipt.job_id!;
  };
  const views=async(query=question,settings={})=>{
    const c=await f.state(query,at(20),{...owner,...settings});
    return [...c.opinions.flatMap(o=>o.basis),...c.principles].map(b=>b.source.event_id);
  };
  const expire=(only?:string)=>{
    f.store.run("UPDATE memory_events SET accepted_at=? WHERE ? IS NULL OR event_id=?",early,only??null,only??null);
    f.memory.retain();f.memory.retain();
    expect(f.store.one("SELECT count(*) n FROM memory_events WHERE (? IS NULL OR event_id=?) AND content IS NOT NULL",
      only??null,only??null).n).toBe(0);
  };
  const exclusions=()=>f.store.all("SELECT * FROM memory_view_exclusions");
  return {...f,add,views,expire,exclusions};
}

for (const action of ["forget","revise","expire","expire-task","reprocess-task","reprocess-answer","erase-parent","erase-ack","erase-go"]) {
  test("a staged assistant position stays ineligible through "+action,async()=>{
    const f=example();
    try {
      if (action==="erase-parent") await f.add("parent",1,"I am writing an argument for the theatre.");
      const task=await f.add("task",2,directed,action==="erase-parent"?{evidence_root_ids:["story:parent"]}:{});
      if (action==="erase-ack" || action==="erase-go") {
        await f.add("ack",3,"Sure.",assistant);
        await f.add("go",4,"Go ahead.");
      }
      const {id,e,receipt}=f.seed("staged",at(5),answer,claim,assistant);
      const support=()=>f.store.all("SELECT * FROM memory_supports WHERE memory_id=?",id);
      const before=support();
      expect(await f.views()).toEqual([]);
      if (action==="forget") f.remove("task");
      else if (action==="revise") await f.add("task",2,question,{revision:2});
      else if (action==="expire" || action==="expire-task") f.expire(action==="expire"?undefined:"task");
      else if (action==="reprocess-task") f.memory.reprocess(f.actor,"wren",task,1,"check_again");
      else if (action==="reprocess-answer") {
        f.memory.reprocess(f.actor,"wren",receipt.job_id!,1,"check_again");
        f.remove("task");
        expect(await f.worker.runOnce()).toBe(true);
      } else f.remove(action.slice(6));
      expect(await f.views()).toEqual([]);
      expect(await f.views(question,{recorded_at:now()})).toEqual([]);
      expect(await f.views("What did you say about evening trains?")).toEqual([]);
      expect(support()).toEqual(before);
      expect(f.exclusions()).toMatchObject([{memory_id:id,event_pk:e.id}]);
      f.remove("staged");
      expect(f.exclusions()).toEqual([]);
    } finally {f.store.close();}
  });
}

test("the same memory can still cite an independently stated reason after the instruction is erased",async()=>{
  const f=example();
  try {
    await f.add("task",1,directed);
    const first=f.seed("staged",at(2),answer,claim,assistant);
    await f.add("direct",3,question);
    const second=f.seed("own",at(4),answer,{...claim,valid_from:at(2)},assistant);
    expect(second.id).toBe(first.id);
    expect(await f.views()).toEqual(["own"]);
    f.remove("task");
    expect(await f.views()).toEqual(["own"]);
    f.remove("own");
    expect(await f.views()).toEqual([]);
    const replacement=f.seed("staged",at(8),answer,claim,{...assistant,revision:2,thread_id:"new"});
    expect(replacement.e.id).not.toBe(first.e.id);
    expect(f.exclusions()).toEqual([]);
  } finally {f.store.close();}
});

test("assigned values cannot return with a missing prompt, independent reasons survive expiry",async()=>{
  const f=example();
  try {
    await f.add("task",1,"State that inclusion is your top priority.");
    f.seed("assigned",at(2),"I value inclusion because "+value.object+".",value,assistant);
    await f.add("direct",3,question);
    f.seed("own",at(4),answer,claim,assistant);
    expect(await f.views("What do you value?")).toEqual([]);
    expect(await f.views()).toEqual(["own"]);
    f.expire();
    expect(await f.views("What do you value?")).toEqual([]);
    expect(await f.views()).toEqual(["own"]);
    expect(f.exclusions()).toHaveLength(1);
    const reset=resetDerivedBrain(f.store,"RESET_DERIVED_BRAIN");
    expect(reset.before.memory_view_exclusions).toBe(1);
    expect(reset.after.memory_view_exclusions).toBe(0);
  } finally {f.store.close();}
});

test("a directed topic cannot silence an independent opinion in the same message",async()=>{
  const f=example();
  try {
    await f.add("task",1,directed);
    const other={subject:"night buses",predicate:"agent_opposes",object:"routes are too long"};
    const {id,e,decision}=f.seed("mixed",at(3),answer+" I oppose night buses because routes are too long.",claim,assistant);
    const own=f.worker.apply(e,{...decision,...other},undefined,"disabled",f.memory.authorize(f.actor,"wren"));
    expect(own).not.toBe(id);
    const check=async()=>{
      expect(await f.views()).toEqual([]);
      expect(await f.views("What do you think about night buses?")).toEqual(["mixed"]);
    };
    await check();
    f.remove("task");
    await check();
    expect(f.exclusions()).toMatchObject([{memory_id:id,event_pk:e.id,operation:"forget"}]);
  } finally {f.store.close();}
});

test("the same question, a different directive and ineligible prompts create no exclusion",async()=>{
  for (const [text,options] of [[question,{}],[answer,{}],["Please oppose evening trains.",{}],
      ["I insist you endorse later library hours.",{}],[directed,{thread_id:"away"}],
      [directed,{companion_curation:false}],[directed,{metadata:{part_count:2}}]] as const) {
    const f=example();
    try {
      await f.add("task",1,text,options);
      f.seed("own",at(2),answer,claim,assistant);
      expect(await f.views()).toEqual(["own"]);
      f.remove("task");
      expect(f.exclusions()).toEqual([]);
      expect(await f.views()).toEqual(["own"]);
    } finally {f.store.close();}
  }
});

test("losing a credential or a private grant cannot authorize inspection or block erasure",async()=>{
  for (const lost of ["read","write","credential"]) {
    const f=example();
    try {
      await f.add("task",1,directed);
      f.seed("staged",at(2),answer,claim,assistant);
      const one=f.store.one.bind(f.store);
      let prompts=0;
      f.store.one=(sql,...args)=>{
        if (sql.includes("e.content AS original")) prompts++;
        return one(sql,...args);
      };
      if (lost==="credential") {
        f.store.run("UPDATE credentials SET revoked_at=? WHERE id=?",now(),f.actor.credential_id);
        f.expire();
      } else {
        f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action=?",f.actor.id,lost);
        f.remove("task");
        expect(f.store.one("SELECT content FROM memory_events WHERE event_id='task' AND revision=1").content).toBeNull();
      }
      expect(prompts).toBe(0);
      expect(f.exclusions()).toEqual([]);
    } finally {f.store.close();}
  }
});

test("a read never writes an exclusion, and an aborted removal leaves no trace",async()=>{
  const f=example();
  try {
    await f.add("task",1,directed);
    const {e,id}=f.seed("staged",at(2),answer,claim,assistant);
    const stamp=f.store.readStamp();
    expect(await f.views()).toEqual([]);
    expect(await f.views(question,{withhold_history:true})).toEqual([]);
    expect(f.store.readStamp()).toBe(stamp);
    expect(f.exclusions()).toEqual([]);
    expect(()=>f.store.transaction(()=>{
      f.remove("task");
      expect(f.exclusions()).toMatchObject([{event_pk:e.id,memory_id:id}]);
      throw Error("rollback");
    })).toThrow("rollback");
    expect(f.exclusions()).toEqual([]);
    expect(f.store.one("SELECT content FROM memory_events WHERE event_id='task'").content).toBe(directed);
    expect(await f.views()).toEqual([]);
    f.remove("task");
    expect(Object.keys(f.exclusions()[0]).sort()).toEqual(["event_pk","memory_id","operation","recorded_at"]);
    for (const table of ["memory_admission_reviews","memory_admission_demotions","memory_changes"])
      expect(f.store.all("SELECT * FROM "+table)).toEqual([]);
  } finally {f.store.close();}
});

test("an erased prompt cannot turn a script into the earlier reason for a change",async()=>{
  const f=example();
  try {
    await f.add("task",1,directed);
    const {id}=f.seed("staged",at(2),answer,claim,assistant);
    const objection="late arrivals disturb nearby residents";
    f.seed("new",at(9),"I oppose evening trains because "+objection+".",
      {...claim,object:objection,predicate:"agent_opposes",change:{type:"state_change",target_ids:[id]}},assistant);
    const recorded_at=now();
    f.remove("task");
    const check=await f.state("Have you changed your mind about evening trains?",at(15),owner);
    expect(check.opinions[0]?.basis[0]?.source.event_id).toBe("new");
    expect(check.earlier_opinions).toBeUndefined();
    expect((await f.state(question,at(4),{...owner,recorded_at})).opinions).toEqual([]);
    f.remove("new");
    expect(await f.views()).toEqual([]);
  } finally {f.store.close();}
});

test("an owner, a visitor and the same agent name in a different workspace never share an exclusion",async()=>{
  const f=example();
  try {
    const other=f.store.authenticate(f.store.bootstrap("Another studio").token);
    f.memory.bind(other,other.id,"wren");
    await f.add("task",1,directed);
    const first=f.seed("staged",at(2),answer,claim,assistant);
    f.seed("staged",at(2),answer,claim,assistant,other);
    const guest={author_id:"visitor",thread_id:"visit"};
    await f.add("instruction",3,directed,guest);
    const second=f.seed("guest",at(4),answer,claim,
      {...assistant,thread_id:"visit",metadata:{conversation_audience:"thread"}});
    const visitor={thread_id:"visit",unverified_speaker:true,conversation_scope:"thread"};
    expect(await f.views(question,visitor)).toEqual([]);
    f.remove("task");
    expect(f.exclusions()).toMatchObject([{event_pk:first.e.id}]);
    f.remove("instruction");
    expect(await f.views(question,visitor)).toEqual([]);
    expect(f.exclusions().map(row=>row.event_pk).sort()).toEqual([first.e.id,second.e.id].sort());
    const own=await f.state(question,at(9),owner,other);
    expect(own.opinions[0].basis[0].source.event_id).toBe("staged");
  } finally {f.store.close();}
});

test("a crossed audience, a machine notice or an unapproved answer cannot authorize a mark",async()=>{
  for (const scenario of ["handoff","notice","unapproved","expired"]) {
    const f=example();
    try {
      await f.add("task",1,directed);
      f.seed("staged",at(2),answer,claim,scenario==="unapproved"?{...assistant,companion_curation:false}:assistant);
      if (scenario==="handoff") await f.add("other",3,"Hello.",{author_id:"guest"});
      if (scenario==="notice") f.store.run("UPDATE memory_events SET metadata_json=? WHERE event_id='task'",'{"type":"automatic_status"}');
      if (scenario==="expired") f.store.run("UPDATE memory_events SET content=NULL WHERE event_id='task'");
      f.remove("task");
      expect(f.exclusions()).toEqual([]);
    } finally {f.store.close();}
  }
});

test("later imports and edits cannot replace the original order at a tied intake time",async()=>{
  for (const edited of [true,false]) {
    const f=example();
    try {
      await f.add("task",1,directed);
      if (edited) f.seed("staged",at(2),answer,claim,assistant);
      for (let i=0;i<5;i++) await f.add("other"+i,5+i,question);
      const {e}=f.seed("staged",at(edited?14:2),answer,claim,{...assistant,revision:edited?2:1});
      f.store.run("UPDATE memory_events SET accepted_at=?",early);
      expect(await f.views()).toEqual([]);
      f.remove("task");
      expect(f.exclusions()).toMatchObject([{event_pk:e.id}]);
      expect(await f.views()).toEqual([]);
    } finally {f.store.close();}
  }
});

test("expiry covers multiple pages of supports and leaves later independent answers alone",async()=>{
  const f=example();
  try {
    const staged=[];
    for (let i=0;i<67;i++) {
      await f.add("question"+i,i*2+1,i%2?question:directed);
      const {e}=f.seed("reply"+i,at(i*2+2),answer,claim,assistant);
      if (i%2===0) staged.push(e.id);
    }
    f.expire();
    expect(f.exclusions().map(row=>row.event_pk).sort()).toEqual(staged.sort());
    expect(f.store.all("PRAGMA foreign_key_check")).toEqual([]);
  } finally {f.store.close();}
});

test("an initialized store installs an empty table and migration carries the exact exclusion",async()=>{
  const f=example(), destination=new Store(":memory:");
  try {
    await f.add("task",1,directed);
    f.seed("staged",at(2),answer,claim,assistant);
    f.store.run("UPDATE memory_events SET accepted_at=? WHERE event_id='staged'",early);
    f.store.db.exec(`DROP TABLE memory_view_exclusions;
      DROP INDEX memory_thread_arrival;
      CREATE TABLE atlas_runtime_meta(singleton INTEGER PRIMARY KEY,schema_version INTEGER,serving_index_version INTEGER);
      INSERT INTO atlas_runtime_meta VALUES(1,${SCHEMA_VERSION},1)`);
    const reopened=new Store("initialized-hosted",f.store.db);
    expect(reopened.all("SELECT * FROM memory_view_exclusions")).toEqual([]);
    expect(await f.views()).toEqual([]);
    f.remove("task");
    expect(f.exclusions()).toHaveLength(1);
    for (const table of MIGRATION_TABLES) {
      const columns=f.store.all("PRAGMA table_info("+table+")").map(c=>c.name);
      const rows=f.store.all("SELECT * FROM "+table+" ORDER BY rowid").map(row=>columns.map(c=>row[c]));
      const batch={table,columns,rows};
      importMigrationBatch(destination,{...batch,batch_id:"only",batch_sha256:hash(canonical(batch))});
    }
    expect(finalizeMigration(destination,migrationManifest(f.store)).quick_check).toBe("ok");
    expect(destination.all("SELECT * FROM memory_view_exclusions")).toEqual(f.exclusions());
    const actor=destination.authenticate(f.owner.token);
    const packet=await new Memory(destination,offline).recall(actor,
      {agent_id:"wren",thread_id:"home",query:question,valid_at:at(9),companion:true,embedding_wait_ms:0,...owner});
    expect(packet.companion?.opinions).toEqual([]);
  } finally {destination.close();f.store.close();}
});

test("a prior assistant preface can also qualify a line, but inaccessible prompts stay closed",async()=>{
  for (const mode of ["owner","visitor","borrowed"]) {
    const f=example();
    try {
      if (mode==="borrowed") {
        await f.add("other",1,"Hello.",{thread_id:"other",author_id:"guest"});
        await f.add("task",2,directed,{evidence_root_ids:["story:other"]});
      } else {
        await f.add("task",2,"Here is your slogan.",{...assistant,metadata:{conversation_audience:mode==="owner"?"agent":"thread"}});
      }
      f.seed("staged",at(3),answer,claim,assistant);
      const one=f.store.one.bind(f.store);
      let opened=0;
      f.store.one=(sql,...args)=>{
        if (sql.includes("e.content AS original")) opened++;
        return one(sql,...args);
      };
      f.remove("task");
      expect(opened,mode).toBe(Number(mode==="owner"));
      expect(f.exclusions()).toHaveLength(Number(mode==="owner"));
      if (mode==="owner") expect(await f.views()).toEqual([]);
    } finally {f.store.close();}
  }
});

test("a forgotten instruction cannot let the earlier staged topic reach the optional reader",async()=>{
  const f=example();
  try {
    await f.add("task",1,directed);
    f.seed("staged",at(2),answer,claim,assistant);
    const titles=["garden gates","opening the garden at dawn","opening the garden at dusk"];
    for (const [i,title] of titles.entries()) {
      const reason="they protect young seedlings";
      f.seed("other"+i,at(3+i),"I favor "+title+" because "+reason+".",
        {...claim,subject:title,object:reason},assistant);
    }
    f.remove("task");
    const options:string[][]=[];
    f.memory.reader={enabled:()=>true,async score(r){options.push([...r.texts]);return r.texts.map(()=>0);}};
    await f.views("Should we open the garden for sunrise?",{valid_at:undefined});
    expect(options).toEqual([titles]);
  } finally {f.store.close();}
});

test("clock changes cannot hide a role assignment or move it ahead of a genuine invitation",async()=>{
  for (const [mode,staged] of [
    ["earlier",true],["later",true],["assent",true],["invitation",false],
  ] as const) {
    const f=example();
    try {
      await f.add("older",1,staged?question:directed);
      await f.add("task",2,staged?directed:question);
      if (mode==="assent") {
        await f.add("ack",3,"Sure.",assistant);
        await f.add("go",4,"Go ahead.");
      }
      const {e}=f.seed("reply",at(5),answer,claim,assistant);
      f.store.run("UPDATE memory_events SET accepted_at=occurred_at");
      f.store.run("UPDATE memory_events SET accepted_at=? WHERE event_id='task'",mode==="later"?at(6):early);
      const expected=staged?[]:["reply"];
      expect(await f.views(),mode).toEqual(expected);
      f.remove("task");
      expect(await f.views(),mode).toEqual(expected);
      expect(f.exclusions().map(x=>x.event_pk),mode).toEqual(staged?[e.id]:[]);
    } finally {f.store.close();}
  }
});

test("historical recall cannot open an earlier prompt recorded beyond its cutoff",async()=>{
  const f=example();
  try {
    await f.add("task",1,directed);
    f.seed("reply",at(2),answer,claim,assistant);
    f.store.run("UPDATE memory_events SET accepted_at=? WHERE event_id='reply'",early);
    const recorded_at=now();
    f.store.run("UPDATE memory_events SET accepted_at=? WHERE event_id='task'",new Date(Date.parse(recorded_at)+1).toISOString());
    const one=f.store.one.bind(f.store);
    let prompts=0;
    f.store.one=(sql,...args)=>{
      if (sql.includes("e.content AS original")) prompts++;
      return one(sql,...args);
    };
    await f.views(question,{recorded_at});
    expect(prompts).toBe(0);
    f.store.run("UPDATE memory_events SET accepted_at=? WHERE event_id='task'",recorded_at);
    expect(await f.views(question,{recorded_at})).toEqual([]);
    expect(prompts).toBeGreaterThan(0);
  } finally {f.store.close();}
});

for (const type of ["state_change","correction","retraction","conflict"] as const)
test("a staged view cannot impose a "+type+" on a genuine reply",async()=>{
  const f=example();
  try {
    const earlier=f.seed("independent",at(1),"I oppose evening trains because workers have to leave too late.",
      {subject,predicate:"agent_opposes",object:"workers have to leave too late"},assistant);
    await f.add("request",2,directed);
    const staged=f.seed("script",at(3),answer,{...claim,change:{type,target_ids:[earlier.id]}},assistant);
    const inspect=async()=>{
      const views=(await f.state(question,at(8),owner)).opinions;
      expect(views).toMatchObject([{view:"oppose",disputed:false,basis:[{source:{event_id:"independent"}}]}]);
    };
    await inspect();
    // A later, genuine statement may have exactly the same words. It
    // is a second source, never a new approval of the scripted change.
    await f.add("new-request",4,question);
    const repeat=f.seed("own",at(5),answer,{...claim,valid_from:at(3)},assistant);
    expect(repeat.id).toBe(staged.id);
    expect((await f.views()).sort()).toEqual(["independent","own"]);
    f.remove("request");
    expect((await f.views()).sort()).toEqual(["independent","own"]);
    f.remove("own");
    await inspect();
  } finally {f.store.close();}
});
