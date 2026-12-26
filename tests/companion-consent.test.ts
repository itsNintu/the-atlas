import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { App } from "../src/app.ts";
import { Store } from "../src/store.ts";
import { curatedSpeakerIndex, withdrawalIndex } from "../src/memory-schema.ts";
import { memoryPromptHash, MemoryWorker, memoryTokens } from "../src/memory.ts";
import { admissionQuestion } from "../src/jev.ts";
import { CURATE_PROMPT, curatePrompt, type MemoryInference } from "../src/inference.ts";
import { EXTRACT_PROMPT, extractPrompt, validateCandidateAssessments } from "../src/memory-reconciliation.ts";
import { atlasCompanion } from "../plugins/atlas-companion/client.ts";
import { at, companionFixture } from "./companion-fixture.ts";

// Authored contract outputs. In particular the test curator always proposes
// an episode, even when it was never invited to. No provider or network.
const feeling="I'm proud of my first solo flight.";
function harness(focused:boolean) {
  const calls:any[] = [], audits:any[] = [], embeds:string[] = [];
  const inf:MemoryInference={
    async audit(state) {
      audits.push(state);
      return {choice:"durable_candidate",model:"explicit-test",confidence:1,probabilities:{},elapsed_ms:0};
    },
    async curate(input) {
      calls.push(input);
      const e=input.event;
      const shared={scope:"agent:wren",evidence_event_ids:[e.event_id],valid_from:e.occurred_at,
        valid_to:null,object_entity:false,confidence:0.8,importance:0.9};
      return { decisions:[
        {...shared,kind:"episode",subject:"Speaker",predicate:"shared_experience",object:feeling},
        {...shared,kind:"assertion",subject:"Airstrip",predicate:"location",object:"Slate Hill"},
      ] };
    },
    async embed(values){embeds.push(...values);return {model:"disabled",vectors:[]};},
  };
  if(focused) inf.reconcile=async input=>{
    const ids=input.candidates.map((m:any)=>m.id);
    return validateCandidateAssessments({assessments:ids.map((id:string)=>({id,disposition:"unaffected"}))},ids);
  };
  return {inf,calls,audits,embeds};
}
const content=feeling+" The airstrip is at Slate Hill.";

for(const focused of [false,true]) {
  test("curation is selected at intake and not by user text, metadata, recall, retry or reprocessing · focused="+focused,async()=>{
    const h=harness(focused),f=companionFixture(":memory:",h.inf);
    try {
      const off=f.event("old",content,at(1),{companion_curation:undefined,
        metadata:{companion_curation:true},companion:true});
      const on=f.event("new",content,at(2),{companion_curation:true});
      expect((await f.state()).grounding.independent_experiences).toBe(0);
      for(const [i,label] of ["old","new"].entries()) {
        expect(await f.worker.runOnce()).toBe(true);
        const expected=i===1;
        expect(h.audits[i].companion_curation===true).toBe(expected);
        const prompt=h.calls[i].system_prompt;
        expect(prompt).toBe(focused?extractPrompt(expected):curatePrompt(expected));
        expect(prompt.includes("shared_experience")).toBe(expected);
        if(!expected) expect(prompt).toBe(focused?EXTRACT_PROMPT:CURATE_PROMPT);
        expect(memoryTokens(JSON.stringify(h.calls[i]))).toBeLessThanOrEqual(4096);
        expect(f.store.one("SELECT status FROM memory_events WHERE event_id=?",label).status).toBe("processed");
        expect(h.embeds.some(t=>t.includes("shared_experience"))).toBe(expected);
        expect((await f.state()).grounding.independent_experiences).toBe(Number(expected));
        expect(f.store.one("SELECT COUNT(*) n FROM memories WHERE predicate='location'").n).toBe(i+1);
      }
      expect((await f.recall("Hello",at(3),{companion:false})).companion).toBeUndefined();
      for(const [id,flag] of [[off.job_id,false],[on.job_id,true]] as const) {
        const {job_id}=f.memory.reprocess(f.actor,"wren",id,1,"synthetic_recheck");
        const saved=f.store.one("SELECT prompt_sha256 FROM memory_reprocess_requests WHERE job_id=?",job_id);
        expect(saved.prompt_sha256).toBe(memoryPromptHash(focused,flag));
        expect(await f.worker.runOnce()).toBe(true);
        expect(h.calls.at(-1).system_prompt.includes("shared_experience")).toBe(flag);
        if(!flag)expect(h.calls.at(-1).candidates.some((m:any)=>m.predicate==="shared_experience")).toBe(false);
      }
      expect(f.store.all("SELECT * FROM memories WHERE predicate='shared_experience'")).toHaveLength(1);
      expect(admissionQuestion(false)).not.toBe(admissionQuestion(true));
      expect(memoryPromptHash(focused,true)).not.toBe(memoryPromptHash(focused));
      expect(()=>f.event("malformed",content,at(5),{companion_curation:"true"})).toThrow("must be boolean");
    } finally {f.store.close();}
  });
}

