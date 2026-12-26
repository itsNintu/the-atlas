import {test,expect} from "bun:test";
import {Memory,MemoryWorker,memoryTokens} from "../src/memory.ts";
import {now,Store} from "../src/store.ts";
import type {Decision,MemoryInference} from "../src/inference.ts";
import {nativeFrame} from "../src/native-framing.ts";
import {auditorEvent} from "../src/memory-admission.ts";

const jan="2026-01-01T00:00:00.000Z",mar="2026-03-01T00:00:00.000Z";
const scope="agent:fixture";
function fixture(){
  const s=new Store(":memory:"),actor=s.authenticate(s.bootstrap("Scoped framing tests").token);
  const calls:any[]=[];
  const inference:MemoryInference={
    async curate(input){calls.push(structuredClone(input));return {decisions:[]}},
    async resolveEntities(input){
      calls.push(structuredClone(input));
      const {subject,object}=input.incoming[0];
      return {identity:{subject,object,entity_aliases:[]},candidate_identities:[]};
    },
    async reconcile(input){calls.push(structuredClone(input));return [{index:0,duplicate_ids:[],unaffected_ids:input.candidates.map((c:any)=>c.id)}]},
    async embed(){return {vectors:[],model:"disabled"}}
  };
  const m=new Memory(s,inference),w=new MemoryWorker(s,inference);m.bind(actor,actor.id,"fixture");
  const event=(event_id:string,content:string,extra:any={})=>m.event(actor,{
    event_id,client_id:"frames",agent_id:"fixture",thread_id:"one",occurred_at:jan,observed_at:now(),content,
    revision:1,operation:"upsert",role:"user",author_id:"alex",...extra});
  const decision=(id:string,value:string):Decision=>({subject:"Ceramics project",predicate:"glaze",object:value,object_entity:false,
    scope,kind:"assertion",confidence:.82,importance:.76,valid_from:jan,valid_to:null,evidence_event_ids:[id]});
  function seed(id:string,value:string,extra:any={}){
    const receipt=event(id,"Ceramics project glaze. "+value,extra);
    const e=s.one("SELECT * FROM memory_events WHERE job_id=?",receipt.job_id);
    const key=w.apply(e,decision(id,value),undefined,"disabled",[scope]);
    s.run("UPDATE memory_events SET status='processed' WHERE id=?",e.id);
    s.run("UPDATE memory_jobs SET status='succeeded' WHERE event_pk=?",e.id);
    return key;
  }
  const inbound=(id:string,extra:any={})=>{
    const r=event(id,"My updated Ceramics project glaze notes.",{occurred_at:mar,...extra});
    const e=s.one("SELECT * FROM memory_events WHERE job_id=?",r.job_id);
    return {e,fragment:{event_id:id,role:e.role,author_id:e.author_id,occurred_at:e.occurred_at,content:e.content}};
  };
  return {s,m,w,actor,calls,inference,event,decision,seed,inbound,
    candidates:()=>m.candidates(actor.workspace_id,[scope],"Ceramics project glaze",24)};
}

test("dense siblings, long IDs and Unicode preserve every retained target within real phase budgets",async()=>{
  const f=fixture();
  try {
    const ids=Array.from({length:4},(_,i)=>f.seed("source-"+i+"-0123456789".repeat(36),"陶器🌕".repeat(112)+i));
    const {e,fragment}=f.inbound("update");
    const ds=Array.from({length:6},(_,i)=>f.decision(e.event_id,"Ceramics glaze: "+"新🌲".repeat(138)+i));
    const recent=[{role:"user",content:"The glaze trial. ".repeat(42)}];
    const result=await f.w.reconcileFragment(e,ds,f.candidates(),fragment,recent,4096,()=>true,[scope]);
    expect(result.items).toHaveLength(ds.length);
    const counts=f.calls.map(i=>memoryTokens(JSON.stringify(i)));
    const framed=f.calls.map(i=>{
      const frame=nativeFrame(i,i.system_prompt);
      return memoryTokens(frame.instructions)+memoryTokens(frame.input[0].content[0].text);
    });
    expect(Math.max(...counts,...framed)).toBeLessThanOrEqual(4096);
    for(const d of ds) {
      const windows=f.calls.filter(i=>i.phase==="reconcile"&&i.incoming[0].object===d.object);
      expect(windows.flatMap(i=>i.candidates.map((c:any)=>c.id)).sort()).toEqual([...ids].sort());
      for(const i of windows){
        expect(i.candidates.length).toBeGreaterThan(0);
        expect(i.event.content).toBe(e.content);
        expect(i.sources.every((s:any)=>i.candidates.some((c:any)=>c.sources.includes(s.key)))).toBe(true);
        expect(i.candidates.every((c:any)=>c.sources.every((k:any)=>i.sources.some((s:any)=>s.key===k)))).toBe(true);
        expect(i.candidates.every((c:any)=>!c.authority.superseded && !c.authority.later)).toBe(true);
      }
    }
    console.log(JSON.stringify({fixture:"dense-siblings",phase_calls:counts.length,max_input:Math.max(...counts),max_native_text:Math.max(...framed),
      candidates:ids.length,atoms:ds.length}));
  }finally{f.s.close()}
},30000);

