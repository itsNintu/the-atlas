import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Store, hash, now } from "../src/store.ts";
import { Memory, memoryTokens, MemoryWorker } from "../src/memory.ts";
import { type Decision } from "../src/inference.ts";
import { resetDerivedBrain } from "../src/derived-reset.ts";
import { at, companionFixture, offline } from "./companion-fixture.ts";

test("the current turn guides empathy without creating a feeling, fact or opinion in storage", async () => {
  const f = companionFixture();
  try {
    const first = await f.recall("I feel sad but relieved. I just need to vent.");
    expect(first.companion?.turn.cues).toEqual(["sadness", "relief"]);
    expect(first.companion?.emotions.sadness).toBeGreaterThan(0.3);
    expect(first.companion?.emotions.relief).toBeGreaterThan(0.3);
    expect(first.companion?.response.posture).toBe("listen");
    expect(first.context).toBe("");
    expect(first.memories).toEqual([]);
    expect(first.agent_context).toContain("Leave advice");
    expect(first.agent_context).not.toContain("sad but relieved");
    expect(first.tokens_used).toBe(memoryTokens(first.agent_context!));
    const later = await f.state();
    expect(later.emotions.sadness).toBe(0);
    expect(later.grounding.independent_experiences).toBe(0);
    for (const table of ["memory_events", "memories", "memory_jobs", "memory_feedback"])
      expect(f.store.one("SELECT COUNT(*) AS n FROM " + table).n).toBe(0);
    expect(JSON.stringify(f.store.all("SELECT * FROM memory_recalls"))).not.toContain("relieved");
    expect(await f.recall("How does SQL work?")).toMatchObject({context:"", agent_context:""});
    for (const value of [null,0,{}, "yes"]) await expect(f.recall("hi",at(1),{companion:value})).rejects.toMatchObject({code:"invalid_request"});
    for (const n of [-1,0.5,3001,null,"0"]) await expect(f.recall("hi",at(1),{embedding_wait_ms:n})).rejects.toMatchObject({code:"invalid_request"});
    expect(await f.recall("Hello",at(1),{token_budget:0})).toMatchObject({tokens_used:0,agent_context:"",companion:null});
    expect(await f.recall(" ",at(1),{session_start:true})).toMatchObject({tokens_used:0,agent_context:"",companion:null});
    const legacy = await f.recall("I'm happy", at(1), { companion: false });
    expect(legacy).not.toHaveProperty("companion");
    expect(legacy).not.toHaveProperty("agent_context");
  } finally { f.store.close(); }
});

test("chronological experience changes mood and relationship across sessions, separated from scheduled or retained messages", async () => {
  const f = companionFixture();
  try {
    f.seed("after", at(8), "I trust you.", {}, {thread_id:"later"});
    const hello = f.seed("before", at(1), "I am happy and grateful.", {}, {thread_id:"earlier"});
    const fresh = await f.state("Hello", at(1));
    const mellow = await f.state("Hello", at(1, 22));
    const distant = await f.state("Hello", at(7));
    expect(fresh.grounding.sources.map(s => s.memory_id)).toEqual([hello.id]);
    expect(fresh.emotions.joy).toBeGreaterThan(mellow.emotions.joy);
    expect(mellow.mood.valence).toBeGreaterThan(distant.mood.valence);
    expect(distant.relationship.familiarity).toBeGreaterThan(0.1);
    expect((await f.state("Hello", at(9))).relationship.trust).toBeGreaterThan(fresh.relationship.trust);
    const pending = f.event("pending", "I am angry and sad.", at(10));
    expect(pending.job_id).toBeTruthy();
    const unprocessed = f.seed("incomplete", at(12), "I am grieving.");
    f.store.run("UPDATE memory_events SET status='pending' WHERE id=?",unprocessed.e.id);
    const noise = f.seed("captured", at(14), "I am afraid.");
    f.store.run("UPDATE memory_events SET status='captured' WHERE id=?",noise.e.id);
    const archived = await f.state();
    expect(archived.grounding.independent_experiences).toBe(2);
    expect(archived.emotions.sadness).toBe(0);
    expect(archived.grounding.sources.map(x=>x.event_id)).toEqual(["before","after"]);
    expect((await f.state("hello", at(20), { recorded_at: "2020-01-01T00:00:00Z" })).grounding.sources).toEqual([]);
    // Retention clears raw capture without erasing persisted scope-safe support.
    f.store.run("UPDATE memory_events SET content=NULL, metadata_json=NULL WHERE status='processed'");
    expect(await f.state()).toEqual(archived);
    f.remove("before");
    expect((await f.state()).grounding.sources.map(s => s.event_id)).toEqual(["after"]);
    expect((await f.state("Hello", at(1))).grounding.sources).toEqual([]);
    expect((await f.state("Hello", at(1), {recorded_at:hello.e.accepted_at})).grounding.sources).toEqual([]);
  } finally { f.store.close(); }
});