test("an upgrade leaves preexisting queued work off, without rebuilding or requeuing it",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"atlas-companion-schema-"));
  let db:Store|undefined;
  try {
    const path=join(dir,"db.sqlite");
    const f=companionFixture(path);
    db=f.store;
    const item=f.event("old",content,at(1),{metadata:{companion_curation:true}});
    // Recreate the layout before the consent column or its indexes existed.
    f.store.db.exec(`DROP INDEX ${curatedSpeakerIndex};
      DROP INDEX ${withdrawalIndex};
      ALTER TABLE memory_events DROP COLUMN companion_curation`);
    db.close();
    db=new Store(path);
    const h=harness(false);
    const w=new MemoryWorker(db,h.inf);
    const actor=db.authenticate(f.owner.token);
    expect(db.one("SELECT id,status FROM memory_jobs")).toEqual({id:item.job_id,status:"queued"});
    expect(db.one("SELECT companion_curation FROM memory_events").companion_curation).toBe(0);
    expect(await w.runOnce()).toBe(true);
    expect(h.calls[0].system_prompt).toBe(CURATE_PROMPT);
    const result=await w.memory.recall(actor,{agent_id:"wren",thread_id:"home",query:"Hello",
      valid_at:at(4),companion:true,embedding_wait_ms:0});
    expect(result.companion?.grounding.independent_experiences).toBe(0);
    expect(db.all("PRAGMA foreign_key_check")).toEqual([]);
    expect(db.one("PRAGMA quick_check").quick_check).toBe("ok");
  } finally{db?.close();rmSync(dir,{recursive:true,force:true});}
});

test("cue opt-out cannot widen a guest read, and curation has a separate trusted control",async()=>{
  const h=harness(true), f=companionFixture(":memory:",h.inf);
  try {
    const app=new App(f.store);
    app.memory=f.memory;
    const settings={endpoint:"https://example.invalid/mcp",token:f.owner.token,
      embedding_wait_ms:0,fetch:(request:Request)=>app.fetch(request)};
    f.seed("private",at(1),"The car is at Hazel Pier.",{kind:"assertion",subject:"Car",predicate:"parked_at",object:"Hazel Pier"});
    for(const [i,options] of [{companion:true},{companion_curation:true},{companion:true,companion_curation:true}].entries()) {
      const client=atlasCompanion({...settings,...options});
      const thread_id="guest-"+i;
      const result=await client.beforeTurn({thread_id,query:"Where is the car?",companion:false});
      expect(result.retrieval.conversation_scope).toBe("thread");
      expect(result.agent_context).toBe("");
      expect(result.companion).toBeUndefined();
      await client.remember({thread_id,messages:[{role:"user",message_id:"visit",content,occurred_at:at(3)}]});
      expect(await f.worker.runOnce()).toBe(true);
      expect(h.calls.at(-1).system_prompt.includes("agent_favors")).toBe(options.companion_curation===true);
      const turn=await client.beforeTurn({thread_id,query:"How did I feel about my first solo flight?",companion:true});
      expect(turn.companion?.reflection?.observations.length).toBe(Number(options.companion_curation===true));
    }
  }finally{f.store.close();}
});