test("dense companion fragments leave room for new evidence and preserve the entire original source",async()=>{
  for(const unit of ["⛆","🪢","松🎋a"]) {
    const f=fixture();
    try {
      const content="I embroidered this pattern on my blanket. "+unit.repeat(750)+" I used blue thread.";
      const {job_id}=f.event("pattern",content,{companion_curation:true});
      let end=0;
      while (end<content.length) {
        expect(await f.w.runOnce()).toBe(true);
        const job=f.s.one("SELECT status,error_code FROM memory_jobs WHERE id=?",job_id);
        expect(job.error_code,unit).toBeNull();
        const input=f.calls.at(-1);
        const {chunk,content:part}=input.event;
        expect(chunk.start).toBe(end);
        expect(chunk.end).toBeGreaterThan(end);
        expect(chunk.total_chars).toBe(content.length);
        expect(part).toBe(content.slice(end,chunk.end));
        expect(chunk.previous_context.length).toBeLessThanOrEqual(500);
        expect(chunk.previous_context).toBe(content.slice(end-chunk.previous_context.length,end));
        expect(part+chunk.previous_context).not.toMatch(/[\uD800-\uDFFF]/u);
        const frame=nativeFrame(input,input.system_prompt);
        const bound=Math.min(4096,Math.max(2048,memoryTokens(input.system_prompt)+1024));
        expect(memoryTokens(JSON.stringify(input))).toBeLessThanOrEqual(bound);
        expect(memoryTokens(frame.instructions)+memoryTokens(frame.input[0].content[0].text)).toBeLessThanOrEqual(bound);
        end=chunk.end;
        expect(job.status).toBe(end<content.length?"queued":"succeeded");
      }
      expect(f.calls.length).toBeGreaterThan(1);
      expect(f.calls.some(i=>i.event.chunk.previous_context.length)).toBe(true);
      expect(f.s.one("SELECT content FROM memory_events WHERE job_id=?",job_id).content).toBe(content);
      expect(f.s.one("SELECT COUNT(*) n FROM memory_chunk_progress").n).toBe(0);
      expect(f.s.one("SELECT COUNT(*) n FROM memory_roots").n).toBe(1);
      expect(f.s.one("SELECT COUNT(*) n FROM memories").n).toBe(0);
    } finally {f.s.close();}
  }
},20_000);

test("one irreducible literal fails before a candidate-free provider call",async()=>{
  const f=fixture();
  try {
    f.seed("huge","🧊".repeat(2000));
    const {e,fragment}=f.inbound("recent");
    await expect(f.w.reconcileFragment(e,[f.decision("recent","mint")],f.candidates(),fragment,[],4096,()=>true,[scope]))
      .rejects.toMatchObject({code:"curation_budget_too_small",retryable:false});
    expect(f.calls).toHaveLength(0);
  } finally {f.s.close()}
});

