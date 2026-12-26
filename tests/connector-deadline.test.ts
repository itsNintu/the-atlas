import {expect,test} from "bun:test";
import {QueryEmbeddingCache} from "../src/query-embedding.ts";
import {first,at,lab,question,other} from "./connect-lab.ts";
import type {MemoryInference} from "../src/inference.ts";
import {PROTOCOL} from "../plugins/atlas-memory/scripts/wire.ts";

const input={source:"message",session:"a",text:first,occurred_at:at,producer:"owner_input" as const,visibility:"shared" as const};
const result={model:"test",vectors:[[1,0]]};
function delayed(){
  const signals:(AbortSignal|undefined)[]=[];
  const pending:Array<()=>void>=[];
  const inference:MemoryInference={async curate(){throw Error("not expected")},async embed(_t:string[],s?:AbortSignal){
    signals.push(s);
    return new Promise<typeof result>(resolve=>pending.push(()=>resolve(result)));
  }};
  return {inference,pending,signals};
}

test("short waiters release a shared embedding without aborting a longer call or its cache",async()=>{
  const {inference,pending,signals}=delayed(),cache=new QueryEmbeddingCache();
  const bounded=cache.get(inference,["alpha"],question,25);
  const long=cache.get(inference,["alpha"],question);
  const cleanup=setTimeout(()=>pending[0]!(),350);
  try{
    expect(pending.length).toBe(1);
    await expect(bounded).rejects.toMatchObject({code:"embedding_timeout"});
    expect(signals[0]!.aborted).toBe(false);
    pending[0]!();
    expect(await long).toMatchObject({...result,cache:"coalesced"});
    expect(await cache.get(inference,["alpha"],question,10)).toMatchObject({...result,cache:"hit"});
  }finally{clearTimeout(cleanup);pending.forEach(r=>r())}
});

test("last timed-out waiter aborts work and an ignored abort cannot populate or eject the new cache entry",async()=>{
  const {inference,pending,signals}=delayed(),cache=new QueryEmbeddingCache();
  const slow=cache.get(inference,"p","q",45),fast=cache.get(inference,"p","q",15);
  const cleanup=setTimeout(()=>pending[0]!(),350);
  try{
    await expect(fast).rejects.toMatchObject({code:"embedding_timeout"});
    expect(signals[0]!.aborted).toBe(false);
    await expect(slow).rejects.toMatchObject({code:"embedding_timeout"});
    expect(signals[0]!.aborted).toBe(true);
    const retry=cache.get(inference,"p","q",500);
    expect(pending.length).toBe(2);
    pending[0]!();await Bun.sleep(1);
    const simultaneous=cache.get(inference,"p","q",500);
    pending[1]!();
    expect((await retry).cache).toBe("miss");
    expect((await simultaneous).cache).toBe("coalesced");
    expect((await cache.get(inference,"p","q")).cache).toBe("hit");
  }finally{clearTimeout(cleanup);pending.forEach(r=>r())}
});

test("supported lexical evidence still reaches the host during a slow query embedding, unrelated input stays empty",async()=>{
  const f=await lab(),w=await f.bind("hermes"),r=await f.bind("paradev");
  const {inference,signals,pending}=delayed();
  try{
    w.client.capture(input);await w.client.box.flush();await f.drain();
    r.client.options.timeout_ms=350;
    f.app.memory.inference=inference;
    const start=performance.now();
    const packet=await r.client.packet({query:question,session:"b",turn:"one"});
    expect(packet.context).toContain("bergamot");
    expect(performance.now()-start).toBeLessThan(350);
    expect(signals[0]!.aborted).toBe(true);
    const absent=await r.client.packet({query:other,session:"b",turn:"two"});
    expect(absent).toMatchObject({context:"",state:"abstained",count:0});
    expect(signals[1]!.aborted).toBe(true);
    const doctor=await r.client.doctor();
    expect(doctor.local.activity.embedding_timeout.n).toBe(2);
    expect(doctor.local.activity.emitted.n).toBe(1);
    expect(doctor.local.activity.recall.n).toBe(2);
    expect(doctor.alerts).toContain("embedding_timeout");
    expect(JSON.stringify(doctor)).not.toContain("bergamot");
    pending.forEach(r=>r());
    await Bun.sleep(2);
    expect(f.store.one("SELECT count(*) n FROM memory_recalls").n).toBe(2);
  }finally{pending.forEach(r=>r());await Bun.sleep(5);f.close()}
});

test("a zero wait is lexical-only even on a cache hit and malformed deadlines are rejected before inference",async()=>{
  const f=await lab(),a=await f.bind("portable");
  let calls=0;
  try{
    a.client.capture(input);await a.client.box.flush();await f.drain();
    f.synthetic.embed=async()=>{calls++;return result};
    const ask=(max_embedding_ms:any)=>f.call("POST","/v1/recall",{protocol:PROTOCOL,client_id:"portable",
      thread_id:"session",agent_id:"portable",query:question,token_budget:700,max_embedding_ms},a.c.token);
    for(const value of [null,-1,"5",0.2,3001,true])expect((await ask(value)).status).toBe(400);
    expect(calls).toBe(0);
    expect((await ask(undefined)).body.data.retrieval.semantic_status).toBe("available");
    const lexical=(await ask(0)).body.data;
    expect(lexical.retrieval.semantic_status).toBe("not_requested");
    expect(lexical.context).toContain("bergamot");
    expect(calls).toBe(1);
    expect((await ask(3000)).body.data.retrieval.embedding_cache).toBe("hit");
    expect((await f.call("GET","/v1/memory/connector",undefined,a.c.token)).body.data.features).toContain("max_embedding_ms");
  }finally{f.close()}
});