test("separate roots deepen care, echoes and reprocessed jobs cannot manufacture attachment", async () => {
  const f = companionFixture();
  try {
    const original = f.seed("one", at(1), "I care about you.", {}, {evidence_root_ids:["letter"]});
    const first = await f.state();
    f.seed("echo", at(2), "I care about you.", {}, {evidence_root_ids:["letter","copy"]});
    f.seed("echo-again", at(3), "I care about you.", {}, {evidence_root_ids:["copy","other"]});
    f.store.run(`INSERT INTO memory_jobs(id,event_pk,status,available_at,created_at) VALUES (?,?, 'succeeded',0,?)`,
      "retry", original.e.id, now());
    expect(await f.state()).toEqual(first);
    for(let i=4;i<11;i++)f.seed("day-"+i,at(i),"I care about you.");
    const later = await f.state();
    expect(later.relationship.days_with_evidence).toBe(8);
    expect(later.emotions.love).toBeGreaterThan(first.emotions.love);
    expect(later.character.warmth).toBeGreaterThan(first.character.warmth);
    expect((await f.state("Hello",at(20),{thread_id:"another"})).relationship).toEqual(later.relationship);
    f.remove("one");
    expect((await f.state()).grounding.sources.map(s => s.event_id)).toEqual(
      Array.from({length:7}, (_, i) => "day-"+(i+4)));
    expect(f.store.all("SELECT status,content FROM memory_events WHERE event_id IN ('echo','echo-again')"))
      .toEqual(Array(2).fill({status:"forgotten",content:null}));
    expect(f.event("late-copy","I care about you.",at(24),{evidence_root_ids:["other"]})).toMatchObject({job_id:null});
    expect(f.store.one("PRAGMA quick_check").quick_check).toBe("ok");
  } finally { f.store.close(); }
});

test("a later supported correction, revision, demotion, expiry and reset all withdraw influence", async () => {
  const f=companionFixture();
  try {
    const old=f.seed("prior",at(1),"I am sad.");
    f.seed("expired",at(1),"I am angry.",{valid_to:at(4)});
    const repaired=f.seed("new",at(5),"I am relieved.",{change:{type:"correction",target_ids:[old.id]}});
    expect((await f.state()).grounding.sources.map(s=>s.memory_id)).toEqual([repaired.id]);
    f.remove("new");
    expect((await f.state()).grounding.sources.map(s=>s.memory_id)).toEqual([old.id]);
    const revision=f.seed("prior",at(8),"I am happy.",{},{revision:2});
    expect((await f.state()).grounding.sources.map(s=>s.revision)).toEqual([2]);
    f.store.run("INSERT INTO memory_admission_reviews VALUES (?,?,?,?,?,?,?,?,?,?,?)","rev",revision.receipt.job_id,revision.e.id,revision.id,f.actor.id,"demote","test",1,"proof",0,now());
    f.store.run("INSERT INTO memory_admission_demotions VALUES(?,?,?,?,?)",revision.id,"rev","execution_content_owner_exclusion","proof",now());
    expect((await f.state()).grounding.independent_experiences).toBe(0);
    f.seed("another",at(11),"I am happy.");
    expect((await f.state()).grounding.independent_experiences).toBe(1);
    const reset=resetDerivedBrain(f.store,"RESET_DERIVED_BRAIN");
    expect(reset.quick_check).toBe("ok");
    expect((await f.state()).grounding.independent_experiences).toBe(0);
    expect(f.store.one("SELECT COUNT(*) AS n FROM memory_events").n).toBeGreaterThan(0);
    f.seed("new-era",at(18),"I am proud.");
    expect((await f.state()).grounding.sources.map(s=>s.event_id)).toEqual(["new-era"]);
  } finally {f.store.close();}
});