test("target and lineage bounds are explicit, nonowner duplicates cannot retire owner claims",async()=>{
  const f=fixture();
  try {
    const id=f.seed("claim","jade");
    const {e,fragment}=f.inbound("peer",{role:"inter_agent",author_id:"peer:second"});
    const d=f.decision("peer","jade");
    f.inference.reconcile=async i=>{f.calls.push(i);return [{index:0,duplicate_ids:[id]}]};
    await expect(f.w.reconcileFragment(e,[d],f.candidates(),fragment,[],4096,()=>true,[scope]))
      .rejects.toMatchObject({code:"curator_attribution_violation"});
    expect(f.calls.at(-1).candidates[0].authority).toMatchObject({mutable:false,superseded:false,unknown_start:false});
    f.inference.reconcile=async()=>[{index:0,duplicate_ids:[],superseded_ids:["invented"]}];
    await expect(f.w.reconcileFragment(e,[d],f.candidates(),fragment,[],4096,()=>true,[scope]))
      .rejects.toMatchObject({code:"curator_target_violation"});
    const assertions=[{...d,evidence_event_ids:["claim"]},{...d,derived_from:["unseen"]}];
    for(const invalid of assertions)expect(()=>f.w.validate([invalid],e,[scope],f.candidates())).toThrow();
  } finally{f.s.close()}
});

test("a forgotten prior turn and candidate cannot pass from in-flight JEV routing to another inference stage",async()=>{
  const f=fixture();
  try {
    f.seed("prior","underglaze");
    const seen:string[]=[];
    f.inference.audit=async()=>({choice:"uncertain",model:"synthetic",confidence:.5,elapsed_ms:1});
    f.inference.routeGraphArea=async()=>{
      seen.push("route");
      f.event("prior","",{operation:"delete",revision:2});
      return {choice:"uncertain",model:"synthetic",confidence:.5,elapsed_ms:1};
    };
    f.inference.auditRelationship=async()=>{seen.push("relationship");return undefined};
    const {e}=f.inbound("next");
    await f.w.runOnce();
    expect(seen).toEqual(["route"]);
    expect(f.calls).toHaveLength(0);
    expect(f.s.one("SELECT error_code FROM memory_jobs WHERE id=?",e.job_id).error_code).toBe("curation_context_changed");
  } finally{f.s.close()}
});

test("JEV flags a source as truncated even when the elision marker equals the omitted length",()=>{
  const content="A".repeat(4000+"\n[…source elided for JEV…]\n".length);
  expect(auditorEvent({content},true).content_truncated).toBe(true);
});

test("duplicate lineage IDs and extraction-time mutations fail before invoking identity or reconciliation",async()=>{
  for(const mode of ["duplicate","mutation"]){
    const f=fixture();
    try{
      const id=f.seed("old","blue");
      const {e}=f.inbound("current");
      f.inference.curate=async()=>({decisions:[{...f.decision(e.event_id,"jade"),
        ...mode==="duplicate"?{evidence_event_ids:[e.event_id,e.event_id]}:{change:{type:"correction" as const,target_ids:[id]}}}]});
      await f.w.runOnce();
      expect(f.s.one("SELECT error_code FROM memory_jobs WHERE event_pk=?",e.id).error_code).toBe(
        mode==="duplicate"?"invalid_curation":"curator_phase_violation");
      expect(f.calls).toHaveLength(0);
      expect(f.s.one("SELECT COUNT(*) n FROM memories").n).toBe(1);
    }finally{f.s.close()}
  }
});
test("directional assessments forbid ambiguous, extraneous or repeated dispositions",async()=>{
  const {validateCandidateAssessments}=await import("../src/memory-reconciliation.ts");
  const a={id:"old",disposition:"unaffected"};
  for(const raw of [
    {assessments:[a],items:[{change:{type:"retraction",target_ids:["old"]}}]},
    {assessments:[a],decisions:[{kind:"assertion"}]},
    {assessments:[{...a,effective_at:jan}]},
    {assessments:[{...a,change:{type:"retraction"}}]},
    {assessments:[{...a,target_ids:["other"]}]},
    {assessments:[null]},
  ])expect(()=>validateCandidateAssessments(raw,["old"])).toThrow();
  expect(validateCandidateAssessments({decisions:[],assessments:[a]},["old"])[0].unaffected_ids).toEqual(["old"]);
});
