import {test,expect} from "bun:test";
import {at,first,lab,tea} from "./connect-lab.ts";
import {reembedMemories} from "../src/migration.ts";
import {MemoryWorker} from "../src/memory.ts";

const event={session:"one",source:"seed",producer:"owner_input" as const,visibility:"shared" as const,occurred_at:at,text:first};
const model=process.env.THE_ATLAS_EMBEDDING_MODEL??"text-embedding-3-small";
test("hosted re-embedding never sends an excluded, unsupported, expired or ungranted memory, even across an entire skipped page",async()=>{
  const f=await lab(),a=await f.bind("hermes"),b=await f.bind("paradev");
  const calls:string[][]=[];
  try{
    a.client.capture(event);await a.client.box.flush();await f.drain();
    const s=f.store;
    b.client.capture({...event,text:"Material under review."});await b.client.box.flush();await f.drain();
    const seed=s.one("SELECT * FROM memory_events WHERE client_id='paradev'");
    const base={...tea,kind:"assertion" as const,scope:"user:alex",importance:.9,confidence:.95,
      valid_from:at,valid_to:null,evidence_event_ids:[seed.event_id]};
    const w=new MemoryWorker(s,f.synthetic);
    for(let i=0;i<28;i++)w.apply(seed,{...base,object:"Private unreleased report "+i},undefined,"disabled",["user:alex"]);
    s.run("UPDATE memory_events SET metadata_json=? WHERE id=?",JSON.stringify({producer:"tool_output"}),seed.id);
    const original=s.one("SELECT * FROM memory_events WHERE client_id='hermes'");
    const missing=w.apply(original,{...base,evidence_event_ids:[original.event_id],object:"Unsupported private output"},
      undefined,"disabled",["user:alex"]);
    s.run("DELETE FROM memory_supports WHERE memory_id=?",missing);
    w.apply(original,{...base,evidence_event_ids:[original.event_id],object:"Expired private output",valid_to:"2026-02-15T00:00:00Z"},
      undefined,"disabled",["user:alex"]);
    f.app.memory.inference.embed=async texts=>{calls.push(texts);return {vectors:texts.map(()=>[.25,.75]),model}};
    expect((await reembedMemories(f.app.memory)).updated).toBe(1);
    expect(calls).toEqual([[tea.subject+" "+tea.predicate+" "+tea.object]]);
    calls.length=0;
    s.run("UPDATE memories SET embedding_json=NULL");
    await f.call("POST","/v1/memory/grants",{principal_id:a.binding.principal_id,scope:"user:alex",actions:[]});
    expect((await reembedMemories(f.app.memory)).updated).toBe(0);
    expect(calls).toEqual([]);
    expect(s.one("SELECT count(*) n FROM memories WHERE embedding_json IS NOT NULL").n).toBe(0);
  }finally{f.close()}
});
test("migration rechecks exact scope and source identity before committing a delayed vector",async()=>{
  const f=await lab(),a=await f.bind("hermes");
  try{
    a.client.capture(event);await a.client.box.flush();await f.drain();
    const s=f.store;
    let calls=0;
    f.app.memory.inference.embed=async texts=>{
      calls++;
      await f.call("POST","/v1/memory/grants",{principal_id:a.binding.principal_id,scope:"user:alex",actions:[]});
      return {vectors:texts.map(()=>[.25,.75]),model};
    };
    expect((await reembedMemories(f.app.memory)).updated).toBe(0);
    expect(calls).toBe(1);
    expect(s.one("SELECT embedding_json FROM memories").embedding_json).toBeNull();
  }finally{f.close()}
});