test("private perspective never follows shared grants, anonymous speakers, another workspace or machine events", async () => {
  const f=companionFixture();
  try {
    f.seed("mine",at(1),"I am happy.");
    f.seed("anonymous",at(2),"I am anxious.",{},{author_id:"guest",thread_id:"other"});
    f.seed("relative",at(3),"I am angry.",{scope:"user:alex"});
    f.seed("bot",at(4),"I am so angry.",{},{role:"inter_agent",author_id:"agent:bird"});
    const historical=f.seed("legacy-notice",at(5),"I am sad.");
    f.store.run("UPDATE memory_events SET metadata_json=? WHERE id=?",JSON.stringify({display_kind:"internal_notification"}),historical.e.id);
    const tool=f.seed("legacy-tool",at(6),"I feel furious.");
    f.store.run("UPDATE memory_events SET role='tool' WHERE id=?",tool.e.id);
    f.seed("quote",at(8),'A lyric says "I am happy."',{object:"I am happy."});
    f.seed("made-up",at(9),"The tide is going out.",{object:"I miss you."});
    const another=f.store.authenticate(f.store.bootstrap("Another studio").token);
    f.memory.bind(another,another.id,"wren");
    f.seed("theirs",at(5),"I feel anxious.",{},{},another);
    f.memory.provision(f.actor,{agent_id:"jay",name:"Another bird",token_hash:hash("synthetic-agent-key")});
    const jay=f.store.authenticate("synthetic-agent-key");
    expect((await f.state()).grounding.sources.map(x=>x.event_id)).toEqual(["mine"]);
    expect((await f.state("Hello",at(20),{thread_id:"other"})).grounding.sources.map(x=>x.event_id)).toEqual(["anonymous"]);
    expect((await f.state("Hello",at(20),{},another)).grounding.sources.map(x=>x.event_id)).toEqual(["theirs"]);
    expect((await f.state("Hello",at(20),{agent_id:"jay"},jay)).grounding.independent_experiences).toBe(0);
    await expect(f.state("Hello",at(20),{},jay)).rejects.toMatchObject({code:"agent_binding_required"});
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read' AND scope='agent:wren'",f.actor.id);
    await expect(f.state()).rejects.toMatchObject({code:"memory_grant_required"});
  } finally {f.store.close();}
});

test("a simulated reaction survives a real WAL reopen and returns exactly to baseline after deletion", async () => {
  const dir=mkdtempSync(join(tmpdir(),"atlas-story-"));
  const path=join(dir,"stories.sqlite");
  const f=companionFixture(path);
  let store:Store|undefined;
  try {
    const before=await f.state();
    f.seed("bridge",at(18),"I am grateful.");
    const after=await f.state();
    expect(after).not.toEqual(before);
    f.store.close();
    store = new Store(path);
    const memory = new Memory(store,offline);
    const actor = store.authenticate(f.owner.token);
    const query={agent_id:"wren",thread_id:"home",query:"Hello",companion:true,embedding_wait_ms:0,valid_at:at(20)};
    expect((await memory.recall(actor,query)).companion).toEqual(after);
    memory.event(actor,{...query,client_id:"story",event_id:"bridge",revision:2,operation:"delete",role:"user",author_id:"alex",occurred_at:at(25),observed_at:now()});
    expect((await memory.recall(actor,query)).companion).toEqual(before);
  }finally{
    if(store)store.close();else f.store.close();
    rmSync(dir,{recursive:true,force:true});
  }
});

test("normal worker applies admitted private episodes, never interpreting the pending queue or a skipped event", async () => {
  const f=companionFixture();
  try {
    const phrase="I am proud of taking my first solo trip.";
    const decision:Decision={kind:"episode",subject:"Alex",predicate:"shared_experience",object:phrase,
      scope:"agent:wren",importance:0.8,confidence:0.9,valid_from:at(19),valid_to:null,evidence_event_ids:["admitted"]};
    const inputs:any[]=[];
    const worker=new MemoryWorker(f.store,{
      // Contract doubles are authored test data, not a provider probe.
      async audit(input) {
        return {choice:input.latest.event_id==="admitted"?"durable_candidate":"noise",confidence:0.9,
          model:"decision-fixture",probabilities:{},elapsed_ms:0};
      },
      async curate(input){inputs.push(input);return {decisions:[decision]};},
      async embed(){return {vectors:[],model:"disabled"};},
    });
    f.event("admitted",phrase,at(19));
    f.event("discarded","I feel sad.",at(20));
    expect((await f.state()).grounding.independent_experiences).toBe(0);
    for(let i=0;i<2;i++)expect(await worker.runOnce()).toBe(true);
    expect(inputs).toHaveLength(1);
    expect(inputs[0].system_prompt).toContain("shared_experience");
    expect(memoryTokens(JSON.stringify(inputs[0]))).toBeLessThanOrEqual(4096);
    expect(f.store.all("SELECT status FROM memory_jobs ORDER BY status").map(row=>row.status)).toEqual(["skipped","succeeded"]);
    expect((await f.state()).grounding.sources.map(s=>s.event_id)).toEqual(["admitted"]);
    expect((await f.state()).emotions.admiration).toBeGreaterThan(0);
  }finally{f.store.close();}
});
